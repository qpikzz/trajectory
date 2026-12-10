from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from ..auth_models import User
from ..auth_schemas import AgeCheckRequest, LoginRequest, RegisterRequest
from ..config import Settings
from ..deps import get_session, get_settings, require_csrf
from ..services import accounts, sessions
from ..services import onboarding as onboarding_service
from ..services.onboarding_llm import OnboardingLLM, update_classification
from ..services.age_policy import require_eligible_age
from ..services.auth_rate import rate_limit, subject_ip
from ..services.auth_validation import auth_error, normalize_email, normalize_username, username_reserved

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
    session: AsyncSession = Depends(get_session),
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
    }


@router.post("/register", status_code=202, dependencies=[Depends(require_csrf)])
async def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    ip = subject_ip(request)
    await rate_limit(request, "register.ip.hour", ip, settings.rate_register_ip_hour, 3600)
    await rate_limit(request, "register.ip.day", ip, settings.rate_register_ip_day, 86400)
    if not payload.age_token:
        raise auth_error(403, "AGE_RESTRICTED")
    if payload.test_registration and not settings.allows_test_registration(ip):
        raise auth_error(403, "TEST_REGISTRATION_UNAVAILABLE")
    email = normalize_email(payload.email)
    await rate_limit(request, "register.email.hour", email, settings.rate_register_account_hour, 3600)
    challenge = await accounts.register_account(
        session, settings, request.app.state.password_hasher, payload, email,
    )
    if payload.test_registration:
        user = await session.scalar(select(User).where(User.username == normalize_username(payload.username)))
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
        "expires_in": accounts.EMAIL_CHALLENGE_TTL,
    }


@router.get("/username-availability")
async def username_availability(
    request: Request,
    username: str = Query(max_length=128),
    session: AsyncSession = Depends(get_session),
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
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(request, "login.ip.15min", subject_ip(request), settings.rate_login_attempt, 900)
    user = await accounts.authenticate(request, session, settings, payload.identifier, payload.password)
    hasher = request.app.state.password_hasher
    if user.role == "admin" or settings.auth_2fa_enabled:
        raise auth_error(503, "AUTH_2FA_UNAVAILABLE")
    if hasher.check_needs_rehash(user.password_hash):
        user.password_hash = await run_in_threadpool(hasher.hash, payload.password)

    await sessions.issue_session(session, request, response, user, settings)
    completed = await onboarding_service.is_completed(session, user.id)
    if completed and request.app.state.onboarding_llm_gateway is not None:
        background_tasks.add_task(update_classification, OnboardingLLM(request.app.state, user.id), after_login=True)
    return {
        "status": "authenticated",
        "user": accounts.public_user(user, onboarding_completed=completed),
    }


@router.get("/me")
async def me(request: Request, session: AsyncSession = Depends(get_session)) -> dict:
    _, user = await sessions.active_session(request, session)
    completed = await onboarding_service.is_completed(session, user.id)
    return {"user": accounts.public_user(user, onboarding_completed=completed)}


@router.post("/logout", status_code=204, dependencies=[Depends(require_csrf)])
async def logout(
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> None:
    await sessions.revoke_session(request, response, session, settings)
