from __future__ import annotations

import hashlib
import json

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_session, get_settings, require_csrf
from ..profile_models import ProfileAvatar, ProfileTheme
from ..profile_schemas import (
    AchievementsResponse,
    AvatarsResponse,
    AvatarCatalogItem,
    ShareLinkRequest,
    ShareLinkResponse,
    ThemesResponse,
    ThemeCatalogItem,
    UsernameChange,
    UsernameChangeResponse,
    ProfilePatch,
    ProfileResponse,
)
from ..services import profile as profile_service
from ..services import sessions
from ..services.auth_rate import rate_limit, subject_ip

router = APIRouter(prefix="/api/v1/profile", tags=["profile"])
public_router = APIRouter(prefix="/api/v1/public", tags=["public-profile"])

CATALOG_CACHE = "public, max-age=3600"


def catalog_etag(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return f'"{hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:32]}"'


@router.get("/themes", response_model=None)
async def read_themes(
    request: Request,
    response: Response,
    if_none_match: str | None = Header(default=None),
    session: AsyncSession = Depends(get_session),
) -> ThemesResponse | Response:
    rows = await session.scalars(
        select(ProfileTheme).where(ProfileTheme.is_active.is_(True)).order_by(ProfileTheme.sort_order, ProfileTheme.id)
    )
    payload = {
        "themes": [
            ThemeCatalogItem(
                id=row.id,
                name_key=row.name_key,
                background_token=row.background_token,
                accent_token=row.accent_token,
                frame_token=row.frame_token,
                required_plan=row.required_plan,
            ).model_dump()
            for row in rows
        ],
    }
    etag = catalog_etag(payload)
    if if_none_match == etag:
        return Response(status_code=304, headers={"ETag": etag, "Cache-Control": CATALOG_CACHE})
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = CATALOG_CACHE
    return payload


@router.get("/avatars", response_model=None)
async def read_avatars(
    request: Request,
    response: Response,
    if_none_match: str | None = Header(default=None),
    session: AsyncSession = Depends(get_session),
) -> AvatarsResponse | Response:
    rows = await session.scalars(select(ProfileAvatar).where(ProfileAvatar.is_active.is_(True)).order_by(ProfileAvatar.id))
    payload = {
        "avatars": [
            AvatarCatalogItem(
                id=row.id,
                asset_path=row.asset_path,
                alt_text_key=row.alt_text_key,
            ).model_dump()
            for row in rows
        ],
    }
    etag = catalog_etag(payload)
    if if_none_match == etag:
        return Response(status_code=304, headers={"ETag": etag, "Cache-Control": CATALOG_CACHE})
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = CATALOG_CACHE
    return payload


@router.get("/me")
async def get_profile(
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> ProfileResponse:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "profile.read", user.id, settings.rate_profile_read, 60)
    return await profile_service.read_profile(session, user, settings)


@router.patch("/me", dependencies=[Depends(require_csrf)])
async def patch_profile(
    payload: ProfilePatch,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> ProfileResponse:
    # The limiter uses its own transaction. Touch the session only after its write.
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "profile.patch.minute", user.id, settings.rate_profile_patch, 60)
    _, user = await sessions.active_session(request, session)
    return await profile_service.update_profile(session, user, settings, payload)


@router.post("/me/username", dependencies=[Depends(require_csrf)])
async def patch_username(
    payload: UsernameChange,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> UsernameChangeResponse:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "profile.patch.minute", user.id, settings.rate_profile_patch, 60)
    _, user = await sessions.active_session(request, session)
    return await profile_service.change_username(session, user, settings, payload.username)


@router.post("/me/share-link", dependencies=[Depends(require_csrf)])
async def create_share_link(
    payload: ShareLinkRequest,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> ShareLinkResponse:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "profile.patch.minute", user.id, settings.rate_profile_patch, 60)
    _, user = await sessions.active_session(request, session)
    return await profile_service.create_share_link(
        session, user, settings, payload.confirm_visible_fields,
    )


@router.delete("/me/share-link", status_code=204, dependencies=[Depends(require_csrf)])
async def delete_share_link(
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> Response:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "profile.patch.minute", user.id, settings.rate_profile_patch, 60)
    _, user = await sessions.active_session(request, session)
    await profile_service.revoke_share_link(session, user)
    return Response(status_code=204)


@router.get("/me/achievements")
async def read_achievements(
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> AchievementsResponse:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "profile.read", user.id, settings.rate_profile_read, 60)
    return AchievementsResponse(
        achievements=await profile_service.earned_achievements(session, user.id),
    )


@public_router.get("/profiles/{share_token}")
async def public_profile(
    share_token: str,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
):
    await rate_limit(request, "profile.public", subject_ip(request), settings.rate_public_profile, 60)
    payload = await profile_service.read_public_profile(session, settings, share_token)
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Cache-Control"] = "private, max-age=60"
    return payload
