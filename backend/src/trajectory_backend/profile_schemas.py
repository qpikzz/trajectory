from __future__ import annotations

from typing import Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, model_validator

AvatarId = Literal["avatar_1", "avatar_2", "avatar_3", "avatar_4"]
AVATAR_IDS = get_args(AvatarId)
DEFAULT_AVATAR = "avatar_1"


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    display_name: str | None = Field(default=None, max_length=128)
    avatar_id: str | None = Field(default=None, max_length=32)

    @model_validator(mode="after")
    def require_changes(self):
        if not self.model_fields_set or any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Provide at least one editable, non-null field")
        return self


class ProfileResponse(BaseModel):
    username: str
    display_name: str
    avatar_id: AvatarId
    privacy_mode: Literal["private"]
    plan: Literal["free", "plus", "pro"]
    plan_badge: Literal["plus", "pro"] | None
