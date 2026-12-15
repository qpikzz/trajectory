from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..errors import ApiError
from ..mentor_locale import request_locale
from ..models import utcnow
from ..services import chats, guide
from ..services.auth_rate import rate_limit
from ..services.onboarding import is_completed
from ..services.storage import lock_owner


class GuideVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    guide_version: str = Field(max_length=24)


class RouteOpen(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: Literal["/plan", "/schedule", "/storage", "/notes", "/progress", "/settings", "/profile"]


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/v1/guide", tags=["guide"], dependencies=[Depends(no_store)])


async def read_access(
    request: Request,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> str:
    await rate_limit(request, "guide.read", user_id, settings.rate_guide_read, 60)
    if not await is_completed(session, user_id):
        raise ApiError(403, "GUIDE_ONBOARDING_REQUIRED", "guide.errors.onboarding")
    return user_id


async def write_access(
    request: Request,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> str:
    await rate_limit(request, "guide.write", user_id, settings.rate_guide_write, 60)
    if not await is_completed(session, user_id):
        raise ApiError(403, "GUIDE_ONBOARDING_REQUIRED", "guide.errors.onboarding")
    await lock_owner(session, user_id)
    return user_id


async def snapshot(session: AsyncSession, user_id: str, row) -> dict:
    if row:
        await guide.sync_domain_evidence(session, row)
    body = await guide.state(session, row, user_id)
    await session.commit()
    return body


@router.get("/me")
async def me(
    user_id: str = Depends(read_access),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    row = await guide.progress(session, user_id)
    if row and not (row.skipped_at or row.dismissed_at):
        await lock_owner(session, user_id)
        await session.refresh(row)
    return await snapshot(session, user_id, row)


@router.post("/start", dependencies=[Depends(require_csrf)])
async def start(
    user_id: str = Depends(write_access),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    return await snapshot(session, user_id, await guide.start(session, user_id))


@router.post("/skip", dependencies=[Depends(require_csrf)])
async def skip(
    payload: GuideVersion,
    request: Request,
    user_id: str = Depends(write_access),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    if payload.guide_version != guide.VERSION:
        raise ApiError(409, "GUIDE_VERSION_OUTDATED", "guide.errors.version")
    row = await guide.start(session, user_id)
    locale = request_locale(request.headers.get("Accept-Language", ""))
    chat = await chats.ensure_mentor_chat(session, user_id, locale)
    row.skipped_at = row.skipped_at or utcnow()
    await session.commit()
    return {"status": "skipped", "mentor_chat_id": chat.id}


@router.post("/dismiss", dependencies=[Depends(require_csrf)])
async def dismiss(
    user_id: str = Depends(write_access),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    row = await guide.start(session, user_id)
    row.dismissed_at = row.dismissed_at or utcnow()
    return await snapshot(session, user_id, row)


@router.post("/restart", dependencies=[Depends(require_csrf)])
async def restart(
    user_id: str = Depends(write_access),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    row = await guide.start(session, user_id)
    row.dismissed_at = None
    row.skipped_at = None
    return await snapshot(session, user_id, row)


@router.post("/route-open", dependencies=[Depends(require_csrf)])
async def route_open(
    payload: RouteOpen,
    request: Request,
    user_id: str = Depends(write_access),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    try:
        rendered = urlsplit(request.headers.get("referer", ""))
    except ValueError:
        raise ApiError(422, "GUIDE_EVENT_INVALID", "guide.event.invalid") from None
    origin = request.headers.get("origin")
    if (rendered.scheme not in {"http", "https"} or not rendered.netloc
            or rendered.path.rstrip("/") != payload.path
            or (origin and origin != f"{rendered.scheme}://{rendered.netloc}")):
        raise ApiError(422, "GUIDE_EVENT_INVALID", "guide.event.invalid")
    row = await guide.progress(session, user_id)
    if row and not (row.dismissed_at or row.skipped_at):
        for step in guide.ROUTES[payload.path]:
            await guide.record(session, row, step, payload.path, "route")
    return await snapshot(session, user_id, row)
