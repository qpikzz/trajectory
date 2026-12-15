from __future__ import annotations

import logging
import secrets
import time
import unicodedata
from datetime import timedelta

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Request
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from ..auth_models import AgeVerificationToken, Consent, EmailVerificationChallenge, User
from ..auth_schemas import RegisterRequest
from ..config import Settings
from ..db import insert_with_conflict_handling, set_database_owner
from ..errors import ApiError
from ..models import new_id, utcnow
from .auth_rate import attempt_state, auth_digest, fail_attempt, subject_ip
from .consents import registration_documents_available
from .starter_notes import create_starter_notes
from .verification import EMAIL, MailJob, code_mail, create_challenge, send_budget
from .auth_validation import (
    auth_error,
    normalize_display_name,
    normalize_email,
    normalize_username,
    username_reserved,
    validate_password,
)

AGE_TOKEN_TTL = 15 * 60
SIGNUP_ADDRESS_SUFFIX = "@registration.invalid"
SIGNUP_DOCUMENT_VERSION = "demo-draft"
logger = logging.getLogger(__name__)


def is_password_only_account(user: User) -> bool:
    return user.role == "user" and user.email_normalized.endswith(SIGNUP_ADDRESS_SUFFIX)


def password_hasher(settings: Settings) -> PasswordHasher:
    return PasswordHasher(
        time_cost=settings.argon2_time_cost,
        memory_cost=settings.argon2_memory_kib,
        parallelism=settings.argon2_parallelism,
        hash_len=settings.argon2_hash_len,
        salt_len=settings.argon2_salt_len,
        type=Type.ID,
    )


def verify_password(hasher: PasswordHasher, password_hash: str, supplied: str) -> bool:
    try:
        return hasher.verify(password_hash, supplied)
    except (InvalidHashError, VerificationError):
        return False


async def create_age_token(session: AsyncSession, settings: Settings) -> str:
    token = secrets.token_urlsafe(32)
    session.add(AgeVerificationToken(
        token_hmac=auth_digest(settings, "age.token", token),
        expires_at=utcnow() + timedelta(seconds=AGE_TOKEN_TTL),
    ))
    await session.commit()
    return token


def consent_versions(payload: RegisterRequest, settings: Settings, *, password_only: bool) -> dict[str, str]:
    if not payload.pd_consent:
        raise auth_error(422, "CONSENT_REQUIRED")
    if not payload.terms_accepted:
        raise auth_error(422, "TERMS_REQUIRED")

    submitted = {
        "pd_processing": payload.pd_document_version,
        "terms_acceptance": payload.terms_document_version,
    }
    current = {
        "pd_processing": SIGNUP_DOCUMENT_VERSION if password_only else settings.auth_pd_document_version,
        "terms_acceptance": SIGNUP_DOCUMENT_VERSION if password_only else settings.auth_terms_document_version,
    }
    if payload.ai_provider_consent:
        if password_only or not payload.ai_provider_document_version:
            raise auth_error(422, "CONSENT_REQUIRED")
        submitted["ai_provider_processing"] = payload.ai_provider_document_version
        current["ai_provider_processing"] = settings.auth_ai_provider_document_version
    if submitted != current or not all(submitted.values()):
        raise auth_error(409, "CONSENT_VERSION_OUTDATED")
    return {kind: version for kind, version in submitted.items() if version is not None}


async def register_account(
    session: AsyncSession,
    settings: Settings,
    hasher: PasswordHasher,
    payload: RegisterRequest,
    email: str,
    request: Request,
    *,
    password_only: bool,
) -> tuple[str, MailJob | None, str | None]:
    """Create the account and return the ID only when this request inserted a row."""
    immediate = payload.test_registration or password_only
    if not payload.age_token:
        raise auth_error(403, "AGE_RESTRICTED")
    challenge = secrets.token_urlsafe(32)
    if payload.honeypot:
        return challenge, None, None

    username = normalize_username(payload.username)
    if username_reserved(username, settings):
        raise auth_error(409, "USERNAME_RESERVED")
    display_name = normalize_display_name(payload.display_name, settings)
    if payload.password != payload.password_confirm:
        raise auth_error(422, "PASSWORD_MISMATCH")
    validate_password(payload.password, username, email)
    consents = {} if payload.test_registration else consent_versions(payload, settings, password_only=password_only)

    if not immediate and not await run_in_threadpool(registration_documents_available, settings, consents):
        raise auth_error(409, "CONSENT_VERSION_OUTDATED")

    password_hash = await run_in_threadpool(hasher.hash, payload.password)
    now = utcnow()
    claim = await session.execute(
        delete(AgeVerificationToken).where(
            AgeVerificationToken.token_hmac == auth_digest(settings, "age.token", payload.age_token),
            AgeVerificationToken.expires_at > now,
        ).returning(AgeVerificationToken.token_hmac)
    )
    if claim.scalar_one_or_none() is None:
        raise auth_error(403, "AGE_RESTRICTED")
    if await session.scalar(select(User.id).where(User.username == username)):
        raise auth_error(409, "USERNAME_UNAVAILABLE")

    statement = insert_with_conflict_handling(session, User).values(
        id=new_id(),
        email_normalized=email,
        username=username,
        display_name=display_name,
        password_hash=password_hash,
        status="active" if immediate else "pending",
    )
    user_id = (await session.execute(
        statement.on_conflict_do_nothing().returning(User.id)
    )).scalar_one_or_none()
    if user_id is not None:
        await set_database_owner(session, user_id)
        session.add_all(
            Consent(user_id=user_id, consent_type=kind, document_version=version)
            for kind, version in consents.items()
        )
        language = request.headers.get("accept-language", "ru")[:2].lower()
        await create_starter_notes(session, settings, user_id, language)
        job = None
        if not immediate:
            _, code = create_challenge(session, settings, EMAIL, user_id, challenge)
            job = code_mail(settings, EMAIL, email, code)
        await session.commit()
        if job is not None:
            # The first email counts toward the hourly limit of the account.
            await send_budget(request, settings, EMAIL, user_id)
        return challenge, job, user_id
    if await session.scalar(select(User.id).where(User.username == username)):
        raise auth_error(409, "USERNAME_UNAVAILABLE")
    if payload.test_registration:
        raise auth_error(409, "EMAIL_UNAVAILABLE")
    # The address belongs to an existing account. Answer exactly as for a new one.
    await session.commit()
    return challenge, await known_address_mail(request, session, settings, email, challenge), None


async def known_address_mail(
    request: Request, session: AsyncSession, settings: Settings, email: str, challenge: str,
) -> MailJob | None:
    owner = (await session.execute(
        select(User.id, User.status).where(User.email_normalized == email)
    )).one_or_none()
    if owner is None:
        return None
    # A used up mail budget is skipped silently, so the response stays the same.
    allowed = not await send_budget(request, settings, EMAIL, owner.id)
    pending = owner.status == "pending" and allowed

    # Every response carries a challenge id that is backed by a row. For an address that
    # cannot receive a code the row is a decoy, so resend, retry and lock behave the same.
    await set_database_owner(session, owner.id)
    await session.execute(delete(EmailVerificationChallenge).where(
        EmailVerificationChallenge.user_id == owner.id,
        EmailVerificationChallenge.expires_at < utcnow(),
    ))
    _, code = create_challenge(session, settings, EMAIL, owner.id, challenge, decoy=not pending)
    await session.commit()
    if pending:
        return code_mail(settings, EMAIL, email, code)
    if owner.status == "active" and allowed:
        return MailJob("registration_attempt", email, {}, "transactional")
    return None


async def _find_login_user(session: AsyncSession, identifier: str) -> User | None:
    try:
        if "@" in identifier:
            condition = User.email_normalized == normalize_email(identifier)
        else:
            condition = User.username == normalize_username(identifier)
    except ApiError:
        return None
    return await session.scalar(select(User).where(condition))


async def authenticate(
    request: Request,
    session: AsyncSession,
    settings: Settings,
    identifier: str,
    password: str,
) -> User:
    ip = subject_ip(request)
    ip_state = await attempt_state(session, settings, "login.ip.failures", ip)
    user = await _find_login_user(session, identifier)
    subject = user.id if user is not None else unicodedata.normalize("NFKC", identifier).strip().lower()
    account_state = await attempt_state(session, settings, "login.account.failures", subject)
    now = int(time.time())
    retry_after = max(ip_state.locked_until, account_state.locked_until) - now
    if retry_after > 0:
        raise ApiError(
            429,
            "LOGIN_LOCKED",
            "auth.error.login_locked",
            headers={"Retry-After": str(retry_after)},
        )

    hasher = request.app.state.password_hasher
    stored_hash = request.app.state.dummy_password_hash
    if user is not None and user.password_hash.startswith("$argon2id$"):
        stored_hash = user.password_hash
    valid = await run_in_threadpool(verify_password, hasher, stored_hash, password)
    if (
        user is None or stored_hash != user.password_hash or not valid or user.status != "active"
        or (
            user.email_verified_at is None
            and not is_password_only_account(user)
            and not settings.allows_test_registration(ip)
        )
    ):
        for state in (ip_state, account_state):
            fail_attempt(
                state,
                now,
                threshold=settings.auth_login_fail_threshold,
                window_seconds=settings.auth_login_fail_window_min * 60,
                initial_lock=settings.auth_login_lock_min * 60,
                lock_multiplier=settings.auth_lock_multiplier,
                max_lock=settings.auth_lock_max_minutes * 60,
            )
        await session.commit()
        logger.warning("auth.login_failed")
        raise auth_error(401, "INVALID_CREDENTIALS")

    account_state.failures = []
    return user


def public_user(user: User, *, onboarding_completed: bool = False) -> dict:
    return {
        "id": user.id,
        "username": user.username,
        "display_name": user.display_name,
        "role": user.role,
        "plan": user.plan,
        "onboarding_completed": onboarding_completed,
    }
