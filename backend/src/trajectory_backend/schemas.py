from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

FileIconId = Literal[
    "fileText",
    "notes",
    "book",
    "flask",
    "calculator",
    "globe",
    "code",
    "palette",
    "music",
    "atom",
    "star",
    "crown",
    "rocket",
    "gem",
    "flame",
]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class DocumentUpload(StrictModel):
    document_type: Literal["plan", "rpd", "textbook", "schedule_image", "other"] = "other"
    parent_id: UUID | None = None
    indexed: Literal["false"] = "false"


class NodeCreate(StrictModel):
    kind: Literal["folder"]
    name: str = Field(min_length=1, max_length=255)
    parent_id: UUID | None = None


class NodeUpdate(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    parent_id: UUID | None = None
    icon: FileIconId | None = None
    tags: list[str] | None = Field(default=None, max_length=20)
    subject_ids: list[UUID] | None = Field(default=None, max_length=20)
    version: int = Field(ge=1)

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, tags: list[str] | None) -> list[str] | None:
        if tags is None:
            return None
        cleaned: list[str] = []
        for tag in tags:
            value = tag.strip()
            if not value or len(value) > 32:
                raise ValueError("tag must contain 1 to 32 characters")
            if value not in cleaned:
                cleaned.append(value)
        return cleaned

    @model_validator(mode="after")
    def require_change(self) -> "NodeUpdate":
        allowed = {"name", "parent_id", "icon", "tags", "subject_ids"}
        if not allowed.intersection(self.model_fields_set):
            raise ValueError("at least one of name, parent_id, icon, tags or subject_ids is required")
        return self


class NoteCreate(StrictModel):
    title: str = Field(min_length=1, max_length=255)
    markdown: str = ""
    parent_id: UUID | None = None


class NoteUpdate(StrictModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    markdown: str | None = None
    parent_id: UUID | None = None

    @model_validator(mode="after")
    def require_change(self) -> "NoteUpdate":
        if not self.model_fields_set.intersection({"title", "markdown", "parent_id"}):
            raise ValueError("at least one field is required")
        return self


class ReferenceIn(StrictModel):
    syntax: str = Field(min_length=1, max_length=300)
    query: str = Field(min_length=1, max_length=255)


class ResolveRequest(StrictModel):
    references: list[ReferenceIn]
