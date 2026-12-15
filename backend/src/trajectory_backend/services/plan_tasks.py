from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..errors import ApiError, not_found
from ..models import utcnow
from ..plan_models import PlanTask, PlanTaskVersion, PlanWeekBudget, StudyPlan
from ..schedule_models import Subject
from ..weekly_plan_model import WeeklyPlan
from . import schedule

TASK_FIELDS = (
    "id", "plan_id", "subject_id", "topic_id", "kind", "starts_at", "ends_at",
    "estimated_minutes", "actual_minutes", "priority_score", "is_pinned", "status",
    "source", "version", "evidence_attempt_id",
)


def task_etag(task: PlanTask) -> str:
    return f'"{task.id}:{task.version}"'


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _parse(value: str | datetime) -> datetime:
    if isinstance(value, datetime):
        return _as_utc(value)
    return _as_utc(datetime.fromisoformat(value))


def task_payload(task: PlanTask, subject_name: str | None = None) -> dict:
    return {
        "id": task.id,
        "plan_id": task.plan_id,
        "subject_id": task.subject_id,
        "subject_name": subject_name,
        "topic_id": task.topic_id,
        "kind": task.kind,
        "starts_at": _as_utc(task.starts_at).isoformat(),
        "ends_at": _as_utc(task.ends_at).isoformat(),
        "date": _as_utc(task.starts_at).date().isoformat(),
        "estimated_minutes": task.estimated_minutes,
        "actual_minutes": task.actual_minutes,
        "priority_score": task.priority_score,
        "is_pinned": task.is_pinned,
        "status": task.status,
        "source": task.source,
        "version": task.version,
        "evidence_attempt_id": task.evidence_attempt_id,
        "etag": task_etag(task),
    }


async def _plan(session: AsyncSession, owner: str, week_start: date) -> StudyPlan | None:
    return await session.scalar(
        select(StudyPlan).where(
            StudyPlan.user_id == owner, StudyPlan.horizon == "week", StudyPlan.start_date == week_start,
        )
    )


async def ensure_plan(session: AsyncSession, owner: str, week_start: date) -> StudyPlan:
    plan = await _plan(session, owner, week_start)
    if plan is None:
        plan = StudyPlan(
            user_id=owner, horizon="week", start_date=week_start,
            end_date=week_start + timedelta(days=6), version=1, status="active",
        )
        session.add(plan)
        await session.flush()
    return plan


async def replace_week_tasks(
    session: AsyncSession, owner: str, week_start: date, snapshot: dict, *, editor: str = "system",
) -> StudyPlan:
    plan = await ensure_plan(session, owner, week_start)
    await session.execute(delete(PlanTask).where(PlanTask.user_id == owner, PlanTask.plan_id == plan.id))
    await session.execute(delete(PlanWeekBudget).where(
        PlanWeekBudget.user_id == owner, PlanWeekBudget.plan_id == plan.id,
    ))
    budgets: dict[str, int] = {}
    for raw in snapshot.get("tasks", []):
        starts_at = _parse(raw["starts_at"]) if raw.get("starts_at") else _parse(f"{raw['date']}T09:00:00+00:00")
        estimated = int(raw.get("estimated_minutes", 30) or 30)
        ends_at = _parse(raw["ends_at"]) if raw.get("ends_at") else starts_at + timedelta(minutes=estimated)
        task = PlanTask(
            id=raw["id"], plan_id=plan.id, user_id=owner,
            subject_id=raw.get("subject_id"), topic_id=raw.get("topic_id"),
            kind=raw.get("kind", "study"), starts_at=starts_at,
            ends_at=ends_at, estimated_minutes=estimated,
            actual_minutes=raw.get("actual_minutes"), priority_score=raw.get("priority_score", 0.0),
            is_pinned=bool(raw.get("is_pinned", False)), status=raw.get("status", "todo"),
            source=raw.get("source", "system"), version=raw.get("version", 1),
            evidence_attempt_id=raw.get("evidence_attempt_id"),
        )
        session.add(task)
        if task.subject_id:
            budgets[task.subject_id] = budgets.get(task.subject_id, 0) + task.estimated_minutes
    for subject_id, minutes in budgets.items():
        session.add(PlanWeekBudget(
            plan_id=plan.id, user_id=owner, week_start=week_start,
            subject_id=subject_id, budget_minutes=minutes, milestone_topic_ids=[],
        ))
    plan.version += 1
    plan.generated_at = utcnow()
    await session.flush()
    return plan


async def _owned_task(session: AsyncSession, owner: str, task_id: str) -> PlanTask:
    task = await session.scalar(
        select(PlanTask).where(PlanTask.id == task_id, PlanTask.user_id == owner)
    )
    if task is None:
        raise not_found()
    return task


async def _subject_names(session: AsyncSession, owner: str) -> dict[str, str]:
    rows = (await session.execute(
        select(Subject.id, Subject.name).where(Subject.user_id == owner)
    )).all()
    return {subject_id: name for subject_id, name in rows}


async def list_tasks(
    session: AsyncSession, owner: str, start: date, end: date,
) -> list[dict]:
    rows = (await session.scalars(
        select(PlanTask).where(
            PlanTask.user_id == owner,
            PlanTask.starts_at >= datetime.combine(start, time.min, tzinfo=UTC),
            PlanTask.starts_at < datetime.combine(end + timedelta(days=1), time.min, tzinfo=UTC),
        ).order_by(PlanTask.starts_at, PlanTask.id)
    )).all()
    names = await _subject_names(session, owner)
    return [task_payload(task, names.get(task.subject_id or "")) for task in rows]


def _local(value: datetime, zone: ZoneInfo) -> datetime:
    return _as_utc(value).astimezone(zone)


def _night(value: datetime, settings: Settings, zone: ZoneInfo) -> bool:
    local = _local(value, zone).time()
    start, end = settings.plan_night_start, settings.plan_night_end
    if start <= end:
        return start <= local < end
    return local >= start or local < end


async def _validate_move(
    session: AsyncSession, settings: Settings, owner: str, task: PlanTask,
    starts_at: datetime, ends_at: datetime,
) -> None:
    if ends_at <= starts_at:
        raise ApiError(422, "VALIDATION_ERROR", "common.error.validation")
    minutes = int((ends_at - starts_at).total_seconds() // 60)
    if abs(minutes - task.estimated_minutes) > settings.plan_duration_tolerance_minutes:
        raise ApiError(409, "PLAN_CONSTRAINT_VIOLATION", "plan.constraint_violation", {"rule_id": "PLAN-H01"})
    zone = ZoneInfo(settings.schedule_timezone)
    if _night(starts_at, settings, zone) or _night(ends_at - timedelta(minutes=1), settings, zone):
        raise ApiError(409, "PLAN_CONSTRAINT_VIOLATION", "plan.constraint_violation", {"rule_id": "PLAN-H04"})
    busy = await schedule.get_busy_intervals(
        session, owner, _local(starts_at, zone).date(), _local(ends_at, zone).date(), zone,
    )
    for slot in busy:
        if starts_at < slot["end"] and slot["start"] < ends_at:
            raise ApiError(409, "PLAN_CONSTRAINT_VIOLATION", "plan.constraint_violation", {"rule_id": "PLAN-H02"})
    day_start = datetime.combine(_local(starts_at, zone).date(), time.min, tzinfo=zone)
    day_end = day_start + timedelta(days=1)
    same_day = await session.scalar(
        select(func.coalesce(func.sum(PlanTask.estimated_minutes), 0)).where(
            PlanTask.user_id == owner, PlanTask.id != task.id,
            PlanTask.kind != "rest", PlanTask.starts_at >= day_start, PlanTask.starts_at < day_end,
        )
    )
    if (same_day or 0) + task.estimated_minutes > settings.plan_daily_max_minutes:
        raise ApiError(409, "PLAN_CONSTRAINT_VIOLATION", "plan.constraint_violation", {"rule_id": "PLAN-H03"})


async def _sync_snapshot(session: AsyncSession, owner: str, task: PlanTask) -> None:
    row = await session.scalar(
        select(WeeklyPlan).where(
            WeeklyPlan.user_id == owner,
            WeeklyPlan.week_start == _as_utc(task.starts_at).date() - timedelta(days=_as_utc(task.starts_at).weekday()),
        )
    )
    if row is None or row.confirmed is None:
        return
    snapshot = dict(row.confirmed)
    fields = task_payload(task)
    fields.pop("subject_name", None)
    snapshot["tasks"] = [
        {**item, **{key: value for key, value in fields.items() if key in item}}
        if item.get("id") == task.id else item
        for item in snapshot.get("tasks", [])
    ]
    row.confirmed = snapshot
    row.version += 1


async def update_task(
    session: AsyncSession, settings: Settings, owner: str, task_id: str,
    fields: dict, if_match: str | None,
) -> dict:
    task = await _owned_task(session, owner, task_id)
    if if_match != task_etag(task):
        raise ApiError(409, "PLAN_VERSION_CONFLICT", "plan.version_conflict")
    if not fields:
        raise ApiError(422, "VALIDATION_ERROR", "common.error.validation")
    if "status" in fields and fields["status"] not in {"skipped", "moved"}:
        raise ApiError(422, "VALIDATION_ERROR", "common.error.validation")
    if "actual_minutes" in fields:
        value = fields["actual_minutes"]
        if value is not None and (not isinstance(value, int) or not 0 <= value <= settings.plan_actual_minutes_max):
            raise ApiError(422, "VALIDATION_ERROR", "common.error.validation")
    starts_at = _parse(fields["starts_at"]) if "starts_at" in fields else _as_utc(task.starts_at)
    ends_at = _parse(fields["ends_at"]) if "ends_at" in fields else _as_utc(task.ends_at)
    if "starts_at" in fields or "ends_at" in fields:
        await _validate_move(session, settings, owner, task, starts_at, ends_at)

    session.add(PlanTaskVersion(
        task_id=task.id, user_id=owner, version=task.version,
        snapshot=task_payload(task), editor="user", created_at=utcnow(),
    ))
    for key in ("is_pinned", "actual_minutes", "status"):
        if key in fields:
            setattr(task, key, fields[key])
    if "starts_at" in fields:
        task.starts_at = starts_at
    if "ends_at" in fields:
        task.ends_at = ends_at
    task.version += 1
    await session.flush()
    await _sync_snapshot(session, owner, task)
    names = await _subject_names(session, owner)
    return task_payload(task, names.get(task.subject_id or ""))


async def complete_task(
    session: AsyncSession, settings: Settings, owner: str, task_id: str,
    if_match: str | None, actual_minutes: int | None,
) -> dict:
    task = await _owned_task(session, owner, task_id)
    if if_match != task_etag(task):
        raise ApiError(409, "PLAN_VERSION_CONFLICT", "plan.version_conflict")
    if task.status == "confirmed":
        return task_payload(task)
    if actual_minutes is not None and not 0 <= actual_minutes <= settings.plan_actual_minutes_max:
        raise ApiError(422, "VALIDATION_ERROR", "common.error.validation")
    session.add(PlanTaskVersion(
        task_id=task.id, user_id=owner, version=task.version,
        snapshot=task_payload(task), editor="user", created_at=utcnow(),
    ))
    task.status = "done"
    if actual_minutes is not None:
        task.actual_minutes = actual_minutes
    task.version += 1
    await session.flush()
    await _sync_snapshot(session, owner, task)
    result = task_payload(task)
    if task.kind == "study":
        result["mini_check_required"] = True
        result["check_session_id"] = None
    return result


async def confirm_knowledge_check(
    session: AsyncSession, owner: str, task_id: str, version: int, attempt_id: str,
) -> str | None:
    task = await session.scalar(select(PlanTask).where(PlanTask.id == task_id, PlanTask.user_id == owner))
    if task is None or task.status != "done" or task.version != version:
        return None
    session.add(PlanTaskVersion(
        task_id=task.id, user_id=owner, version=task.version,
        snapshot=task_payload(task), editor="knowledge", created_at=utcnow(),
    ))
    task.status = "confirmed"
    task.evidence_attempt_id = attempt_id
    task.version += 1
    await session.flush()
    await _sync_snapshot(session, owner, task)
    return task.id


async def rollback_task(
    session: AsyncSession, settings: Settings, owner: str, task_id: str, if_match: str | None,
) -> dict:
    task = await _owned_task(session, owner, task_id)
    if if_match != task_etag(task):
        raise ApiError(409, "PLAN_VERSION_CONFLICT", "plan.version_conflict")
    previous = await session.scalar(
        select(PlanTaskVersion).where(
            PlanTaskVersion.task_id == task.id, PlanTaskVersion.user_id == owner,
            PlanTaskVersion.version < task.version,
        ).order_by(PlanTaskVersion.version.desc()).limit(1)
    )
    if previous is None:
        raise ApiError(409, "PLAN_ROLLBACK_UNAVAILABLE", "plan.rollback_unavailable")
    snapshot = previous.snapshot
    session.add(PlanTaskVersion(
        task_id=task.id, user_id=owner, version=task.version,
        snapshot=task_payload(task), editor="rollback", created_at=utcnow(),
    ))
    task.starts_at = _parse(snapshot["starts_at"])
    task.ends_at = _parse(snapshot["ends_at"])
    task.status = snapshot.get("status", "todo")
    task.evidence_attempt_id = snapshot.get("evidence_attempt_id")
    task.actual_minutes = snapshot.get("actual_minutes")
    task.is_pinned = snapshot.get("is_pinned", False)
    task.version += 1
    await session.flush()
    await _sync_snapshot(session, owner, task)
    return task_payload(task)


async def month_tasks(
    session: AsyncSession, owner: str, start: date, end: date,
) -> dict:
    tasks = await list_tasks(session, owner, start, end)
    budgets: dict[tuple[str, str], int] = {}
    for task in tasks:
        if task["kind"] == "rest" or not task["subject_id"]:
            continue
        week_start = date.fromisoformat(task["date"]) - timedelta(days=date.fromisoformat(task["date"]).weekday())
        key = (week_start.isoformat(), task["subject_id"])
        budgets[key] = budgets.get(key, 0) + task["estimated_minutes"]
    return {
        "tasks": tasks,
        "week_budgets": [
            {"week_start": week, "subject_id": subject_id, "budget_minutes": minutes}
            for (week, subject_id), minutes in sorted(budgets.items())
        ],
        "milestones": [],
        "rest_windows": [
            {"date": task["date"], "start": task["starts_at"], "end": task["ends_at"]}
            for task in tasks if task["kind"] == "rest"
        ],
    }
