from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy import delete, select, update, text
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import TrustedDevice, User
from ..config import Settings
from ..db import set_database_owner
from ..models import utcnow
from .sessions import token_hash
from .auth_rate import subject_ip


def user_agent_hash(request: Request) -> str:
    return hashlib.sha256(request.headers.get("user-agent", "").encode("utf-8")).hexdigest()


async def lookup(request: Request, session: AsyncSession, settings: Settings) -> TrustedDevice | None:
    token = request.cookies.get(settings.trusted_device_cookie_name)
    digest = token_hash(token)
    if digest is None:
        return None
    now = utcnow()
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(text("SELECT set_config('trajectory.trusted_device_token_hash', :value, true)"), {"value": digest})
    device = await session.scalar(select(TrustedDevice).where(
        TrustedDevice.token_hash == digest,
        TrustedDevice.revoked_at.is_(None),
        TrustedDevice.expires_at > now,
        TrustedDevice.user_agent_hash == user_agent_hash(request),
    ))
    if device is not None:
        await set_database_owner(session, device.user_id)
        await session.execute(update(TrustedDevice).where(TrustedDevice.id == device.id).values(last_used_at=now))
    return device


async def issue(
    request: Request, response: Response, session: AsyncSession, settings: Settings, user: User,
) -> None:
    if user.role == "admin":
        return
    now = utcnow()
    await set_database_owner(session, user.id)
    ua_hash = user_agent_hash(request)
    # One active token per browser fingerprint keeps the device list bounded and rotates tokens.
    await session.execute(update(TrustedDevice).where(
        TrustedDevice.user_id == user.id,
        TrustedDevice.user_agent_hash == ua_hash,
        TrustedDevice.revoked_at.is_(None),
    ).values(revoked_at=now))
    token = secrets.token_urlsafe(32)
    session.add(TrustedDevice(
        user_id=user.id,
        token_hash=token_hash(token),
        created_at=now,
        expires_at=now + timedelta(days=settings.auth_trusted_device_days),
        last_used_at=now,
        user_agent_hash=ua_hash,
        user_agent_raw=request.headers.get("user-agent", "")[:512],
        ip_truncated=subject_ip(request, truncate=True),
    ))
    response.set_cookie(
        settings.trusted_device_cookie_name, token,
        max_age=settings.auth_trusted_device_days * 86400,
        secure=settings.is_production, httponly=True, samesite="lax", path="/",
    )


async def revoke_all(session: AsyncSession, user_id: str) -> None:
    await set_database_owner(session, user_id)
    await session.execute(update(TrustedDevice).where(
        TrustedDevice.user_id == user_id, TrustedDevice.revoked_at.is_(None),
    ).values(revoked_at=utcnow()))


async def delete_all(session: AsyncSession, user_id: str) -> None:
    await set_database_owner(session, user_id)
    await session.execute(delete(TrustedDevice).where(TrustedDevice.user_id == user_id))
