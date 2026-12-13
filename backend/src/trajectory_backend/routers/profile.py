from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..config import Settings
from ..db import insert_with_conflict_handling
from ..deps import get_session, get_settings, require_csrf
from ..errors import ApiError
from ..models import utcnow
from ..profile_models import UserProfile
from ..profile_schemas import AVATAR_IDS, DEFAULT_AVATAR, ProfilePatch, ProfileResponse
from ..services.auth_rate import rate_limit
from ..services.auth_validation import normalize_display_name
from ..services.sessions import active_session

router = APIRouter(prefix="/api/v1/profile", tags=["profile"])


async def read_own_profile(session: AsyncSession, user: User) -> ProfileResponse:
    profile = await session.get(UserProfile, user.id)
    return ProfileResponse(
        username=user.username,
        display_name=user.display_name,
        avatar_id=profile.avatar_id if profile else DEFAULT_AVATAR,
        privacy_mode=profile.privacy_mode if profile else "private",
        plan=user.plan,
        plan_badge=None if user.plan == "free" else user.plan,
    )


@router.get("/me")
async def get_profile(
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
) -> ProfileResponse:
    _, user = await active_session(request, session)
    return await read_own_profile(session, user)


@router.patch("/me", dependencies=[Depends(require_csrf)])
async def patch_profile(
    payload: ProfilePatch,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> ProfileResponse:
    # The limiter uses its own transaction. Touch the session only after its write.
    _, user = await active_session(request, session, touch=False)
    await rate_limit(request, "profile.patch.minute", user.id, settings.rate_profile_patch, 60)
    _, user = await active_session(request, session)

    if payload.display_name is not None:
        user.display_name = normalize_display_name(payload.display_name, settings)
    if payload.avatar_id is not None:
        if payload.avatar_id not in AVATAR_IDS:
            raise ApiError(422, "AVATAR_INVALID", "profile.error.avatar_invalid")
        await session.execute(
            insert_with_conflict_handling(session, UserProfile)
            .values(user_id=user.id, avatar_id=payload.avatar_id)
            .on_conflict_do_update(
                index_elements=[UserProfile.user_id],
                set_={"avatar_id": payload.avatar_id, "updated_at": utcnow()},
            )
        )
    profile = await read_own_profile(session, user)
    await session.commit()
    return profile
