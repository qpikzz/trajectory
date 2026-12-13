from __future__ import annotations

import hashlib
import hmac
import logging
import math
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import EmailVerificationChallenge, LoginChallenge, User
from ..config import Settings
from ..errors import ApiError
from ..models import utcnow
from .auth_rate import auth_digest
from .auth_validation import auth_error

logger = logging.getLogger(__name__)

EMAIL_CHALLENGE_NAMESPACE = "email.challenge"
LOGIN_CHALLENGE_NAMESPACE = "login.challenge"
EMAIL_CODE_NAMESPACE = "email.code"
LOGIN_CODE_NAMESPACE = "login.code"


def _code_key(settings: Settings) -> bytes:
    key = settings.auth_code_hmac_key.get_secret_value() or settings.auth_hmac_key.get_secret_value()
    if not key:
        raise auth_error(503, "AUTH_UNAVAILABLE")
    return key.encode()


def code_digest(settings: Settings, namespace: str, challenge_id: str, code: str) -> str:
    return hmac.new(
        _code_key(settings),
        f"{namespace}\0{challenge_id}\0{code}".encode(),
        hashlib.sha256,
    ).hexdigest()


def generate_code(settings: Settings) -> str:
    length = settings.auth_code_length
    return f"{secrets.randbelow(10 ** length):0{length}d}"


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _expires_at(settings: Settings, now: datetime) -> datetime:
    return now + timedelta(minutes=settings.auth_code_ttl_min)


async def issue_email_challenge(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    *,
    ip_truncated: str = "",
    user_agent_hash: str | None = None,
) -> tuple[str, str]:
    now = utcnow()
    challenge_id = secrets.token_urlsafe(32)
    code = generate_code(settings)
    await session.execute(update(EmailVerificationChallenge).where(
        EmailVerificationChallenge.user_id == user_id,
        EmailVerificationChallenge.consumed_at.is_(None),
    ).values(consumed_at=now))
    session.add(EmailVerificationChallenge(
        id_hmac=auth_digest(settings, EMAIL_CHALLENGE_NAMESPACE, challenge_id),
        user_id=user_id,
        purpose="register",
        code_hmac=code_digest(settings, EMAIL_CODE_NAMESPACE, challenge_id, code),
        attempts=0,
        expires_at=_expires_at(settings, now),
        created_at=now,
        ip_truncated=ip_truncated,
        user_agent_hash=user_agent_hash,
    ))
    return challenge_id, code


async def _load_email_challenge(
    session: AsyncSession, settings: Settings, challenge_id: str,
) -> EmailVerificationChallenge:
    record = await session.get(
        EmailVerificationChallenge,
        auth_digest(settings, EMAIL_CHALLENGE_NAMESPACE, challenge_id),
    )
    if record is None:
        raise auth_error(400, "CHALLENGE_INVALID")
    if record.consumed_at is not None:
        raise auth_error(400, "CODE_INVALID")
    if _aware(record.expires_at) is None or _aware(record.expires_at) <= utcnow():
        raise auth_error(400, "CHALLENGE_INVALID")
    return record


async def verify_email_code(
    session: AsyncSession, settings: Settings, challenge_id: str, code: str,
) -> User:
    record = await _load_email_challenge(session, settings, challenge_id)
    if not record.code_hmac:
        raise auth_error(400, "CHALLENGE_INVALID")
    if record.attempts >= settings.auth_code_max_attempts:
        raise auth_error(429, "CODE_ATTEMPTS_EXCEEDED")

    expected = code_digest(settings, EMAIL_CODE_NAMESPACE, challenge_id, code)
    if len(code) != settings.auth_code_length or not hmac.compare_digest(record.code_hmac, expected):
        record.attempts += 1
        await session.commit()
        logger.warning("auth.code_rejected", extra={"auth_challenge": "email"})
        raise auth_error(400, "CODE_INVALID")

    user = await session.get(User, record.user_id)
    if user is None:
        raise auth_error(400, "CHALLENGE_INVALID")

    now = utcnow()
    await session.execute(update(EmailVerificationChallenge).where(
        EmailVerificationChallenge.user_id == user.id,
        EmailVerificationChallenge.consumed_at.is_(None),
    ).values(consumed_at=now))
    user.status = "active"
    user.email_verified_at = now
    user.updated_at = now
    return user


async def resend_email_code(
    session: AsyncSession, settings: Settings, challenge_id: str,
) -> tuple[User, str]:
    record = await _load_email_challenge(session, settings, challenge_id)
    user = await session.get(User, record.user_id)
    if user is None or user.status != "pending":
        raise auth_error(400, "CHALLENGE_INVALID")

    now = utcnow()
    created = _aware(record.created_at)
    if created is not None:
        elapsed = (now - created).total_seconds()
        if elapsed < settings.auth_code_resend_seconds:
            retry_after = math.ceil(settings.auth_code_resend_seconds - elapsed)
            raise ApiError(
                429,
                "RESEND_TOO_SOON",
                "auth.error.resend_too_soon",
                headers={"Retry-After": str(retry_after)},
            )

    code = generate_code(settings)
    record.purpose = "resend"
    record.code_hmac = code_digest(settings, EMAIL_CODE_NAMESPACE, challenge_id, code)
    record.attempts = 0
    record.expires_at = _expires_at(settings, now)
    record.created_at = now
    return user, code


async def issue_login_challenge(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    *,
    ip_truncated: str = "",
) -> tuple[str, str]:
    now = utcnow()
    challenge_id = secrets.token_urlsafe(32)
    code = generate_code(settings)
    await session.execute(update(LoginChallenge).where(
        LoginChallenge.user_id == user_id,
        LoginChallenge.consumed_at.is_(None),
    ).values(consumed_at=now))
    session.add(LoginChallenge(
        id_hmac=auth_digest(settings, LOGIN_CHALLENGE_NAMESPACE, challenge_id),
        user_id=user_id,
        code_hmac=code_digest(settings, LOGIN_CODE_NAMESPACE, challenge_id, code),
        attempts=0,
        expires_at=now + timedelta(minutes=settings.auth_login_challenge_ttl_min),
        created_at=now,
        ip_truncated=ip_truncated,
    ))
    return challenge_id, code


async def _load_login_challenge(
    session: AsyncSession, settings: Settings, challenge_id: str,
) -> LoginChallenge:
    record = await session.get(
        LoginChallenge,
        auth_digest(settings, LOGIN_CHALLENGE_NAMESPACE, challenge_id),
    )
    if record is None:
        raise auth_error(400, "CHALLENGE_INVALID")
    if record.consumed_at is not None:
        raise auth_error(400, "CODE_INVALID")
    if _aware(record.expires_at) is None or _aware(record.expires_at) <= utcnow():
        raise auth_error(400, "CHALLENGE_INVALID")
    return record


async def verify_login_code(
    session: AsyncSession, settings: Settings, challenge_id: str, code: str,
) -> User:
    record = await _load_login_challenge(session, settings, challenge_id)
    if record.attempts >= settings.auth_code_max_attempts:
        raise auth_error(429, "CODE_ATTEMPTS_EXCEEDED")

    expected = code_digest(settings, LOGIN_CODE_NAMESPACE, challenge_id, code)
    if len(code) != settings.auth_code_length or not hmac.compare_digest(record.code_hmac, expected):
        record.attempts += 1
        await session.commit()
        logger.warning("auth.code_rejected", extra={"auth_challenge": "login"})
        raise auth_error(400, "CODE_INVALID")

    user = await session.get(User, record.user_id)
    if user is None or user.status != "active" or user.email_verified_at is None:
        raise auth_error(400, "CHALLENGE_INVALID")

    now = utcnow()
    await session.execute(update(LoginChallenge).where(
        LoginChallenge.user_id == user.id,
        LoginChallenge.consumed_at.is_(None),
    ).values(consumed_at=now))
    return user


async def resend_login_code(
    session: AsyncSession, settings: Settings, challenge_id: str,
) -> tuple[User, str]:
    record = await _load_login_challenge(session, settings, challenge_id)
    user = await session.get(User, record.user_id)
    if user is None or user.status != "active" or user.email_verified_at is None:
        raise auth_error(400, "CHALLENGE_INVALID")

    now = utcnow()
    created = _aware(record.created_at)
    if created is not None:
        elapsed = (now - created).total_seconds()
        if elapsed < settings.auth_code_resend_seconds:
            retry_after = math.ceil(settings.auth_code_resend_seconds - elapsed)
            raise ApiError(
                429,
                "RESEND_TOO_SOON",
                "auth.error.resend_too_soon",
                headers={"Retry-After": str(retry_after)},
            )

    code = generate_code(settings)
    record.code_hmac = code_digest(settings, LOGIN_CODE_NAMESPACE, challenge_id, code)
    record.attempts = 0
    record.expires_at = now + timedelta(minutes=settings.auth_login_challenge_ttl_min)
    record.created_at = now
    return user, code
