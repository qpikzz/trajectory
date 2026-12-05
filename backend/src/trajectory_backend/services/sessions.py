from __future__ import annotations

import hashlib
import re
import secrets
from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy import and_, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import ServerSession, User
from ..config import Settings
from ..errors import ApiError
from ..models import utcnow
from .auth_rate import subject_ip

SESSION_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")


def token_hash(token: str | None) -> str | None:
    if token is None or not SESSION_TOKEN.fullmatch(token):
        return None
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def set_csrf_cookie(response: Response, settings: Settings) -> str:
    token = secrets.token_urlsafe(32)
    response.set_cookie(
        settings.csrf_cookie_name, token, secure=settings.is_production, samesite="lax", path="/",
    )
    return token


async def issue_session(
    session: AsyncSession,
    request: Request,
    response: Response,
    user: User,
    settings: Settings,
) -> None:
    now = utcnow()
    presented = token_hash(request.cookies.get(settings.session_cookie_name))
    if presented is not None:
        await session.execute(update(ServerSession).where(
            ServerSession.token_hash == presented, ServerSession.revoked_at.is_(None)
        ).values(revoked_at=now))

    token = secrets.token_urlsafe(32)
    lifetime = (
        timedelta(hours=settings.auth_admin_absolute_hours)
        if user.role == "admin"
        else timedelta(days=settings.auth_session_absolute_days)
    )
    session.add(ServerSession(
        user_id=user.id,
        token_hash=token_hash(token),
        created_at=now,
        last_seen_at=now,
        absolute_expires_at=now + lifetime,
        ip_truncated=subject_ip(request, truncate=True),
        user_agent_raw=request.headers.get("user-agent", "")[:512],
        role_at_issue=user.role,
    ))
    await session.commit()
    response.set_cookie(
        settings.session_cookie_name,
        token,
        max_age=int(lifetime.total_seconds()),
        secure=settings.is_production,
        httponly=True,
        samesite="lax",
        path="/",
    )
    set_csrf_cookie(response, settings)


async def active_session(
    request: Request,
    session: AsyncSession,
    *,
    touch: bool = True,
) -> tuple[ServerSession, User]:
    settings: Settings = request.app.state.settings
    digest = token_hash(request.cookies.get(settings.session_cookie_name))
    unauthorized = ApiError(401, "UNAUTHENTICATED", "common.error.unauthenticated")
    if digest is None:
        raise unauthorized

    now = utcnow()
    idle = now - timedelta(days=settings.auth_session_idle_days)
    admin_idle = now - timedelta(minutes=settings.auth_admin_idle_min)
    query = select(ServerSession, User).join(User, ServerSession.user_id == User.id).where(
        ServerSession.token_hash == digest,
        ServerSession.revoked_at.is_(None),
        ServerSession.absolute_expires_at > now,
        User.status == "active",
        User.role == ServerSession.role_at_issue,
        or_(
            and_(User.role == "user", ServerSession.last_seen_at > idle),
            and_(User.role == "admin", ServerSession.last_seen_at > admin_idle),
        ),
    )
    if not settings.allows_test_registration(subject_ip(request)):
        query = query.where(User.email_verified_at.is_not(None))
    match = (await session.execute(query)).one_or_none()
    if match is None:
        raise unauthorized

    record, user = match
    last_seen = record.last_seen_at
    if last_seen.tzinfo is None:
        last_seen = last_seen.replace(tzinfo=now.tzinfo)
    if touch and last_seen <= now - timedelta(minutes=1):
        renewed = await session.execute(update(ServerSession).where(
            ServerSession.id == record.id,
            ServerSession.revoked_at.is_(None),
            ServerSession.last_seen_at == record.last_seen_at,
        ).values(last_seen_at=now).execution_options(synchronize_session=False))
        if not renewed.rowcount and (await session.execute(query)).one_or_none() is None:
            raise unauthorized
    return record, user


async def revoke_session(
    request: Request, response: Response, session: AsyncSession, settings: Settings,
) -> None:
    record, _ = await active_session(request, session, touch=False)
    await session.execute(update(ServerSession).where(
        ServerSession.id == record.id, ServerSession.revoked_at.is_(None)
    ).values(revoked_at=utcnow()))
    await session.commit()
    for name in (settings.session_cookie_name, settings.csrf_cookie_name, settings.trusted_device_cookie_name):
        response.delete_cookie(
            name, path="/", secure=settings.is_production, httponly=name != settings.csrf_cookie_name,
            samesite="lax",
        )
