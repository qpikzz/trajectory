from __future__ import annotations

from typing import Any, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, model_validator

AvatarId = Literal["avatar_1", "avatar_2", "avatar_3", "avatar_4"]
AVATAR_IDS = get_args(AvatarId)
DEFAULT_AVATAR = "avatar_1"
DEFAULT_THEME = "theme_default"


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    display_name: str | None = Field(default=None, max_length=128)
    avatar_id: str | None = None
    theme_id: str | None = None
    background_id: str | None = None
    frame_id: str | None = None
    showcase_achievement_ids: list[str] | None = None
    interests: Any | None = None
    interest_area_ids: Any | None = None
    primary_interest_area_id: Any | None = None

    @model_validator(mode="after")
    def require_changes(self):
        readonly = {"interests", "interest_area_ids", "primary_interest_area_id"}
        if not self.model_fields_set:
            raise ValueError("Provide at least one editable field")
        for field in self.model_fields_set - readonly - {"background_id", "frame_id"}:
            if getattr(self, field) is None:
                raise ValueError("Provide a non-null editable field")
        return self

    def readonly_interests_supplied(self) -> bool:
        return bool(self.model_fields_set & {"interests", "interest_area_ids", "primary_interest_area_id"})


class InterestItem(BaseModel):
    interest_area_id: str
    slug: str
    name_key: str | None
    group: str | None = None
    is_primary: bool
    custom_text: str | None = None


class ShowcaseItem(BaseModel):
    achievement_id: str
    title_key: str
    icon: str
    earned_at: str
    position: int


class EarnedAchievement(BaseModel):
    id: str
    title_key: str
    icon: str
    earned_at: str


class ProfileResponse(BaseModel):
    username: str
    display_name: str
    avatar_id: AvatarId
    theme_id: str
    background_id: str | None
    frame_id: str | None
    privacy_mode: Literal["private", "link"]
    share_url: str | None
    plan: Literal["free", "plus", "pro"]
    plan_badge: Literal["plus", "pro"] | None
    interests: list[InterestItem]
    primary_interest_area_id: str | None
    showcase: list[ShowcaseItem]
    achievements_available_count: int
    username_next_change_at: str | None


class PublicInterest(BaseModel):
    slug: str
    name_key: str | None
    is_primary: bool
    custom_text: str | None = None


class PublicShowcaseItem(BaseModel):
    achievement_id: str
    title_key: str
    icon: str
    earned_at: str


class PublicProfileResponse(BaseModel):
    avatar_id: AvatarId
    display_name: str
    username: str
    interests: list[PublicInterest]
    theme_id: str
    background_id: str | None
    frame_id: str | None
    showcase: list[PublicShowcaseItem]
    plan_badge: Literal["plus", "pro"] | None


class ThemeCatalogItem(BaseModel):
    id: str
    name_key: str
    background_token: str
    accent_token: str
    frame_token: str
    required_plan: Literal["plus", "pro"] | None


class AvatarCatalogItem(BaseModel):
    id: AvatarId
    asset_path: str
    alt_text_key: str


class UsernameChange(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    username: str


class UsernameChangeResponse(BaseModel):
    username: str
    username_next_change_at: str | None


class ShareLinkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    confirm_visible_fields: bool = False
    privacy_mode: Literal["link"] | None = None


class ShareLinkResponse(BaseModel):
    share_url: str
    created_at: str
    visible_fields: list[str]
    consent_id: str
    consent_version: str


class AchievementsResponse(BaseModel):
    achievements: list[EarnedAchievement]


class ThemesResponse(BaseModel):
    themes: list[ThemeCatalogItem]


class AvatarsResponse(BaseModel):
    avatars: list[AvatarCatalogItem]
