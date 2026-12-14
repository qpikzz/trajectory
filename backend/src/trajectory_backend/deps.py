from __future__ import annotations

import secrets
from collections.abc import AsyncIterator
from urllib.parse import urlsplit

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from .config import Settings
from .errors import ApiError
from .services.sessions import active_session


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    sessionmaker = request.app.state.sessionmaker
    async with sessionmaker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_current_user_id(
    request: Request, session: AsyncSession = Depends(get_session, scope="function"),
) -> str:
    _, user = await active_session(request, session)
    # Release the session refresh before handlers open separate rate-limit transactions.
    await session.commit()
    return user.id


def require_csrf(request: Request) -> None:
    settings: Settings = request.app.state.settings
    header = request.headers.get("X-CSRF-Token")
    cookie = request.cookies.get(settings.csrf_cookie_name)
    if not header or not cookie or not secrets.compare_digest(header.encode(), cookie.encode()):
        raise ApiError(403, "CSRF_INVALID", "common.error.csrf_invalid")

    origin = request.headers.get("origin")
    if origin is None:
        try:
            referer = urlsplit(request.headers.get("referer", ""))
            if referer.scheme in {"http", "https"} and referer.netloc and "@" not in referer.netloc:
                origin = f"{referer.scheme}://{referer.netloc}"
        except ValueError:
            pass

    allowed_origins = settings.allowed_origins
    if not allowed_origins and not settings.is_production:
        allowed_origins = [f"{request.url.scheme}://{request.url.netloc}"]
    if origin not in allowed_origins:
        raise ApiError(403, "CSRF_INVALID", "common.error.csrf_invalid")
