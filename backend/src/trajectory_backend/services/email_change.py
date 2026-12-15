from __future__ import annotations

import secrets
from datetime import timedelta

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import LoginChallenge, PasswordResetChallenge, ServerSession, User
from ..config import Settings
from ..db import insert_with_conflict_handling
from ..errors import ApiError
from ..models import utcnow
from ..settings_models import EmailChangeChallenge
from . import trusted_devices
from .auth_rate import auth_digest
from .auth_validation import auth_error
from .verification import MailJob, as_utc, new_code

TTL = 600
MAX_ATTEMPTS = 5


def password_proof(settings: Settings, user: User) -> str:
    return auth_digest(settings, "email.change.password", user.password_hash)


async def start(
    session: AsyncSession, settings: Settings, user: User, new_address: str,
) -> tuple[str, tuple[MailJob, MailJob]]:
    token = secrets.token_urlsafe(32)
    digest = auth_digest(settings, "email.change.id", token)
    old_code, new_address_code = new_code(), new_code()
    while old_code == new_address_code:
        new_address_code = new_code()
    values = {
        "id_hmac": digest, "old_email": user.email_normalized, "new_email": new_address,
        "password_proof": password_proof(settings, user),
        "old_code_hmac": auth_digest(settings, "email.change.old", digest + old_code),
        "new_code_hmac": auth_digest(settings, "email.change.new", digest + new_address_code),
        "expires_at": utcnow() + timedelta(seconds=TTL), "attempts": 0, "consumed_at": None,
    }
    await session.execute(insert_with_conflict_handling(session, EmailChangeChallenge).values(
        user_id=user.id, **values,
    ).on_conflict_do_update(index_elements=[EmailChangeChallenge.user_id], set_=values))
    return token, (
        MailJob("email_change_code", user.email_normalized, {"code": old_code, "ttl_minutes": TTL // 60}),
        MailJob("email_change_code", new_address, {"code": new_address_code, "ttl_minutes": TTL // 60}),
    )


async def confirm(
    session: AsyncSession, settings: Settings, user_id: str, current_session_id: str,
    token: str, old_code: str, new_address_code: str,
) -> tuple[str, tuple[MailJob, MailJob]]:
    digest = auth_digest(settings, "email.change.id", token)
    # Serialize confirmation with other attempts on both supported databases.
    result = await session.execute(update(EmailChangeChallenge).where(
        EmailChangeChallenge.user_id == user_id, EmailChangeChallenge.id_hmac == digest,
    ).values(attempts=EmailChangeChallenge.attempts).returning(EmailChangeChallenge))
    challenge = result.scalar_one_or_none()
    if challenge is None or challenge.consumed_at is not None:
        raise auth_error(400, "EMAIL_CHANGE_CODE_INVALID")
    now = utcnow()
    if as_utc(challenge.expires_at) <= now:
        raise auth_error(410, "EMAIL_CHANGE_EXPIRED")
    remaining = max(1, int((as_utc(challenge.expires_at) - now).total_seconds()))
    if challenge.attempts >= MAX_ATTEMPTS:
        raise _locked(remaining)
    old_matches = secrets.compare_digest(
        challenge.old_code_hmac, auth_digest(settings, "email.change.old", digest + old_code),
    )
    new_matches = secrets.compare_digest(
        challenge.new_code_hmac, auth_digest(settings, "email.change.new", digest + new_address_code),
    )
    if not (old_matches and new_matches):
        challenge.attempts += 1
        await session.commit()
        if challenge.attempts >= MAX_ATTEMPTS:
            raise _locked(remaining)
        raise auth_error(400, "EMAIL_CHANGE_CODE_INVALID")

    user = await session.scalar(select(User).where(User.id == user_id).with_for_update().execution_options(
        populate_existing=True,
    ))
    if (user is None or user.status != "active" or user.email_verified_at is None
            or user.email_normalized != challenge.old_email
            or not secrets.compare_digest(challenge.password_proof, password_proof(settings, user))):
        raise auth_error(400, "EMAIL_CHANGE_CODE_INVALID")
    challenge.consumed_at = now
    try:
        async with session.begin_nested():
            user.email_normalized = challenge.new_email
            user.email_verified_at = now
            await session.flush()
    except IntegrityError:
        await session.commit()
        raise auth_error(409, "EMAIL_UNAVAILABLE") from None

    await session.execute(update(ServerSession).where(
        ServerSession.user_id == user_id, ServerSession.id != current_session_id,
        ServerSession.revoked_at.is_(None),
    ).values(revoked_at=now))
    await trusted_devices.revoke_all(session, user_id)
    for model in (LoginChallenge, PasswordResetChallenge):
        await session.execute(delete(model).where(model.user_id == user_id))
    return challenge.new_email, (
        MailJob("email_changed", challenge.old_email, {}),
        MailJob("email_changed", challenge.new_email, {}),
    )


def _locked(retry_after: int) -> ApiError:
    return ApiError(
        429, "CODE_ATTEMPTS_EXCEEDED", "auth.error.code_attempts_exceeded",
        headers={"Retry-After": str(retry_after)},
    )
