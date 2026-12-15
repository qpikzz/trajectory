from __future__ import annotations

import base64
import hashlib
import hmac
import re
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..config import Settings
from ..db import insert_with_conflict_handling, set_database_owner
from ..errors import ApiError
from ..models import utcnow
from ..onboarding_models import InterestArea
from ..profile_catalog import (
    PLAN_RANK,
    PROFILE_AVATARS,
    PROFILE_BACKGROUNDS,
    PROFILE_FRAMES,
    PROFILE_THEMES,
    VISIBLE_FIELDS,
)
from ..profile_models import (
    ProfileAvatar,
    ProfileBackground,
    ProfileFrame,
    ProfileShowcase,
    ProfileTheme,
    UserProfile,
    UsernameHistory,
)
from ..profile_schemas import (
    AVATAR_IDS,
    DEFAULT_AVATAR,
    DEFAULT_THEME,
    EarnedAchievement,
    InterestItem,
    ProfilePatch,
    ProfileResponse,
    PublicInterest,
    PublicProfileResponse,
    PublicShowcaseItem,
    ShareLinkResponse,
    ShowcaseItem,
    UsernameChangeResponse,
)
from . import consents, onboarding, profile_achievements, profile_ownership
from .auth_validation import USERNAME, normalize_display_name, username_reserved

SHARE_TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{16,64}")
SHARE_AUDIENCE = "anyone_with_link"
SHARE_CONSENT_FALLBACK_VERSION = "v1"

ERROR_KEYS = {
    "DISPLAY_NAME_INVALID": "profile.display_name.invalid",
    "AVATAR_INVALID": "profile.avatar.invalid",
    "THEME_INVALID": "profile.theme_invalid",
    "THEME_PREMIUM_REQUIRED": "profile.theme_premium_required",
    "PROFILE_ITEM_UNAVAILABLE": "profile.item_unavailable",
    "CONFIRMATION_REQUIRED": "profile.share.confirmation_required",
    "INTERESTS_READONLY": "profile.interests.read_only",
    "SHOWCASE_LIMIT_EXCEEDED": "profile.showcase.limit_exceeded",
    "ACHIEVEMENT_NOT_EARNED": "profile.showcase.achievement_not_earned",
    "USERNAME_INVALID": "profile.username.invalid",
    "USERNAME_UNAVAILABLE": "profile.username.unavailable",
    "USERNAME_RESERVED": "profile.username.reserved",
    "USERNAME_CHANGE_TOO_SOON": "profile.username.change_too_soon",
    "PUBLIC_PROFILE_NOT_FOUND": "profile.public.not_found",
}


def profile_error(status: int, code: str) -> ApiError:
    return ApiError(status, code, ERROR_KEYS.get(code, f"profile.error.{code.lower()}"))


def _aware(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def iso(value: datetime | None) -> str | None:
    aware = _aware(value)
    if aware is None:
        return None
    return aware.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def share_token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def derive_share_token(settings: Settings, user_id: str, created_at: datetime) -> str:
    key = settings.auth_hmac_key.get_secret_value()
    material = f"profile-share\0{user_id}\0{_aware(created_at).isoformat()}".encode()
    digest = hmac.new(key.encode(), material, hashlib.sha256).digest()[:16]
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def share_url_for(settings: Settings, profile: UserProfile) -> str | None:
    created = _aware(profile.share_token_created_at)
    if profile.privacy_mode != "link" or not profile.share_token_hash or created is None:
        return None
    token = derive_share_token(settings, profile.user_id, created)
    if not hmac.compare_digest(share_token_hash(token), profile.share_token_hash):
        return None
    return f"/p/{token}"


def next_username_change(settings: Settings, profile: UserProfile) -> str | None:
    changed = _aware(profile.username_changed_at)
    if changed is None:
        return None
    return iso(changed + timedelta(days=settings.profile_username_change_days))


def public_consent_version(settings: Settings) -> str:
    return consents.current_version(settings, "public_profile_sharing") or SHARE_CONSENT_FALLBACK_VERSION


async def seed_profile_catalogs(session: AsyncSession) -> None:
    existing_themes = set(await session.scalars(select(ProfileTheme.id)))
    for theme in PROFILE_THEMES:
        if theme["id"] not in existing_themes:
            session.add(ProfileTheme(**theme))
    existing_backgrounds = set(await session.scalars(select(ProfileBackground.id)))
    for background in PROFILE_BACKGROUNDS:
        if background["id"] not in existing_backgrounds:
            session.add(ProfileBackground(**background))
    existing_frames = set(await session.scalars(select(ProfileFrame.id)))
    for frame in PROFILE_FRAMES:
        if frame["id"] not in existing_frames:
            session.add(ProfileFrame(**frame))
    existing_avatars = set(await session.scalars(select(ProfileAvatar.id)))
    for avatar in PROFILE_AVATARS:
        if avatar["id"] not in existing_avatars:
            session.add(ProfileAvatar(**avatar))


async def ensure_profile(session: AsyncSession, user: User) -> UserProfile:
    profile = await session.get(UserProfile, user.id)
    if profile is None:
        profile = UserProfile(
            user_id=user.id,
            avatar_id=DEFAULT_AVATAR,
            theme_id=DEFAULT_THEME,
            privacy_mode="private",
        )
        session.add(profile)
        await session.flush()
    return profile


def plan_allows(user_plan: str, required_plan: str | None) -> bool:
    return not required_plan or PLAN_RANK.get(user_plan, 0) >= PLAN_RANK.get(required_plan, 0)


async def reconcile_visuals(session: AsyncSession, user: User, profile: UserProfile, settings: Settings) -> None:
    theme = await session.get(ProfileTheme, profile.theme_id)
    if (
        theme is None
        or not theme.is_active
        or (
            not plan_allows(user.plan, theme.required_plan)
            and not await profile_ownership.owns_profile_asset(session, user.id, "theme", profile.theme_id)
        )
    ):
        profile.theme_id = DEFAULT_THEME

    for slot, model, item_type, default in (
        ("background_id", ProfileBackground, "background", settings.profile_background_default_id),
        ("frame_id", ProfileFrame, "frame", settings.profile_frame_default_id),
    ):
        item_id = getattr(profile, slot)
        if not item_id:
            continue
        item = await session.get(model, item_id)
        if (
            item is None
            or not item.is_active
            or (
                not plan_allows(user.plan, item.required_plan)
                and not await profile_ownership.owns_profile_asset(session, user.id, item_type, item_id)
            )
        ):
            setattr(profile, slot, default if default and default != item_id else None)


async def _validate_theme(
    session: AsyncSession, user: User, theme_id: str,
) -> None:
    theme = await session.get(ProfileTheme, theme_id)
    if theme is None or not theme.is_active:
        raise profile_error(422, "THEME_INVALID")
    if not plan_allows(user.plan, theme.required_plan) and not await profile_ownership.owns_profile_asset(
        session, user.id, "theme", theme_id,
    ):
        raise profile_error(403, "THEME_PREMIUM_REQUIRED")


async def _validate_slot(
    session: AsyncSession, user: User, model, item_type: str, item_id: str | None,
) -> None:
    if item_id is None:
        return
    item = await session.get(model, item_id)
    if item is None or not item.is_active:
        raise profile_error(403, "PROFILE_ITEM_UNAVAILABLE")
    if not plan_allows(user.plan, item.required_plan) and not await profile_ownership.owns_profile_asset(
        session, user.id, item_type, item_id,
    ):
        raise profile_error(403, "PROFILE_ITEM_UNAVAILABLE")


async def _interests(session: AsyncSession, user_id: str, *, public: bool = False):
    summary = await onboarding.summary(session, user_id)
    rows = summary["interests"]
    ids = [row["interest_area_id"] for row in rows]
    groups = {}
    if ids:
        groups = {
            area.id: area.group
            for area in await session.scalars(select(InterestArea).where(InterestArea.id.in_(ids)))
        }
    if public:
        return [
            PublicInterest(
                slug=row["slug"],
                name_key=row.get("name_key"),
                is_primary=row["is_primary"],
                custom_text=row.get("custom_text"),
            )
            for row in rows
        ]
    return [
        InterestItem(
            interest_area_id=row["interest_area_id"],
            slug=row["slug"],
            name_key=row.get("name_key"),
            group=groups.get(row["interest_area_id"]),
            is_primary=row["is_primary"],
            custom_text=row.get("custom_text"),
        )
        for row in rows
    ]


async def _earned(session: AsyncSession, user_id: str, ids: list[str] | None = None) -> list[dict]:
    return await profile_achievements.earned_achievements(session, user_id, ids)


async def _showcase(session: AsyncSession, user_id: str, earned: list[dict], *, public: bool):
    earned_map = {row["id"]: row for row in earned}
    rows = await session.scalars(
        select(ProfileShowcase).where(ProfileShowcase.user_id == user_id).order_by(ProfileShowcase.position)
    )
    items = []
    for row in rows:
        achievement = earned_map.get(row.achievement_id)
        if achievement is None:
            continue
        if public:
            items.append(PublicShowcaseItem(
                achievement_id=row.achievement_id,
                title_key=achievement["title_key"],
                icon=achievement["icon"],
                earned_at=iso(achievement["earned_at"]),
            ))
        else:
            items.append(ShowcaseItem(
                achievement_id=row.achievement_id,
                title_key=achievement["title_key"],
                icon=achievement["icon"],
                earned_at=iso(achievement["earned_at"]),
                position=row.position,
            ))
    return items


async def read_profile(session: AsyncSession, user: User, settings: Settings) -> ProfileResponse:
    profile = await ensure_profile(session, user)
    await reconcile_visuals(session, user, profile, settings)
    earned = await _earned(session, user.id)
    return ProfileResponse(
        username=user.username,
        display_name=user.display_name,
        avatar_id=profile.avatar_id,
        theme_id=profile.theme_id,
        background_id=profile.background_id,
        frame_id=profile.frame_id,
        privacy_mode=profile.privacy_mode,
        share_url=share_url_for(settings, profile),
        plan=user.plan,
        plan_badge=None if user.plan == "free" else user.plan,
        interests=await _interests(session, user.id),
        primary_interest_area_id=(await onboarding.summary(session, user.id))["primary_interest_area_id"],
        showcase=await _showcase(session, user.id, earned, public=False),
        achievements_available_count=len(earned),
        username_next_change_at=next_username_change(settings, profile),
    )


async def update_profile(
    session: AsyncSession, user: User, settings: Settings, payload: ProfilePatch,
) -> ProfileResponse:
    if payload.readonly_interests_supplied():
        raise profile_error(422, "INTERESTS_READONLY")

    profile = await ensure_profile(session, user)
    display_name = None
    if payload.display_name is not None:
        try:
            display_name = normalize_display_name(payload.display_name, settings)
        except ApiError as exc:
            if exc.code == "DISPLAY_NAME_INVALID":
                raise profile_error(422, "DISPLAY_NAME_INVALID") from exc
            raise
    if payload.avatar_id is not None and payload.avatar_id not in AVATAR_IDS:
        raise profile_error(422, "AVATAR_INVALID")
    if payload.theme_id is not None:
        await _validate_theme(session, user, payload.theme_id)
    if "background_id" in payload.model_fields_set:
        await _validate_slot(session, user, ProfileBackground, "background", payload.background_id)
    if "frame_id" in payload.model_fields_set:
        await _validate_slot(session, user, ProfileFrame, "frame", payload.frame_id)

    showcase_ids = None
    if payload.showcase_achievement_ids is not None:
        showcase_ids = list(payload.showcase_achievement_ids)
        if len(set(showcase_ids)) != len(showcase_ids):
            raise profile_error(422, "VALIDATION_ERROR")
        if len(showcase_ids) > settings.profile_showcase_max:
            raise profile_error(422, "SHOWCASE_LIMIT_EXCEEDED")
        earned_ids = {row["id"] for row in await _earned(session, user.id, showcase_ids)}
        if set(showcase_ids) - earned_ids:
            raise profile_error(422, "ACHIEVEMENT_NOT_EARNED")

    if display_name is not None:
        user.display_name = display_name
    if payload.avatar_id is not None:
        profile.avatar_id = payload.avatar_id
    if payload.theme_id is not None:
        profile.theme_id = payload.theme_id
    if "background_id" in payload.model_fields_set:
        profile.background_id = payload.background_id
    if "frame_id" in payload.model_fields_set:
        profile.frame_id = payload.frame_id
    if showcase_ids is not None:
        await session.execute(delete(ProfileShowcase).where(ProfileShowcase.user_id == user.id))
        session.add_all(
            ProfileShowcase(user_id=user.id, achievement_id=achievement_id, position=position)
            for position, achievement_id in enumerate(showcase_ids)
        )
    profile.updated_at = utcnow()
    await session.flush()
    return await read_profile(session, user, settings)


async def create_share_link(
    session: AsyncSession, user: User, settings: Settings, confirm_visible_fields: bool,
) -> ShareLinkResponse:
    profile = await ensure_profile(session, user)
    if profile.privacy_mode == "private" and not confirm_visible_fields:
        raise profile_error(422, "CONFIRMATION_REQUIRED")

    now = utcnow()
    token = derive_share_token(settings, user.id, now)
    profile.privacy_mode = "link"
    profile.share_token_hash = share_token_hash(token)
    profile.share_token_created_at = now
    version = public_consent_version(settings)
    decision = await consents.record_public_profile(
        session, user.id, list(VISIBLE_FIELDS), SHARE_AUDIENCE, version,
    )
    profile.updated_at = now
    await session.flush()
    return ShareLinkResponse(
        share_url=f"/p/{token}",
        created_at=iso(now),
        visible_fields=list(VISIBLE_FIELDS),
        consent_id=decision.event_id,
        consent_version=version,
    )


async def revoke_share_link(session: AsyncSession, user: User) -> datetime:
    profile = await ensure_profile(session, user)
    profile.privacy_mode = "private"
    profile.share_token_hash = None
    profile.share_token_created_at = None
    profile.updated_at = utcnow()
    await consents.revoke_public_profile(session, user.id)
    await session.flush()
    return profile.updated_at


async def change_username(
    session: AsyncSession, user: User, settings: Settings, requested: str,
) -> UsernameChangeResponse:
    if not isinstance(requested, str) or USERNAME.fullmatch(requested) is None:
        raise profile_error(422, "USERNAME_INVALID")
    username = requested
    if username_reserved(username, settings):
        raise profile_error(409, "USERNAME_RESERVED")

    profile = await ensure_profile(session, user)
    now = utcnow()
    changed = _aware(profile.username_changed_at)
    if changed is not None and now - changed < timedelta(days=settings.profile_username_change_days):
        raise profile_error(429, "USERNAME_CHANGE_TOO_SOON")
    if username == user.username:
        raise profile_error(409, "USERNAME_UNAVAILABLE")
    if await session.scalar(select(User.id).where(User.username == username).limit(1)) is not None:
        raise profile_error(409, "USERNAME_UNAVAILABLE")

    reserved = await session.get(UsernameHistory, username)
    if reserved is not None and _aware(reserved.reserved_until) > now and reserved.user_id != user.id:
        raise profile_error(409, "USERNAME_RESERVED")

    old_username = user.username
    statement = insert_with_conflict_handling(session, UsernameHistory).values(
        username=old_username,
        user_id=user.id,
        released_at=now,
        reserved_until=now + timedelta(days=settings.profile_username_reserve_days),
    )
    await session.execute(statement.on_conflict_do_update(
        index_elements=[UsernameHistory.username],
        set_={
            "user_id": user.id,
            "released_at": now,
            "reserved_until": now + timedelta(days=settings.profile_username_reserve_days),
        },
    ))
    user.username = username
    profile.username_changed_at = now
    profile.updated_at = now
    await session.flush()
    return UsernameChangeResponse(
        username=username,
        username_next_change_at=next_username_change(settings, profile),
    )


async def _lookup_share_profile(session: AsyncSession, digest: str) -> UserProfile | None:
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(text("SELECT set_config('trajectory.share_token_hash', :digest, true)"), {
            "digest": digest,
        })
    profile = await session.scalar(
        select(UserProfile).where(
            UserProfile.share_token_hash == digest,
            UserProfile.privacy_mode == "link",
        )
    )
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(text("SELECT set_config('trajectory.share_token_hash', '', true)"))
    return profile


async def read_public_profile(session: AsyncSession, settings: Settings, token: str) -> PublicProfileResponse:
    if not SHARE_TOKEN_PATTERN.fullmatch(token):
        raise profile_error(404, "PUBLIC_PROFILE_NOT_FOUND")
    profile = await _lookup_share_profile(session, share_token_hash(token))
    if profile is None:
        raise profile_error(404, "PUBLIC_PROFILE_NOT_FOUND")

    await set_database_owner(session, profile.user_id)
    user = await session.get(User, profile.user_id)
    if user is None:
        raise profile_error(404, "PUBLIC_PROFILE_NOT_FOUND")
    earned = await _earned(session, user.id)
    return PublicProfileResponse(
        avatar_id=profile.avatar_id,
        display_name=user.display_name,
        username=user.username,
        interests=await _interests(session, user.id, public=True),
        theme_id=profile.theme_id,
        background_id=profile.background_id,
        frame_id=profile.frame_id,
        showcase=await _showcase(session, user.id, earned, public=True),
        plan_badge=None if user.plan == "free" else user.plan,
    )


async def earned_achievements(session: AsyncSession, user_id: str) -> list[EarnedAchievement]:
    return [
        EarnedAchievement(
            id=row["id"],
            title_key=row["title_key"],
            icon=row["icon"],
            earned_at=iso(row["earned_at"]),
        )
        for row in await _earned(session, user_id)
    ]
