from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class LLMMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(min_length=1)


class LLMText(BaseModel):
    content: str
    model: str
    provider: str
    tokens_in: int = Field(default=0, ge=0)
    tokens_out: int = Field(default=0, ge=0)


class LLMEmbedding(BaseModel):
    vector: list[float]
    model: str
    provider: str
    tokens_in: int = Field(default=0, ge=0)
