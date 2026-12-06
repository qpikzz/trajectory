from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class DocumentUpload(StrictModel):
    document_type: Literal["plan", "rpd", "textbook", "other"] = "other"
    parent_id: UUID | None = None
    indexed: Literal["false"] = "false"


class NodeCreate(StrictModel):
    kind: Literal["folder"]
    name: str = Field(min_length=1, max_length=255)
    parent_id: UUID | None = None


class NodeUpdate(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    parent_id: UUID | None = None
    version: int = Field(ge=1)

    @model_validator(mode="after")
    def require_change(self) -> "NodeUpdate":
        if "name" not in self.model_fields_set and "parent_id" not in self.model_fields_set:
            raise ValueError("at least one of name or parent_id is required")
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
