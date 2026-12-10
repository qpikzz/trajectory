from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from .schemas import StrictModel


class AnswerSaveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    step: int = Field(ge=1, le=8)
    data: dict[str, Any]


class GoalSuggestionsRequest(StrictModel):
    force_refresh: bool = False
    locale: Literal["ru", "en", "zh"] = "ru"


class ClarificationRequest(StrictModel):
    field: Literal["goal", "custom_interest", "extra_info", "study_comment"]
    text: str = Field(max_length=1000)
    locale: Literal["ru", "en", "zh"] = "ru"


class ClarificationAnswerRequest(StrictModel):
    clarification_id: UUID
    answer: str | None = Field(max_length=300)


class GoalSuggestionsResult(StrictModel):
    suggestions: list[str] = Field(min_length=3, max_length=3)


class ClarificationResult(StrictModel):
    question: str = Field(min_length=1, max_length=300)


class ClassificationResult(StrictModel):
    type_id: Literal["driven", "diligent", "scattered", "pragmatic", "struggling"]
    confidence: float = Field(ge=0, le=1, strict=True)
    rationale: str = Field(max_length=400)
