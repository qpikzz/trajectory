from datetime import date, datetime, time
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, field_validator

from .schemas import StrictModel

Name = Annotated[str, Field(min_length=1, max_length=120)]
Weight = Annotated[int, Field(strict=True, ge=1, le=5)]
ClockTime = Annotated[str, Field(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]


class SubjectFields(StrictModel):
    name: Name
    priority_weight: Weight


class SubjectChanges(StrictModel):
    name: Name | None = None
    priority_weight: Weight | None = None


class SemesterFields(StrictModel):
    start_date: date
    end_date: date
    first_week_parity: Literal["odd", "even"]


class PatternChanges(StrictModel):
    subject_id: UUID | None = None
    semester_id: UUID | None = None
    weekday: Annotated[int, Field(strict=True, ge=1, le=7)] | None = None
    start_time: ClockTime | None = None
    end_time: ClockTime | None = None
    parity: Literal["every", "odd", "even"] | None = None
    place: Annotated[str, Field(max_length=120)] | None = None


class PatternFields(PatternChanges):
    subject_id: UUID
    semester_id: UUID
    weekday: Annotated[int, Field(strict=True, ge=1, le=7)]
    start_time: ClockTime
    end_time: ClockTime
    parity: Literal["every", "odd", "even"]
    place: Annotated[str, Field(max_length=120)] = ""

    def values(self):
        values = self.model_dump(mode="json")
        for field in ("start_time", "end_time"):
            values[field] = time.fromisoformat(values[field])
        return values


class DeadlineChanges(StrictModel):
    subject_id: UUID | None = None
    title: Name | None = None
    due_at: datetime | None = None
    weight: Weight | None = None

    @field_validator("due_at", mode="before")
    @classmethod
    def require_date_time(cls, value):
        if not isinstance(value, str) or "T" not in value:
            raise ValueError("use an ISO date and time")
        return value


class DeadlineFields(DeadlineChanges):
    subject_id: UUID
    title: Name
    due_at: datetime
    weight: Weight
