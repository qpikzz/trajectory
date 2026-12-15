from __future__ import annotations

import hashlib
import re
import secrets
from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy import and_, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import ServerSession, User
from ..config import Settings
from ..db import set_database_owner
from ..deletion_models import DeletionJob
from ..errors import ApiError
from ..models import utcnow
from .auth_rate import subject_ip
from .accounts import SIGNUP_ADDRESS_SUFFIX

SESSION_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")


async def lookup_session_token(session: AsyncSession, digest: str, query):
    # Before authentication this grants read access only to the presented hash.
    if session.get_bind().dialect.name != "postgresql":
        return await session.execute(query)
    setting = text("SELECT set_config('trajectory.session_token_hash', :digest, true)")
    await session.execute(setting, {"digest": digest})
    result = await session.execute(query)
    await session.execute(setting, {"digest": ""})
    return result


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
        previous = await lookup_session_token(session, presented, select(ServerSession.user_id).where(
            ServerSession.token_hash == presented, ServerSession.revoked_at.is_(None),
        ))
        previous_owner = previous.scalar_one_or_none()
        if previous_owner is not None:
            await set_database_owner(session, previous_owner)
            await session.execute(update(ServerSession).where(
                ServerSession.user_id == previous_owner, ServerSession.token_hash == presented,
                ServerSession.revoked_at.is_(None),
            ).values(revoked_at=now))

    await set_database_owner(session, user.id)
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
        query = query.where(or_(
            User.email_verified_at.is_not(None),
            and_(User.role == "user", User.email_normalized.endswith(SIGNUP_ADDRESS_SUFFIX)),
        ))
    match = (await lookup_session_token(session, digest, query)).one_or_none()
    if match is None:
        raise unauthorized

    record, user = match
    await set_database_owner(session, user.id)
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        path = request.url.path
        allowed = (
            path.startswith("/api/v1/privacy/deletion")
            or path in {"/api/v1/auth/logout", "/api/v1/auth/logout-all"}
        )
        if not allowed:
            pending = await session.scalar(
                select(DeletionJob.id).where(
                    DeletionJob.user_id == user.id, DeletionJob.status == "scheduled",
                ).limit(1)
            )
            if pending is not None:
                raise ApiError(
                    409, "DELETION_ALREADY_SCHEDULED", "privacy.deletion.read_only",
                )
    last_seen = record.last_seen_at
    if last_seen.tzinfo is None:
        last_seen = last_seen.replace(tzinfo=now.tzinfo)
    if touch and last_seen <= now - timedelta(minutes=1):
        renewed = await session.execute(update(ServerSession).where(
            ServerSession.id == record.id, ServerSession.user_id == user.id,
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
        ServerSession.id == record.id, ServerSession.user_id == record.user_id, ServerSession.revoked_at.is_(None)
    ).values(revoked_at=utcnow()))
    # Logout revokes only the device represented by the current cookie; a missing/invalid
    # device cookie is harmless.
    device_token = token_hash(request.cookies.get(settings.trusted_device_cookie_name))
    if device_token is not None:
        from ..auth_models import TrustedDevice
        await session.execute(update(TrustedDevice).where(
            TrustedDevice.token_hash == device_token, TrustedDevice.user_id == record.user_id,
            TrustedDevice.revoked_at.is_(None),
        ).values(revoked_at=utcnow()))
    await session.commit()
    clear_auth_cookies(response, settings)


def clear_auth_cookies(response: Response, settings: Settings) -> None:
    for name in (settings.session_cookie_name, settings.csrf_cookie_name, settings.trusted_device_cookie_name):
        response.delete_cookie(
            name, path="/", secure=settings.is_production, httponly=name != settings.csrf_cookie_name,
            samesite="lax",
        )


async def revoke_all_for_user(session: AsyncSession, user_id: str) -> None:
    await set_database_owner(session, user_id)
    await session.execute(update(ServerSession).where(
        ServerSession.user_id == user_id, ServerSession.revoked_at.is_(None),
    ).values(revoked_at=utcnow()))


def user_agent_summary(raw: str) -> dict[str, str]:
    agent = raw.lower()
    browser = next((name for token, name in (
        ("edg", "Edge"), ("opr/", "Opera"), ("chrome/", "Chrome"), ("crios/", "Chrome"),
        ("firefox/", "Firefox"), ("fxios/", "Firefox"), ("safari/", "Safari"),
    ) if token in agent), "Unknown")
    platform = next((name for token, name in (
        ("iphone", "iOS"), ("ipad", "iOS"), ("android", "Android"), ("windows", "Windows"),
        ("mac os", "macOS"), ("linux", "Linux"),
    ) if token in agent), "Unknown")
    device = "tablet" if "ipad" in agent or "tablet" in agent else "mobile" if (
        "mobile" in agent or platform in {"Android", "iOS"}
    ) else "desktop" if platform != "Unknown" else "unknown"
    return {"browser": browser, "os": platform, "device": device}


async def list_active_sessions(session: AsyncSession, user: User, settings: Settings) -> list[ServerSession]:
    now = utcnow()
    idle = timedelta(minutes=settings.auth_admin_idle_min) if user.role == "admin" else timedelta(
        days=settings.auth_session_idle_days,
    )
    return list(await session.scalars(
        select(ServerSession).where(
            ServerSession.user_id == user.id, ServerSession.revoked_at.is_(None),
            ServerSession.role_at_issue == user.role, ServerSession.absolute_expires_at > now,
            ServerSession.last_seen_at > now - idle,
        ).order_by(ServerSession.last_seen_at.desc(), ServerSession.id)
    ))
