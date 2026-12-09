from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.exc import StaleDataError

from ..errors import ApiError, not_found, validation_error
from ..schedule_models import Deadline, SchedulePattern, Semester, Subject
from .onboarding import normalize_text

TABLE_FIELDS = {
    Subject: ("name", "priority_weight"),
    Semester: ("start_date", "end_date", "first_week_parity"),
    SchedulePattern: ("subject_id", "semester_id", "weekday", "start_time", "end_time", "parity", "place"),
    Deadline: ("subject_id", "title", "due_at", "weight"),
}
FIRST_DATE = date(1970, 1, 1)
LAST_DATE = date(9998, 12, 31)


def clean_label(value: str, *, optional: bool = False) -> str:
    cleaned = normalize_text(value)
    if len(cleaned) > 120 or (not optional and not cleaned):
        raise validation_error()
    return cleaned


async def set_owner_context(session: AsyncSession, user_id: str) -> None:
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(text("SELECT set_config('trajectory.schedule_user_id', :owner, true)"), {"owner": user_id})


def etag(record) -> str:
    return f'"{record.version}"'


def serialize(record, zone: ZoneInfo | None = None) -> dict:
    fields = {field: getattr(record, field) for field in TABLE_FIELDS[type(record)]}
    for field in ("start_time", "end_time"):
        if field in fields:
            fields[field] = fields[field].isoformat(timespec="minutes")
    if isinstance(record, Subject):
        fields.update(status="active", source_ids=[])
    if isinstance(record, Deadline):
        due_at = record.due_at
        due_at = due_at.replace(tzinfo=UTC) if due_at.tzinfo is None else due_at.astimezone(UTC)
        fields["due_at"] = due_at.isoformat()
        if zone is not None:
            fields["local_due_at"] = due_at.astimezone(zone).strftime("%Y-%m-%dT%H:%M")
    return {"id": record.id, "version": record.version, **fields}


async def owned(session, model, user_id: str, record_id: UUID | str):
    row = await session.scalar(select(model).where(model.user_id == user_id, model.id == str(record_id)))
    if row is None:
        raise not_found()
    return row


async def list_owned(session, model, user_id: str, *conditions):
    query = select(model).where(model.user_id == user_id, *conditions).order_by(model.id)
    return (await session.scalars(query)).all()


async def check_limit(session, model, user_id: str, maximum: int, code: str) -> None:
    count = await session.scalar(select(func.count()).select_from(model).where(model.user_id == user_id))
    if count >= maximum:
        raise ApiError(409, code, "schedule.limit")


async def save(session, row, fields: dict, if_match: str | None = None) -> None:
    if row.id is not None and if_match != etag(row):
        raise ApiError(409, "SCHEDULE_VERSION_CONFLICT", "schedule.version_conflict")
    for name, value in fields.items():
        setattr(row, name, value)
    session.add(row)
    try:
        await session.flush()
    except StaleDataError:
        raise ApiError(409, "SCHEDULE_VERSION_CONFLICT", "schedule.version_conflict") from None
    except IntegrityError:
        raise ApiError(409, "SCHEDULE_REFERENCE_CHANGED", "schedule.reference_changed") from None


async def remove(session, row, in_use_code: str | None = None) -> None:
    if in_use_code:
        references = ((SchedulePattern, SchedulePattern.semester_id),) if isinstance(row, Semester) else (
            (SchedulePattern, SchedulePattern.subject_id), (Deadline, Deadline.subject_id),
        )
        for model, column in references:
            if await session.scalar(select(model.id).where(model.user_id == row.user_id, column == row.id).limit(1)):
                raise ApiError(409, in_use_code, "schedule.in_use")
    await session.delete(row)
    try:
        await session.flush()
    except StaleDataError:
        raise ApiError(409, "SCHEDULE_VERSION_CONFLICT", "schedule.version_conflict") from None
    except IntegrityError:
        raise ApiError(409, in_use_code or "SCHEDULE_REFERENCE_CHANGED", "schedule.in_use") from None


def validate_dates(start: date, end: date, maximum_days: int) -> None:
    if not FIRST_DATE <= start <= end <= LAST_DATE or (end - start).days >= maximum_days:
        raise ApiError(422, "SCHEDULE_INVALID_INTERVAL", "schedule.invalid_interval")


def week_parity(day: date, semester: Semester) -> str:
    monday = semester.start_date - timedelta(days=semester.start_date.weekday())
    elapsed_weeks = (day - monday).days // 7
    if elapsed_weeks % 2 == 0:
        return semester.first_week_parity
    return "even" if semester.first_week_parity == "odd" else "odd"


def local_instant(value: datetime, zone: ZoneInfo) -> datetime:
    if not FIRST_DATE <= value.date() <= LAST_DATE:
        raise validation_error()
    if value.tzinfo is not None:
        return value.astimezone(UTC)
    candidates = {
        value.replace(tzinfo=zone, fold=fold).astimezone(UTC)
        for fold in (0, 1)
    }
    valid = [item for item in candidates if item.astimezone(zone).replace(tzinfo=None) == value]
    if len(valid) != 1:
        raise ApiError(422, "SCHEDULE_TIME_AMBIGUOUS", "schedule.time_ambiguous")
    return valid[0]


def occurrences(patterns, semesters: dict[str, Semester], start: date, end: date) -> list[dict]:
    result = []
    for pattern in patterns:
        semester = semesters[pattern.semester_id]
        first = max(start, semester.start_date)
        last = min(end, semester.end_date)
        day = first + timedelta(days=(pattern.weekday - first.isoweekday()) % 7)
        while day <= last:
            parity = week_parity(day, semester)
            if pattern.parity in ("every", parity):
                result.append({**serialize(pattern), "date": day, "week_parity": parity, "conflict": False})
            day += timedelta(days=7)
    result.sort(key=lambda slot: (slot["date"], slot["start_time"], slot["id"]))
    previous = None
    for slot in result:
        if previous is not None and previous["date"] == slot["date"] and previous["end_time"] > slot["start_time"]:
            previous["conflict"] = slot["conflict"] = True
            if previous["end_time"] >= slot["end_time"]:
                continue
        previous = slot
    return result


async def read_occurrences(session, user_id: str, start: date, end: date) -> list[dict]:
    semesters = await list_owned(
        session, Semester, user_id, Semester.start_date <= end, Semester.end_date >= start,
    )
    by_id = {semester.id: semester for semester in semesters}
    if not by_id:
        return []
    patterns = await list_owned(session, SchedulePattern, user_id, SchedulePattern.semester_id.in_(by_id))
    return occurrences(patterns, by_id, start, end)


async def get_busy_intervals(session, user_id: str, start: date, end: date, zone: ZoneInfo) -> list[dict]:
    """Read-only schedule input for the weekly planner."""
    validate_dates(start, end, 31)
    await set_owner_context(session, user_id)
    slots = await read_occurrences(session, user_id, start, end)
    return [
        {
            "start": local_instant(datetime.combine(slot["date"], time.fromisoformat(slot["start_time"])), zone),
            "end": local_instant(datetime.combine(slot["date"], time.fromisoformat(slot["end_time"])), zone),
            "source_type": "pattern",
        }
        for slot in slots
    ]
