from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..errors import ApiError, validation_error
from ..schedule_models import Deadline, SchedulePattern, Semester, Subject
from ..schedule_schemas import (
    DeadlineChanges, DeadlineFields, PatternChanges, PatternFields, SemesterFields,
    SubjectChanges, SubjectFields,
)
from ..services import schedule as service
from ..services.auth_rate import rate_limit
from ..services.documents import lock_owner

router = APIRouter(prefix="/api/v1", tags=["schedule"])
Session = Annotated[AsyncSession, Depends(get_session)]
Config = Annotated[Settings, Depends(get_settings)]
Match = Annotated[str | None, Header(alias="If-Match")]


async def read_owner(request: Request, session: Session, settings: Config, user_id: str = Depends(get_current_user_id)) -> str:
    await rate_limit(request, "schedule.read", user_id, settings.rate_schedule_read, 60)
    await service.set_owner_context(session, user_id)
    return user_id


async def write_owner(
    request: Request, session: Session, settings: Config, user_id: str = Depends(get_current_user_id),
    _: None = Depends(require_csrf),
) -> str:
    await rate_limit(request, "schedule.write", user_id, settings.rate_schedule_write, 60)
    await lock_owner(session, user_id)
    await service.set_owner_context(session, user_id)
    return user_id


Reader = Annotated[str, Depends(read_owner)]
Writer = Annotated[str, Depends(write_owner)]


def response_record(response: Response, row, zone: ZoneInfo | None = None) -> dict:
    response.headers["ETag"] = service.etag(row)
    return service.serialize(row, zone)


def merged(schema, changes, row):
    current = service.serialize(row)
    current = {key: current[key] for key in schema.model_fields}
    try:
        return schema.model_validate(current | changes.model_dump(mode="json", exclude_unset=True))
    except ValidationError:
        raise validation_error() from None


@router.get("/curriculum/subjects")
async def subjects(
    user_id: Reader, session: Session, cursor: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 50,
) -> dict:
    query = select(Subject).where(Subject.user_id == user_id).order_by(Subject.id).limit(limit + 1)
    if cursor:
        query = query.where(Subject.id > str(cursor))
    items = (await session.scalars(query)).all()
    return {"subjects": [service.serialize(row) for row in items[:limit]],
            "next_cursor": items[limit - 1].id if len(items) > limit else None}


@router.post("/curriculum/subjects", status_code=201)
async def create_subject(payload: SubjectFields, response: Response, user_id: Writer, session: Session, settings: Config) -> dict:
    await service.check_limit(session, Subject, user_id, settings.curriculum_subject_limit, "CURRICULUM_SUBJECT_LIMIT")
    row = Subject(user_id=user_id)
    fields = payload.model_dump()
    fields["name"] = service.clean_label(payload.name)
    await service.save(session, row, fields)
    return response_record(response, row)


@router.patch("/curriculum/subjects/{record_id}")
async def change_subject(
    record_id: UUID, payload: SubjectChanges, response: Response, user_id: Writer, session: Session, if_match: Match = None,
) -> dict:
    row = await service.owned(session, Subject, user_id, record_id)
    data = merged(SubjectFields, payload, row)
    await service.save(session, row, {"name": service.clean_label(data.name), "priority_weight": data.priority_weight}, if_match)
    return response_record(response, row)


@router.delete("/curriculum/subjects/{record_id}", status_code=204)
async def delete_subject(record_id: UUID, user_id: Writer, session: Session) -> None:
    await service.remove(session, await service.owned(session, Subject, user_id, record_id), "SUBJECT_IN_USE")


@router.get("/schedule")
async def schedule(
    start: Annotated[date, Query(alias="from")], end: Annotated[date, Query(alias="to")],
    user_id: Reader, session: Session, settings: Config, view: Literal["week", "month"] = "week",
) -> dict:
    service.validate_dates(start, end, min(7, settings.schedule_max_range_days) if view == "week" else settings.schedule_max_range_days)
    zone = ZoneInfo(settings.schedule_timezone)
    slots = await service.read_occurrences(session, user_id, start, end)
    semesters = await service.list_owned(session, Semester, user_id)
    due = await service.list_owned(
        session, Deadline, user_id,
        Deadline.due_at >= service.local_instant(datetime.combine(start, time.min), zone),
        Deadline.due_at < datetime.combine(end + timedelta(days=1), time.min, tzinfo=zone).astimezone(UTC),
    )
    return {
        "timezone": zone.key,
        "today": datetime.now(zone).date(),
        "semesters": [service.serialize(row) for row in semesters],
        "patterns": slots,
        "events": [],
        "deadlines": [service.serialize(row, zone) for row in sorted(due, key=lambda row: row.due_at)],
        "conflicts": [{"id": slot["id"], "date": slot["date"]} for slot in slots if slot["conflict"]],
    }


@router.post("/schedule/semesters", status_code=201)
async def create_semester(payload: SemesterFields, response: Response, user_id: Writer, session: Session, settings: Config) -> dict:
    service.validate_dates(payload.start_date, payload.end_date, 730)
    await service.check_limit(session, Semester, user_id, settings.schedule_semester_limit, "SCHEDULE_SEMESTER_LIMIT")
    row = Semester(user_id=user_id)
    await service.save(session, row, payload.model_dump())
    return response_record(response, row)


@router.put("/schedule/semesters/{record_id}")
async def change_semester(
    record_id: UUID, payload: SemesterFields, response: Response, user_id: Writer, session: Session, if_match: Match = None,
) -> dict:
    row = await service.owned(session, Semester, user_id, record_id)
    service.validate_dates(payload.start_date, payload.end_date, 730)
    await service.save(session, row, payload.model_dump(), if_match)
    return response_record(response, row)


@router.delete("/schedule/semesters/{record_id}", status_code=204)
async def delete_semester(record_id: UUID, user_id: Writer, session: Session) -> None:
    await service.remove(session, await service.owned(session, Semester, user_id, record_id), "SEMESTER_IN_USE")


async def save_pattern(session, user_id: str, row: SchedulePattern, data: PatternFields, if_match: str | None = None) -> None:
    await service.owned(session, Subject, user_id, data.subject_id)
    await service.owned(session, Semester, user_id, data.semester_id)
    values = data.values()
    if values["start_time"] >= values["end_time"]:
        raise ApiError(422, "SCHEDULE_INVALID_INTERVAL", "schedule.invalid_interval")
    values["place"] = service.clean_label(data.place, optional=True)
    await service.save(session, row, values, if_match)


@router.get("/schedule/patterns")
async def patterns(user_id: Reader, session: Session) -> dict:
    rows = await service.list_owned(session, SchedulePattern, user_id)
    return {"patterns": [service.serialize(row) for row in rows]}


@router.post("/schedule/patterns", status_code=201)
async def create_pattern(payload: PatternFields, response: Response, user_id: Writer, session: Session, settings: Config) -> dict:
    await service.check_limit(session, SchedulePattern, user_id, settings.schedule_pattern_limit, "SCHEDULE_PATTERN_LIMIT")
    row = SchedulePattern(user_id=user_id)
    await save_pattern(session, user_id, row, payload)
    return response_record(response, row)


@router.patch("/schedule/patterns/{record_id}")
async def change_pattern(
    record_id: UUID, payload: PatternChanges, response: Response, user_id: Writer, session: Session, if_match: Match = None,
) -> dict:
    row = await service.owned(session, SchedulePattern, user_id, record_id)
    await save_pattern(session, user_id, row, merged(PatternFields, payload, row), if_match)
    return response_record(response, row)


@router.delete("/schedule/patterns/{record_id}", status_code=204)
async def delete_pattern(record_id: UUID, user_id: Writer, session: Session) -> None:
    await service.remove(session, await service.owned(session, SchedulePattern, user_id, record_id))


async def save_deadline(session, user_id: str, row: Deadline, data: DeadlineFields, zone: ZoneInfo, if_match: str | None = None) -> None:
    await service.owned(session, Subject, user_id, data.subject_id)
    values = data.model_dump()
    values["subject_id"] = str(data.subject_id)
    values["title"] = service.clean_label(data.title)
    values["due_at"] = service.local_instant(data.due_at, zone)
    await service.save(session, row, values, if_match)


@router.post("/schedule/deadlines", status_code=201)
async def create_deadline(payload: DeadlineFields, response: Response, user_id: Writer, session: Session, settings: Config) -> dict:
    await service.check_limit(session, Deadline, user_id, settings.schedule_deadline_limit, "SCHEDULE_DEADLINE_LIMIT")
    row = Deadline(user_id=user_id)
    zone = ZoneInfo(settings.schedule_timezone)
    await save_deadline(session, user_id, row, payload, zone)
    return response_record(response, row, zone)


@router.patch("/schedule/deadlines/{record_id}")
async def change_deadline(
    record_id: UUID, payload: DeadlineChanges, response: Response, user_id: Writer, session: Session,
    settings: Config, if_match: Match = None,
) -> dict:
    row = await service.owned(session, Deadline, user_id, record_id)
    zone = ZoneInfo(settings.schedule_timezone)
    await save_deadline(session, user_id, row, merged(DeadlineFields, payload, row), zone, if_match)
    return response_record(response, row, zone)


@router.delete("/schedule/deadlines/{record_id}", status_code=204)
async def delete_deadline(record_id: UUID, user_id: Writer, session: Session) -> None:
    await service.remove(session, await service.owned(session, Deadline, user_id, record_id))
