from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class AnswerSaveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    step: int = Field(ge=1, le=8)
    data: dict[str, Any]
