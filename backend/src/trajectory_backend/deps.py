from __future__ import annotations

import secrets
import uuid
from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from .config import Settings
from .errors import ApiError
from .security import verify_session_token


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


def get_current_user_id(request: Request) -> str:
    settings: Settings = request.app.state.settings
    token = request.cookies.get(settings.session_cookie_name)
    subject = verify_session_token(token, settings.session_secret)
    if subject is None:
        raise ApiError(401, "UNAUTHENTICATED", "common.error.unauthenticated")
    try:
        return str(uuid.UUID(subject))
    except ValueError as exc:
        raise ApiError(401, "UNAUTHENTICATED", "common.error.unauthenticated") from exc


def require_csrf(request: Request) -> None:
    settings: Settings = request.app.state.settings
    header = request.headers.get("X-CSRF-Token")
    cookie = request.cookies.get(settings.csrf_cookie_name)
    if not header or not cookie or not secrets.compare_digest(header, cookie):
        raise ApiError(403, "CSRF_INVALID", "common.error.csrf_invalid")

    origin = request.headers.get("origin")
    if origin and settings.allowed_origins and origin not in settings.allowed_origins:
        raise ApiError(403, "CSRF_INVALID", "common.error.csrf_invalid")
