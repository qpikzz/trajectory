from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints, field_validator


def validate_message_text(value: str) -> str:
    if chr(0) in value:
        raise ValueError("Message text cannot contain a NUL character")
    value.encode("utf-8")
    return value


MessageText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1), AfterValidator(validate_message_text)
]


class MessageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: MessageText


class MessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    role: Literal["user", "assistant"]
    content: str
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def ensure_utc(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


class MessageHistory(BaseModel):
    messages: list[MessageResponse]
    has_more: bool


class MessageExchange(BaseModel):
    user_message: MessageResponse
    assistant_message: MessageResponse
    agent_action: dict | None = None


class MentorReply(BaseModel):
    content: MessageText
