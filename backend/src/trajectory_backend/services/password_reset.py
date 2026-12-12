from __future__ import annotations

import hmac
import secrets
from dataclasses import dataclass
from datetime import timedelta

from fastapi import Request
from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import PasswordResetChallenge, User
from ..config import Settings
from ..db import set_database_owner
from ..models import utcnow
from .auth_rate import auth_digest
from .auth_validation import auth_error, normalize_email
from .verification import MailJob, new_code


@dataclass(frozen=True)
class ResetKind:
    template: str = "password_reset_code"


PASSWORD_RESET = ResetKind()


def challenge_digest(settings: Settings, value: str) -> str:
    return auth_digest(settings, "password.reset.challenge", value)


def code_digest(settings: Settings, challenge_hmac: str, code: str) -> str:
    return auth_digest(settings, "password.reset.code", f"{challenge_hmac}\0{code}")


def token_digest(settings: Settings, token: str) -> str:
    return auth_digest(settings, "password.reset.token", token)


async def start(request: Request, session: AsyncSession, settings: Settings, email: str) -> str:
    user = await session.scalar(select(User).where(
        User.email_normalized == normalize_email(email), User.status == "active",
    ))
    if user is None:
        return secrets.token_urlsafe(32)
    await set_database_owner(session, user.id)
    await session.execute(delete(PasswordResetChallenge).where(PasswordResetChallenge.user_id == user.id))
    challenge = secrets.token_urlsafe(32)
    challenge_hmac = challenge_digest(settings, challenge)
    code = new_code()
    now = utcnow()
    session.add(PasswordResetChallenge(
        id_hmac=challenge_hmac, user_id=user.id,
        code_hmac=code_digest(settings, challenge_hmac, code), attempts=0,
        expires_at=now + timedelta(minutes=settings.auth_code_ttl_min),
        created_at=now, sent_at=now,
    ))
    await session.commit()
    request.state.password_reset_mail = MailJob(
        PASSWORD_RESET.template, user.email_normalized,
        {"code": code, "ttl_minutes": settings.auth_code_ttl_min}, "security",
    )
    request.state.password_reset_challenge = challenge
    return challenge


async def verify_code(session: AsyncSession, settings: Settings, challenge: str, code: str) -> str:
    digest = challenge_digest(settings, challenge)
    now = utcnow()
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(text("SELECT set_config('trajectory.challenge_hmac', :value, true)"), {"value": digest})
    row = (await session.execute(update(PasswordResetChallenge).where(
        PasswordResetChallenge.id_hmac == digest,
        PasswordResetChallenge.expires_at > now,
        PasswordResetChallenge.attempts < settings.auth_code_max_attempts,
        PasswordResetChallenge.consumed_at.is_(None),
    ).values(attempts=PasswordResetChallenge.attempts + 1).returning(
        PasswordResetChallenge.user_id, PasswordResetChallenge.code_hmac,
    ))).one_or_none()
    if row is None:
        attempts = await session.scalar(select(PasswordResetChallenge.attempts).where(
            PasswordResetChallenge.id_hmac == digest,
        ))
        await session.commit()
        if attempts is not None and attempts >= settings.auth_code_max_attempts:
            raise auth_error(429, "CODE_ATTEMPTS_EXCEEDED")
        raise auth_error(400, "CHALLENGE_INVALID")
    if not hmac.compare_digest(row.code_hmac, code_digest(settings, digest, code)):
        await session.commit()
        raise auth_error(400, "CODE_INVALID")
    token = secrets.token_urlsafe(32)
    await session.execute(update(PasswordResetChallenge).where(
        PasswordResetChallenge.id_hmac == digest, PasswordResetChallenge.consumed_at.is_(None),
    ).values(
        reset_token_hmac=token_digest(settings, token),
        reset_token_expires_at=now + timedelta(minutes=settings.auth_reset_token_ttl_min),
        consumed_at=now,
    ))
    await session.commit()
    return token


async def consume_token(session: AsyncSession, settings: Settings, token: str) -> User:
    digest = token_digest(settings, token)
    now = utcnow()
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(text("SELECT set_config('trajectory.reset_token_hmac', :value, true)"), {"value": digest})
    user_id = await session.scalar(select(PasswordResetChallenge.user_id).where(
        PasswordResetChallenge.reset_token_hmac == digest,
        PasswordResetChallenge.reset_token_expires_at > now,
        PasswordResetChallenge.reset_token_consumed_at.is_(None),
    ))
    if user_id is None:
        await session.commit()
        raise auth_error(400, "RESET_TOKEN_INVALID")
    await set_database_owner(session, user_id)
    user = await session.get(User, user_id)
    if user is None or user.status != "active":
        raise auth_error(400, "RESET_TOKEN_INVALID")
    return user


async def mark_token_used(session: AsyncSession, settings: Settings, token: str) -> None:
    digest = token_digest(settings, token)
    changed = await session.execute(update(PasswordResetChallenge).where(
        PasswordResetChallenge.reset_token_hmac == digest,
        PasswordResetChallenge.reset_token_expires_at > utcnow(),
        PasswordResetChallenge.reset_token_consumed_at.is_(None),
    ).values(reset_token_consumed_at=utcnow()))
    if not changed.rowcount:
        raise auth_error(400, "RESET_TOKEN_INVALID")
