from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from ..auth_models import PasswordResetChallenge, ServerSession, TrustedDevice, User
from ..auth_schemas import (
    AgeCheckRequest,
    ChallengeRequest,
    LoginRequest,
    LoginVerifyRequest,
    RegisterRequest,
    VerifyCodeRequest,
    PasswordForgotRequest,
    PasswordResetRequest,
    PasswordChangeRequest,
)
from ..config import Settings
from ..db import set_database_owner
from ..deps import get_session, get_settings, require_csrf
from ..services import accounts, sessions
from ..services import verification, trusted_devices, password_reset
from ..services import onboarding as onboarding_service
from ..services.onboarding_llm import OnboardingLLM, update_classification
from ..services.age_policy import require_eligible_age
from ..services.auth_rate import rate_limit, subject_ip
from ..services.auth_validation import auth_error, normalize_email, normalize_username, username_reserved, validate_password
from ..services.accounts import verify_password
from ..models import new_id, utcnow

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


@router.get("/csrf")
def issue_csrf(
    response: Response,
    settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    return {"csrf_token": sessions.set_csrf_cookie(response, settings)}


@router.post("/age-check", dependencies=[Depends(require_csrf)])
async def age_check(
    payload: AgeCheckRequest,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(request, "age.ip.hour", subject_ip(request), 10, 3600)
    await require_eligible_age(request, payload.birth_date, settings)
    token = await accounts.create_age_token(session, settings)
    return {
        "eligible": True,
        "age_token": token,
        "expires_in": accounts.AGE_TOKEN_TTL,
        "test_registration_enabled": settings.allows_test_registration(subject_ip(request)),
        "public_signup_without_email": settings.auth_public_signup_without_email,
    }


@router.post("/register", status_code=202, dependencies=[Depends(require_csrf)])
async def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    ip = subject_ip(request)
    await rate_limit(request, "register.ip.hour", ip, settings.rate_register_ip_hour, 3600)
    await rate_limit(request, "register.ip.day", ip, settings.rate_register_ip_day, 86400)
    if not payload.age_token:
        raise auth_error(403, "AGE_RESTRICTED")
    if payload.test_registration and not settings.allows_test_registration(ip):
        raise auth_error(403, "TEST_REGISTRATION_UNAVAILABLE")
    password_only = settings.auth_public_signup_without_email and not payload.email and not payload.test_registration
    if password_only:
        email = new_id() + accounts.SIGNUP_ADDRESS_SUFFIX
    else:
        email = normalize_email(payload.email)
        await rate_limit(request, "register.email.hour", email, settings.rate_register_account_hour, 3600)
    challenge, mail, created_user_id = await accounts.register_account(
        session, settings, request.app.state.password_hasher, payload, email, request,
        password_only=password_only,
    )
    if mail is not None:
        background_tasks.add_task(verification.deliver, request.app.state.mail_sender, mail)
    if payload.test_registration or password_only:
        if created_user_id is None:
            raise auth_error(422, "INVALID_FIELD")
        user = await session.get(User, created_user_id)
        if user is None:
            raise auth_error(500, "INTERNAL_ERROR")
        await sessions.issue_session(session, request, response, user, settings)
        completed = await onboarding_service.is_completed(session, user.id)
        return {
            "status": "registered",
            "user": accounts.public_user(user, onboarding_completed=completed),
        }
    return {
        "status": "pending_verification",
        "challenge_id": challenge,
        "expires_in": verification.ttl_seconds(settings, verification.EMAIL),
    }


@router.post("/register/verify-email", dependencies=[Depends(require_csrf)])
async def verify_email(
    payload: VerifyCodeRequest,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(request, "code.verify.ip.hour", subject_ip(request), settings.rate_code_verify, 3600)
    user_id = await verification.verify_code(
        session, settings, verification.EMAIL, payload.challenge_id, payload.code,
    )
    activated = await verification.activate_user(session, user_id)
    await session.commit()
    if not activated:
        raise auth_error(400, "CODE_INVALID")
    return {"status": "verified"}


@router.post("/register/resend-code", status_code=202, dependencies=[Depends(require_csrf)])
async def register_resend_code(
    payload: ChallengeRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(request, "code.resend.ip.hour", subject_ip(request), settings.rate_code_verify, 3600)
    mail = await verification.resend_code(request, session, settings, verification.EMAIL, payload.challenge_id)
    if mail is not None:
        background_tasks.add_task(verification.deliver, request.app.state.mail_sender, mail)
    return {"status": "accepted"}


@router.get("/username-availability")
async def username_availability(
    request: Request,
    username: str = Query(max_length=128),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict[str, bool]:
    await rate_limit(request, "username.ip.minute", subject_ip(request), settings.rate_username_check, 60)
    username = normalize_username(username)
    await rate_limit(request, "username.target.minute", username, settings.rate_username_account_minute, 60)
    unavailable = username_reserved(username, settings) or await session.scalar(
        select(User.id).where(User.username == username)
    )
    return {"available": not unavailable}


@router.post("/login", dependencies=[Depends(require_csrf)])
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(request, "login.ip.15min", subject_ip(request), settings.rate_login_attempt, 900)
    user = await accounts.authenticate(request, session, settings, payload.identifier, payload.password)
    hasher = request.app.state.password_hasher
    if hasher.check_needs_rehash(user.password_hash):
        user.password_hash = await run_in_threadpool(hasher.hash, payload.password)

    if accounts.is_password_only_account(user):
        return await finish_login(request, response, background_tasks, session, settings, user)
    if user.role != "admin" and await trusted_devices.lookup(request, session, settings) is not None:
        return await finish_login(request, response, background_tasks, session, settings, user)
    if user.role == "admin" or settings.auth_2fa_enabled:
        # The password is correct. No session exists until the emailed code is confirmed.
        challenge, mail = await verification.start_login_challenge(request, session, settings, user)
        background_tasks.add_task(verification.deliver, request.app.state.mail_sender, mail)
        return {
            "status": "2fa_required",
            "challenge_id": challenge,
            "expires_in": verification.ttl_seconds(settings, verification.LOGIN),
        }
    return await finish_login(request, response, background_tasks, session, settings, user)


async def finish_login(
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    session: AsyncSession,
    settings: Settings,
    user: User,
) -> dict:
    await sessions.issue_session(session, request, response, user, settings)
    completed = await onboarding_service.is_completed(session, user.id)
    if completed and request.app.state.onboarding_llm_gateway is not None:
        background_tasks.add_task(update_classification, OnboardingLLM(request.app.state, user.id), after_login=True)
    return {
        "status": "authenticated",
        "user": accounts.public_user(user, onboarding_completed=completed),
    }


@router.post("/login/verify", dependencies=[Depends(require_csrf)])
async def login_verify(
    payload: LoginVerifyRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(request, "code.verify.ip.hour", subject_ip(request), settings.rate_code_verify, 3600)
    user_id = await verification.verify_code(
        session, settings, verification.LOGIN, payload.challenge_id, payload.code,
    )
    await set_database_owner(session, user_id)
    user = await session.scalar(select(User).where(User.id == user_id))
    # The account may have been disabled between the password step and the code step.
    if user is None or user.status != "active" or (
        user.email_verified_at is None and not settings.allows_test_registration(subject_ip(request))
    ):
        await session.commit()
        raise auth_error(400, "CHALLENGE_INVALID")
    if payload.trust_device:
        await trusted_devices.issue(request, response, session, settings, user)
    return await finish_login(request, response, background_tasks, session, settings, user)


@router.post("/login/resend-code", status_code=202, dependencies=[Depends(require_csrf)])
async def login_resend_code(
    payload: ChallengeRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(request, "code.resend.ip.hour", subject_ip(request), settings.rate_code_verify, 3600)
    mail = await verification.resend_code(request, session, settings, verification.LOGIN, payload.challenge_id)
    if mail is not None:
        background_tasks.add_task(verification.deliver, request.app.state.mail_sender, mail)
    return {"status": "accepted"}


@router.get("/me")
async def me(request: Request, session: AsyncSession = Depends(get_session, scope="function")) -> dict:
    _, user = await sessions.active_session(request, session)
    completed = await onboarding_service.is_completed(session, user.id)
    return {"user": accounts.public_user(user, onboarding_completed=completed)}


@router.post("/logout", status_code=204, dependencies=[Depends(require_csrf)])
async def logout(
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> None:
    await sessions.revoke_session(request, response, session, settings)


@router.post("/password/forgot", status_code=202, dependencies=[Depends(require_csrf)])
async def password_forgot(
    payload: PasswordForgotRequest, request: Request, background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session), settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    await rate_limit(request, "password.forgot.ip.hour", subject_ip(request), settings.rate_password_forgot, 3600)
    email = normalize_email(payload.email)
    await rate_limit(request, "password.forgot.email.hour", email, settings.rate_password_forgot_email, 3600)
    challenge_id = await password_reset.start(request, session, settings, email)
    mail = getattr(request.state, "password_reset_mail", None)
    if mail is not None:
        background_tasks.add_task(verification.deliver, request.app.state.mail_sender, mail)
    return {"status": "accepted", "challenge_id": challenge_id, "expires_in": settings.auth_code_ttl_min * 60}


@router.post("/password/verify-code", dependencies=[Depends(require_csrf)])
async def password_verify_code(
    payload: VerifyCodeRequest, request: Request, session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, str | int]:
    await rate_limit(request, "code.verify.ip.hour", subject_ip(request), settings.rate_code_verify, 3600)
    token = await password_reset.verify_code(session, settings, payload.challenge_id, payload.code)
    return {"reset_token": token, "expires_in": settings.auth_reset_token_ttl_min * 60}


async def _change_password(
    request: Request, response: Response, session: AsyncSession, settings: Settings,
    user: User, new_password: str, new_password_confirm: str, reset_token: str | None = None,
) -> None:
    if new_password != new_password_confirm:
        raise auth_error(422, "PASSWORD_MISMATCH")
    validate_password(new_password, user.username, user.email_normalized)
    if reset_token is not None:
        await password_reset.mark_token_used(session, settings, reset_token)
    user.password_hash = await run_in_threadpool(request.app.state.password_hasher.hash, new_password)
    user.password_algo = "argon2id"
    await sessions.revoke_all_for_user(session, user.id)
    await trusted_devices.revoke_all(session, user.id)
    await session.commit()
    request.state.password_changed_mail = verification.MailJob("password_changed", user.email_normalized, {}, "security")
    for name in (settings.session_cookie_name, settings.csrf_cookie_name, settings.trusted_device_cookie_name):
        response.delete_cookie(name, path="/", secure=settings.is_production, httponly=name != settings.csrf_cookie_name, samesite="lax")


@router.post("/password/reset", dependencies=[Depends(require_csrf)])
async def password_reset_route(
    payload: PasswordResetRequest, request: Request, response: Response, background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session), settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    user = await password_reset.consume_token(session, settings, payload.reset_token)
    await _change_password(request, response, session, settings, user, payload.new_password, payload.new_password_confirm, payload.reset_token)
    if not accounts.is_password_only_account(user):
        background_tasks.add_task(verification.deliver, request.app.state.mail_sender, request.state.password_changed_mail)
    return {"status": "password_changed"}


@router.put("/password", dependencies=[Depends(require_csrf)])
async def password_change(
    payload: PasswordChangeRequest, request: Request, response: Response, background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session), settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    _, user = await sessions.active_session(request, session)
    valid = await run_in_threadpool(verify_password, request.app.state.password_hasher, user.password_hash, payload.current_password)
    if not valid:
        raise auth_error(401, "INVALID_CREDENTIALS")
    await _change_password(request, response, session, settings, user, payload.new_password, payload.new_password_confirm)
    if not accounts.is_password_only_account(user):
        background_tasks.add_task(verification.deliver, request.app.state.mail_sender, request.state.password_changed_mail)
    return {"status": "password_changed"}


@router.get("/trusted-devices")
async def trusted_device_list(request: Request, session: AsyncSession = Depends(get_session)) -> dict:
    _, user = await sessions.active_session(request, session)
    settings = request.app.state.settings
    current = sessions.token_hash(request.cookies.get(settings.trusted_device_cookie_name))
    rows = (await session.scalars(select(TrustedDevice).where(
        TrustedDevice.user_id == user.id, TrustedDevice.revoked_at.is_(None), TrustedDevice.expires_at > utcnow(),
    ))).all()
    return {"devices": [{
        "id": row.id, "created_at": row.created_at.isoformat(), "last_used_at": row.last_used_at.isoformat(),
        "user_agent": {"raw": row.user_agent_raw}, "ip_truncated": row.ip_truncated, "current": row.token_hash == current,
    } for row in rows]}


@router.delete("/trusted-devices/{device_id}", status_code=204, dependencies=[Depends(require_csrf)])
async def trusted_device_delete(device_id: str, request: Request, session: AsyncSession = Depends(get_session)) -> None:
    _, user = await sessions.active_session(request, session)
    changed = await session.execute(update(TrustedDevice).where(
        TrustedDevice.id == device_id, TrustedDevice.user_id == user.id, TrustedDevice.revoked_at.is_(None),
    ).values(revoked_at=utcnow()))
    if not changed.rowcount:
        raise auth_error(404, "NOT_FOUND")


@router.get("/sessions")
async def list_sessions(
    request: Request,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    current, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "session.read", user.id, settings.rate_session_read, 60)
    records = await sessions.list_active_sessions(session, user, settings)
    return {"sessions": [{
        "id": record.id, "current": record.id == current.id,
        "created_at": verification.as_utc(record.created_at).isoformat(),
        "last_seen_at": verification.as_utc(record.last_seen_at).isoformat(),
        "user_agent": sessions.user_agent_summary(record.user_agent_raw),
        "ip_truncated": record.ip_truncated,
    } for record in records]}


@router.delete("/sessions/{session_id}", status_code=204, dependencies=[Depends(require_csrf)])
async def delete_session(
    session_id: UUID,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> None:
    current, user = await sessions.active_session(request, session, touch=False)
    if current.id == str(session_id):
        await sessions.revoke_session(request, response, session, settings)
        return
    revoked = await session.execute(update(ServerSession).where(
        ServerSession.id == str(session_id), ServerSession.user_id == user.id,
        ServerSession.revoked_at.is_(None),
    ).values(revoked_at=utcnow()).returning(ServerSession.id))
    if revoked.scalar_one_or_none() is None:
        raise auth_error(404, "NOT_FOUND")


@router.post("/logout-all", status_code=204, dependencies=[Depends(require_csrf)])
async def logout_all(
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> None:
    _, user = await sessions.active_session(request, session, touch=False)
    await sessions.revoke_all_for_user(session, user.id)
    await trusted_devices.revoke_all(session, user.id)
    sessions.clear_auth_cookies(response, settings)
