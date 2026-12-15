from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings
from ..services import achievements
from ..services.auth_rate import rate_limit


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/v1/achievements", tags=["achievements"], dependencies=[Depends(no_store)])
Session = Annotated[AsyncSession, Depends(get_session, scope="function")]
Owner = Annotated[str, Depends(get_current_user_id)]
Config = Annotated[Settings, Depends(get_settings)]


@router.get("/catalog")
async def catalog(
    request: Request, session: Session, settings: Config, owner: Owner,
) -> dict:
    await rate_limit(request, "achievements.read", owner, settings.rate_achievement_read, 60)
    return await achievements.catalog(session)


@router.get("/me")
async def mine(
    request: Request, session: Session, settings: Config, owner: Owner,
    cursor: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int | None, Query(ge=1, le=100)] = None,
) -> dict:
    await rate_limit(request, "achievements.read", owner, settings.rate_achievement_read, 60)
    await achievements.evaluate(session, settings, owner)
    return await achievements.earned(session, owner, cursor, limit or settings.achievement_page_size)


@router.get("/me/progress")
async def progress(
    request: Request, session: Session, settings: Config, owner: Owner,
) -> dict:
    await rate_limit(request, "achievements.read", owner, settings.rate_achievement_read, 60)
    await achievements.evaluate(session, settings, owner)
    return await achievements.progress(session, settings, owner)
