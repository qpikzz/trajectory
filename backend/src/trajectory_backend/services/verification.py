"""One-time six digit codes for email verification and the second login step.

A code is never stored or logged in clear text. The database keeps only an
HMAC-SHA256 digest that is bound to the challenge it was issued for. The client
holds a random challenge id and the database keeps only its HMAC as well.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import math
import secrets
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from fastapi import Request
from sqlalchemy import delete, select, text, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from ..auth_models import Consent, EmailVerificationChallenge, LoginChallenge, User
from ..config import Settings
from ..db import set_database_owner
from ..errors import ApiError
from ..models import utcnow
from .auth_rate import auth_digest, increment
from .auth_validation import auth_error

logger = logging.getLogger(__name__)

MAINTENANCE_DELAY_SECONDS = 60
MAINTENANCE_INTERVAL_SECONDS = 3600
PURGE_BATCH = 100


@dataclass(frozen=True)
class ChallengeKind:
    model: type
    id_namespace: str
    code_namespace: str
    template: str
    # Error returned when a submitted code refers to an unknown or expired challenge.
    gone_code: str
    reject_event: str


EMAIL = ChallengeKind(
    EmailVerificationChallenge, "email.challenge", "email.code", "verify_email",
    "CODE_INVALID", "auth.code_rejected",
)
LOGIN = ChallengeKind(
    LoginChallenge, "login.challenge", "login.code", "login_code",
    "CHALLENGE_INVALID", "auth.2fa_failed",
)
DELETION = ChallengeKind(
    LoginChallenge, "deletion.challenge", "deletion.code", "deletion_code",
    "CODE_INVALID", "auth.deletion_code_rejected",
)


@dataclass(frozen=True)
class MailJob:
    template: str
    to: str = field(repr=False)
    payload: Mapping[str, str | int] = field(repr=False)
    priority: str = "security"


def ttl_seconds(settings: Settings, kind: ChallengeKind) -> int:
    minutes = settings.auth_login_challenge_ttl_min if kind is LOGIN else settings.auth_code_ttl_min
    return minutes * 60


def as_utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def new_code() -> str:
    return f"{secrets.randbelow(10 ** 6):06d}"


def code_digest(settings: Settings, kind: ChallengeKind, id_hmac: str, code: str) -> str:
    # The challenge digest is part of the message, so a code cannot be moved to another challenge.
    return auth_digest(settings, kind.code_namespace, f"{id_hmac}\0{code}")


def code_mail(settings: Settings, kind: ChallengeKind, to: str, code: str) -> MailJob:
    return MailJob(kind.template, to, {"code": code, "ttl_minutes": ttl_seconds(settings, kind) // 60})


def rate_limited(retry_after: int) -> ApiError:
    return ApiError(
        429, "RATE_LIMITED", "common.error.rate_limited", headers={"Retry-After": str(retry_after)},
    )


def resend_too_soon(retry_after: int) -> ApiError:
    return ApiError(
        429, "RESEND_TOO_SOON", "auth.error.resend_too_soon", headers={"Retry-After": str(retry_after)},
    )


async def deliver(sender, job: MailJob) -> None:
    """Send a prepared email after the response; delivery errors are never shown to the client."""
    try:
        await sender.send(job.template, job.to, job.payload, job.priority)
    except Exception as exc:
        logger.warning(
            "mail.send_failed",
            extra={"mail_template": job.template, "mail_error": type(exc).__name__},
        )


async def send_budget(request: Request, settings: Settings, kind: ChallengeKind, user_id: str) -> int:
    """Count one code email for the account.

    Returns the Retry-After value when the hourly limit is exceeded, otherwise 0.
    Registration and login use separate counters, so requests against a decoy
    challenge of a registered address cannot exhaust the owner's login codes.
    The counter uses its own connection, so the caller must not hold uncommitted writes.
    """
    count, retry_after = await increment(request, f"code.send.{kind.template}", user_id, 3600)
    return retry_after if count > settings.auth_code_max_per_hour else 0


async def bind_challenge(session: AsyncSession, id_hmac: str) -> None:
    # Before authentication the policy exposes only the row whose HMAC the caller presents.
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(
            text("SELECT set_config('trajectory.challenge_hmac', :digest, true)"), {"digest": id_hmac},
        )


def create_challenge(
    session: AsyncSession,
    settings: Settings,
    kind: ChallengeKind,
    user_id: str,
    challenge: str | None = None,
    *,
    decoy: bool = False,
) -> tuple[str, str]:
    """Add a challenge row and return the opaque challenge id and the code to send.

    A decoy row looks exactly like a real one but its code is random and is never sent
    to anyone. It lets the registration response for an already known address behave
    like the response for a new one.
    """
    challenge = challenge or secrets.token_urlsafe(32)
    id_hmac = auth_digest(settings, kind.id_namespace, challenge)
    code = new_code() if not decoy else secrets.token_urlsafe(24)
    now = utcnow()
    session.add(kind.model(
        id_hmac=id_hmac,
        user_id=user_id,
        code_hmac=code_digest(settings, kind, id_hmac, code),
        attempts=0,
        expires_at=now + timedelta(seconds=ttl_seconds(settings, kind)),
        sent_at=now,
    ))
    return challenge, code


async def verify_code(
    session: AsyncSession,
    settings: Settings,
    kind: ChallengeKind,
    challenge: str,
    code: str,
) -> str:
    """Check a code and consume its challenge. Returns the owner id; the caller commits."""
    model = kind.model
    id_hmac = auth_digest(settings, kind.id_namespace, challenge)
    now = utcnow()
    await bind_challenge(session, id_hmac)
    # One statement counts the attempt, so parallel guesses cannot exceed the limit.
    claimed = (await session.execute(
        update(model)
        .where(
            model.id_hmac == id_hmac,
            model.expires_at > now,
            model.attempts < settings.auth_code_max_attempts,
        )
        .values(attempts=model.attempts + 1)
        .returning(model.user_id, model.code_hmac)
        .execution_options(synchronize_session=False)
    )).one_or_none()
    if claimed is None:
        locked = await session.scalar(
            select(model.attempts).where(model.id_hmac == id_hmac, model.expires_at > now)
        )
        await session.commit()
        if locked is not None:
            raise auth_error(429, "CODE_ATTEMPTS_EXCEEDED")
        raise auth_error(400, kind.gone_code)

    user_id, stored = claimed
    presented = code_digest(settings, kind, id_hmac, code)
    if not hmac.compare_digest(stored.encode("ascii"), presented.encode("ascii")):
        await session.commit()
        logger.warning(kind.reject_event)
        raise auth_error(400, "CODE_INVALID")

    consumed = await session.execute(
        delete(model).where(model.id_hmac == id_hmac, model.code_hmac == stored).returning(model.user_id)
    )
    if consumed.scalar_one_or_none() is None:
        # Another request used this code first.
        await session.commit()
        raise auth_error(400, kind.gone_code)
    return user_id


async def activate_user(session: AsyncSession, user_id: str) -> bool:
    """Mark a pending account as verified. Returns False if there was nothing to activate."""
    await set_database_owner(session, user_id)
    activated = await session.execute(
        update(User)
        .where(User.id == user_id, User.status == "pending")
        .values(status="active", email_verified_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    await session.execute(
        delete(EmailVerificationChallenge).where(EmailVerificationChallenge.user_id == user_id)
    )
    return bool(activated.rowcount)


async def resend_code(
    request: Request,
    session: AsyncSession,
    settings: Settings,
    kind: ChallengeKind,
    challenge: str,
) -> MailJob | None:
    """Replace the code of an existing challenge. Returns the email to send, if any."""
    model = kind.model
    id_hmac = auth_digest(settings, kind.id_namespace, challenge)
    now = utcnow()
    await bind_challenge(session, id_hmac)
    row = (await session.execute(
        select(model.user_id, model.expires_at, model.sent_at).where(model.id_hmac == id_hmac)
    )).one_or_none()
    if row is None or (kind is LOGIN and as_utc(row.expires_at) <= now):
        await session.commit()
        if kind is LOGIN:
            raise auth_error(400, "CHALLENGE_INVALID")
        # Registration answers an unknown id like a known one and sends nothing.
        return None

    wait = settings.auth_code_resend_seconds - (now - as_utc(row.sent_at)).total_seconds()
    if wait > 0:
        await session.commit()
        raise resend_too_soon(math.ceil(wait))
    owner = (await session.execute(
        select(User.status, User.email_normalized).where(User.id == row.user_id)
    )).one_or_none()
    await session.commit()
    if owner is None:
        raise auth_error(400, "CHALLENGE_INVALID")

    retry_after = await send_budget(request, settings, kind, row.user_id)
    if retry_after:
        raise rate_limited(retry_after)

    code = new_code()
    await bind_challenge(session, id_hmac)
    updated = await session.execute(
        update(model)
        .where(model.id_hmac == id_hmac, model.sent_at == row.sent_at)
        .values(
            code_hmac=code_digest(settings, kind, id_hmac, code),
            attempts=0,
            expires_at=now + timedelta(seconds=ttl_seconds(settings, kind)),
            sent_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    if not updated.rowcount:
        # A parallel resend replaced the code first.
        raise resend_too_soon(settings.auth_code_resend_seconds)
    status, email = owner
    deliverable = status == ("pending" if kind is EMAIL else "active")
    return code_mail(settings, kind, email, code) if deliverable else None


async def start_login_challenge(
    request: Request, session: AsyncSession, settings: Settings, user: User,
) -> tuple[str, MailJob]:
    """Create the second login step for a user whose password was just accepted."""
    # Release writes made while checking the password before the counter uses another connection.
    await session.commit()
    retry_after = await send_budget(request, settings, LOGIN, user.id)
    if retry_after:
        raise rate_limited(retry_after)
    await set_database_owner(session, user.id)
    await session.execute(delete(LoginChallenge).where(LoginChallenge.user_id == user.id))
    challenge, code = create_challenge(session, settings, LOGIN, user.id)
    await session.commit()
    return challenge, code_mail(settings, LOGIN, user.email_normalized, code)


async def start_deletion_challenge(
    session: AsyncSession, settings: Settings, user: User,
) -> tuple[str, MailJob]:
    await set_database_owner(session, user.id)
    await session.execute(delete(LoginChallenge).where(LoginChallenge.user_id == user.id))
    challenge, code = create_challenge(session, settings, DELETION, user.id)
    await session.commit()
    return challenge, code_mail(settings, DELETION, user.email_normalized, code)


async def purge_pending_accounts(
    sessionmaker: async_sessionmaker[AsyncSession], settings: Settings, *, now: datetime | None = None,
) -> int:
    """Delete accounts that were not verified within ``AUTH_PENDING_TTL_HOURS``."""
    cutoff = (now or utcnow()) - timedelta(hours=settings.auth_pending_ttl_hours)
    async with sessionmaker() as session:
        expired = (await session.scalars(
            select(User.id).where(User.status == "pending", User.created_at < cutoff).limit(PURGE_BATCH)
        )).all()
    removed = 0
    for user_id in expired:
        async with sessionmaker() as session:
            await set_database_owner(session, user_id)
            # Children first: SQLite does not cascade and PostgreSQL row security applies to them.
            await session.execute(delete(EmailVerificationChallenge).where(
                EmailVerificationChallenge.user_id == user_id))
            await session.execute(delete(Consent).where(Consent.user_id == user_id))
            deleted = await session.execute(
                delete(User).where(User.id == user_id, User.status == "pending").returning(User.id)
            )
            if deleted.scalar_one_or_none() is not None:
                removed += 1
            await session.commit()
    return removed


async def maintain_auth(sessionmaker: async_sessionmaker[AsyncSession], settings: Settings) -> None:
    await asyncio.sleep(MAINTENANCE_DELAY_SECONDS)
    while True:
        try:
            await purge_pending_accounts(sessionmaker, settings)
        except SQLAlchemyError:
            logger.warning("auth.maintenance_failed")
        await asyncio.sleep(MAINTENANCE_INTERVAL_SECONDS)
