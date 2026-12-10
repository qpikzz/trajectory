from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..db import set_database_owner
from ..errors import ApiError
from ..onboarding_catalog import STUDY_TIMES
from ..onboarding_models import OnboardingAnswers, OnboardingProgress
from ..schedule_models import Deadline, Semester, Subject
from ..weekly_planner import RULES, Day, Span, Work, build_week, validate_week
from . import schedule


def plan_error(status: int, code: str, *, rule: str | None = None) -> ApiError:
    return ApiError(status, code, "plan." + code.lower(), {"rule_id": rule} if rule else None)


def week_end(start: date, end: date) -> date:
    schedule.validate_dates(start, end, 7)
    if start.weekday() != 0 or end - start != timedelta(days=6):
        raise plan_error(422, "PLAN_WEEK_REQUIRED")
    return end


def instant(day: date, clock: time, zone: ZoneInfo) -> datetime:
    try:
        return schedule.local_instant(datetime.combine(day, clock), zone)
    except ApiError:
        raise plan_error(409, "PLAN_CONSTRAINT_VIOLATION", rule="PLAN-H01") from None


def day_period(day: date, first: time, last: time, zone: ZoneInfo) -> Span:
    return Span(instant(day, first, zone), instant(day, last, zone))


def utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def build_snapshot(session: AsyncSession, settings: Settings, owner: str, start: date) -> dict:
    await set_database_owner(session, owner)
    end = start + timedelta(days=6)
    zone = ZoneInfo(settings.schedule_timezone)
    study_time = await session.scalar(
        select(OnboardingAnswers.study_time)
        .join(OnboardingProgress, (OnboardingProgress.user_id == OnboardingAnswers.user_id)
              & (OnboardingProgress.attempt == OnboardingAnswers.attempt))
        .where(OnboardingAnswers.user_id == owner)
        .with_for_update(read=True, of=(OnboardingAnswers, OnboardingProgress))
    )
    available = next((item["target_minutes"] for item in STUDY_TIMES if item["id"] == study_time), None)
    if available is None:
        raise plan_error(422, "PLAN_STUDY_TIME_REQUIRED")

    subjects = await schedule.list_owned(session, Subject, owner)
    if not subjects:
        raise plan_error(422, "PLAN_SUBJECT_REQUIRED")
    semesters = await schedule.list_owned(session, Semester, owner, Semester.start_date <= end, Semester.end_date >= start)
    week_dates = [start + timedelta(days=index) for index in range(7)]
    dates = [day for day in week_dates if any(semester.start_date <= day <= semester.end_date for semester in semesters)]
    if not dates:
        raise plan_error(422, "PLAN_SEMESTER_REQUIRED")

    capacity = min(available, settings.plan_daily_max_minutes)
    light_max = min(capacity, settings.plan_light_day_max_minutes)
    days = [
        Day(day, day_period(day, time(7), time(23), zone), (day_period(day, time(13), time(14), zone),),
            light_max if day == dates[-1] else capacity)
        for day in dates
    ]
    try:
        busy = [Span(slot["start"], slot["end"]) for slot in await schedule.get_busy_intervals(session, owner, start, end, zone)]
    except ApiError:
        raise plan_error(409, "PLAN_CONSTRAINT_VIOLATION", rule="PLAN-H01") from None

    begin = instant(start, time.min, zone)
    stop = instant(end + timedelta(days=1), time.min, zone)
    deadlines = await schedule.list_owned(session, Deadline, owner, Deadline.due_at >= begin, Deadline.due_at < stop)
    subjects_by_id = {subject.id: subject for subject in subjects}
    work = []
    for deadline in deadlines:
        subject = subjects_by_id[deadline.subject_id]
        due = utc(deadline.due_at)
        urgency = 1 - max(0, min((due - begin).total_seconds() / (7 * 86400), 1))
        priority = round((subject.priority_weight / 5 + deadline.weight / 5 + urgency) / 3, 6)
        work.append(Work(deadline.id, subject.id, deadline.title, min(capacity, settings.plan_focus_block_minutes), priority, due))
    with_deadline = {item.subject_id for item in work}
    for subject in subjects:
        if subject.id not in with_deadline:
            identity = str(uuid5(NAMESPACE_URL, f"trajectory/weekly-plan/{start.isoformat()}/{subject.id}"))
            work.append(Work(identity, subject.id, subject.name, min(capacity, settings.plan_focus_block_minutes),
                             round(subject.priority_weight / 15, 6)))

    blocks, backlog = build_week(days, busy, work, settings.plan_break_minutes)
    failures = validate_week(days, busy, blocks, work, settings.plan_break_minutes, light_max)
    if failures:
        raise plan_error(409, "PLAN_CONSTRAINT_VIOLATION", rule=failures[0])

    def item_fields(item: Work) -> dict:
        return {
            "id": item.id, "subject_id": item.subject_id, "subject_name": subjects_by_id[item.subject_id].name,
            "title": item.title, "estimated_minutes": item.minutes, "priority_score": item.priority,
            "due_at": item.due.astimezone(zone).isoformat() if item.due else None,
        }

    return {
        "timezone": zone.key,
        "daily_max_minutes": capacity,
        "light_day": dates[-1].isoformat(),
        "light_day_max_minutes": light_max,
        "break_minutes": settings.plan_break_minutes,
        "tasks": [
            {
                **item_fields(block.work), "date": block.day.isoformat(), "kind": "study", "status": "todo",
                "starts_at": block.period.start.astimezone(zone).isoformat(),
                "ends_at": block.period.end.astimezone(zone).isoformat(), "is_pinned": False, "source": "system",
                "topic_id": None, "actual_minutes": None, "evidence_attempt_id": None, "version": 1,
            }
            for block in blocks
        ],
        "rest_windows": [
            {"date": day.date.isoformat(), "start": rest.start.astimezone(zone).isoformat(), "end": rest.end.astimezone(zone).isoformat()}
            for day in days for rest in day.rests
        ],
        "unscheduled_tasks": [{**item_fields(item), "reason": "PLAN_OVER_CAPACITY"} for item in backlog],
        "rule_results": [{"rule_id": rule, "passed": True} for rule in RULES],
        "warnings": ["PLAN_OVER_CAPACITY"] if backlog else [],
    }
