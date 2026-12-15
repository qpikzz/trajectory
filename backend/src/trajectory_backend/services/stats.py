from __future__ import annotations

import json
import time
from datetime import UTC, date, datetime, timedelta
from statistics import mean
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..db import insert_with_conflict_handling
from ..errors import ApiError, not_found, validation_error
from ..knowledge_models import CheckAttempt, CheckSession, TopicMastery
from ..models import Note, NoteLink, StorageNode, utcnow
from ..plan_models import PlanTask
from ..settings_models import UserSettings
from ..stats_models import DailyActivity, DailyActivityEvent, PlanRestReport, StatsCache
from ..weekly_plan_model import WeeklyPlan
from . import knowledge_topics as topics_service

PERIODS = ("week", "month", "all_time")


def as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def local_date(value: datetime, zone: ZoneInfo) -> date:
    return as_utc(value).astimezone(zone).date()


async def resolve_zone(session: AsyncSession, owner: str, settings: Settings) -> ZoneInfo:
    name = await session.scalar(select(UserSettings.timezone).where(UserSettings.user_id == owner))
    for candidate in (name, settings.schedule_timezone):
        if not candidate:
            continue
        try:
            return ZoneInfo(candidate)
        except (ValueError, ZoneInfoNotFoundError):
            continue
    return ZoneInfo("UTC")


def period_start(period: str, today: date) -> date | None:
    if period not in PERIODS:
        raise validation_error("common.error.validation")
    if period == "all_time":
        return None
    if period == "week":
        return today - timedelta(days=today.weekday())
    return today.replace(day=1)


def range_limit(settings: Settings, start: date, end: date) -> None:
    if start > end or (end - start).days + 1 > settings.stats_max_range_days:
        raise ApiError(422, "STATS_RANGE_LIMIT", "stats.range_limit")


def budget_exceeded() -> ApiError:
    return ApiError(503, "STATS_BUDGET_EXCEEDED", "stats.unavailable")


def graph_limit() -> ApiError:
    return ApiError(413, "STATS_GRAPH_LIMIT", "stats.graph_limit")


def version_conflict() -> ApiError:
    return ApiError(409, "STATS_VERSION_CONFLICT", "stats.version_conflict")


def enforce_budget(started: float, payload: dict, settings: Settings) -> None:
    if (time.perf_counter() - started) * 1000 > settings.stats_response_budget_ms:
        raise budget_exceeded()
    try:
        size = len(json.dumps(payload, default=str).encode("utf-8"))
    except (TypeError, ValueError):
        raise budget_exceeded() from None
    if size > settings.stats_response_bytes_max:
        raise budget_exceeded()


async def _confirmed_plan_task_events(
    session: AsyncSession, owner: str, since: datetime,
) -> list[tuple[str, datetime, str | None]]:
    rows = (await session.execute(
        select(PlanTask.id, PlanTask.ends_at, PlanTask.evidence_attempt_id, CheckAttempt.created_at)
        .outerjoin(CheckAttempt, (CheckAttempt.id == PlanTask.evidence_attempt_id)
                   & (CheckAttempt.user_id == PlanTask.user_id))
        .where(
            PlanTask.user_id == owner, PlanTask.status == "confirmed", PlanTask.kind != "rest",
            PlanTask.evidence_attempt_id.is_not(None),
        )
    )).all()
    events = []
    for task_id, ends_at, attempt_id, attempt_at in rows:
        occurred = attempt_at or ends_at
        if as_utc(occurred) >= since:
            events.append((task_id, occurred, attempt_id))
    return events


async def sync_activity(session: AsyncSession, owner: str, zone: ZoneInfo, since: date) -> None:
    since_utc = datetime.combine(since, datetime.min.time(), tzinfo=zone).astimezone(UTC)
    computed: dict[tuple[str, str], date] = {}
    evidence_ids: set[str] = set()
    for task_id, occurred, attempt_id in await _confirmed_plan_task_events(session, owner, since_utc):
        computed[("plan_task", task_id)] = local_date(occurred, zone)
        if attempt_id:
            evidence_ids.add(attempt_id)
    attempts = (await session.execute(
        select(CheckAttempt.id, CheckAttempt.created_at)
        .join(CheckSession, (CheckSession.id == CheckAttempt.session_id)
              & (CheckSession.user_id == CheckAttempt.user_id))
        .where(
            CheckAttempt.user_id == owner, CheckSession.status == "completed",
            CheckAttempt.created_at >= since_utc,
        )
    )).all()
    for attempt_id, created_at in attempts:
        if attempt_id not in evidence_ids:
            computed[("check_attempt", attempt_id)] = local_date(created_at, zone)

    existing = {
        (row.source_type, row.source_id): row
        for row in await session.scalars(
            select(DailyActivityEvent).where(
                DailyActivityEvent.user_id == owner, DailyActivityEvent.date >= since,
            )
        )
    }
    stale = [row.id for key, row in existing.items() if key not in computed]
    if stale:
        await session.execute(delete(DailyActivityEvent).where(
            DailyActivityEvent.user_id == owner, DailyActivityEvent.id.in_(stale),
        ))
    for (source_type, source_id), day in sorted(computed.items()):
        if (source_type, source_id) in existing:
            row = existing[(source_type, source_id)]
            if row.date != day:
                row.date = day
            continue
        statement = insert_with_conflict_handling(session, DailyActivityEvent).values(
            user_id=owner, source_type=source_type, source_id=source_id, date=day,
        )
        await session.execute(statement.on_conflict_do_nothing(
            index_elements=[DailyActivityEvent.user_id, DailyActivityEvent.source_type,
                            DailyActivityEvent.source_id],
        ))
    await session.flush()
    await _recompute_activity(session, owner, since)


async def _recompute_activity(session: AsyncSession, owner: str, since: date) -> None:
    counts = {
        row.date: int(row.count)
        for row in (await session.execute(
            select(DailyActivityEvent.date, func.count(DailyActivityEvent.id))
            .where(DailyActivityEvent.user_id == owner, DailyActivityEvent.date >= since)
            .group_by(DailyActivityEvent.date)
        )).all()
    }
    current = {
        row.date: row for row in await session.scalars(
            select(DailyActivity).where(DailyActivity.user_id == owner, DailyActivity.date >= since)
        )
    }
    for day, row in current.items():
        if day not in counts:
            await session.delete(row)
        elif row.count != counts[day]:
            row.count = counts[day]
            row.version += 1
    for day, count in counts.items():
        if day not in current:
            session.add(DailyActivity(user_id=owner, date=day, count=count, version=1))
    await session.flush()


async def _catalog_mastery(session: AsyncSession, owner: str, subject_id: str | None):
    subjects, topics = await topics_service.catalog(session, owner, subject_id)
    rows = await topics_service.mastery_rows(session, owner, topics)
    return subjects, topics, rows


def _assessed_in(value: datetime | None, zone: ZoneInfo, start: date | None, end: date) -> bool:
    if value is None:
        return False
    if start is None:
        return True
    day = local_date(value, zone)
    return start <= day <= end


async def _tasks(session: AsyncSession, owner: str, start: date | None, end: date, zone: ZoneInfo) -> list[PlanTask]:
    statement = select(PlanTask).where(PlanTask.user_id == owner)
    if start is not None:
        statement = statement.where(
            PlanTask.ends_at >= datetime.combine(start, datetime.min.time(), tzinfo=zone).astimezone(UTC),
        )
    statement = statement.where(
        PlanTask.starts_at < datetime.combine(end + timedelta(days=1), datetime.min.time(), tzinfo=zone).astimezone(UTC),
    )
    return list(await session.scalars(statement.order_by(PlanTask.starts_at, PlanTask.id)))


def _weekly_completion(tasks: list[PlanTask], zone: ZoneInfo, start: date | None, end: date) -> float:
    educational = [
        task for task in tasks
        if task.kind != "rest" and (start is None or start <= local_date(task.starts_at, zone) <= end)
    ]
    if not educational:
        return 0.0
    confirmed = [
        task for task in educational
        if task.status == "confirmed" and task.evidence_attempt_id is not None
    ]
    return round(len(confirmed) / len(educational), 4)


def rest_window_key(week_start: date, index: int) -> str:
    return str(uuid5(NAMESPACE_URL, f"trajectory:stats:rest:{week_start.isoformat()}:{index}"))


async def rest_windows(
    session: AsyncSession, owner: str, zone: ZoneInfo, start: date | None, end: date,
) -> list[tuple[str, date]]:
    statement = select(WeeklyPlan).where(WeeklyPlan.user_id == owner)
    if start is not None:
        statement = statement.where(WeeklyPlan.week_start >= start - timedelta(days=6))
    rows = await session.scalars(statement.order_by(WeeklyPlan.week_start))
    windows: list[tuple[str, date]] = []
    for row in rows:
        if not row.confirmed:
            continue
        for index, window in enumerate(row.confirmed.get("rest_windows") or []):
            try:
                day = date.fromisoformat(window["date"])
            except (KeyError, TypeError, ValueError):
                continue
            if (start is None or start <= day <= end) and day <= end:
                windows.append((rest_window_key(row.week_start, index), day))
    return windows


async def _activity_days(session: AsyncSession, owner: str, since: date) -> dict[date, int]:
    return {
        row.date: int(row.count)
        for row in (await session.scalars(
            select(DailyActivity).where(DailyActivity.user_id == owner, DailyActivity.date >= since)
        ))
    }


def _streak(days: dict[date, int], today: date) -> int:
    cursor = today if days.get(today, 0) > 0 else today - timedelta(days=1)
    streak = 0
    while days.get(cursor, 0) > 0:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def data_version(parts: tuple[int, ...]) -> str:
    return "|".join(str(part) for part in parts)


async def _source_version(session: AsyncSession, owner: str) -> str:
    task_count, task_sum, task_max = (await session.execute(
        select(func.count(PlanTask.id), func.coalesce(func.sum(PlanTask.version), 0),
               func.coalesce(func.max(PlanTask.version), 0))
        .where(PlanTask.user_id == owner)
    )).one()
    mastery_count, mastery_sum = (await session.execute(
        select(func.count(), func.coalesce(func.sum(TopicMastery.version), 0))
        .where(TopicMastery.user_id == owner)
    )).one()
    rest_count, rest_sum = (await session.execute(
        select(func.count(PlanRestReport.plan_task_id), func.coalesce(func.sum(PlanRestReport.version), 0))
        .where(PlanRestReport.user_id == owner)
    )).one()
    activity_count, activity_sum = (await session.execute(
        select(func.count(DailyActivity.date), func.coalesce(func.sum(DailyActivity.version), 0))
        .where(DailyActivity.user_id == owner)
    )).one()
    attempt_count = await session.scalar(
        select(func.count(CheckAttempt.id))
        .join(CheckSession, (CheckSession.id == CheckAttempt.session_id)
              & (CheckSession.user_id == CheckAttempt.user_id))
        .where(CheckAttempt.user_id == owner, CheckSession.status == "completed")
    )
    week_count, week_sum = (await session.execute(
        select(func.count(WeeklyPlan.id), func.coalesce(func.sum(WeeklyPlan.version), 0))
        .where(WeeklyPlan.user_id == owner)
    )).one()
    return data_version((task_count, task_sum, task_max, mastery_count, mastery_sum,
                         rest_count, rest_sum, activity_count, activity_sum, attempt_count or 0,
                         week_count, week_sum))


async def summary(
    session: AsyncSession, settings: Settings, owner: str, period: str, started: float | None = None,
) -> dict:
    zone = await resolve_zone(session, owner, settings)
    today = datetime.now(UTC).astimezone(zone).date()
    start = period_start(period, today)
    since = today - timedelta(days=settings.stats_heatmap_weeks * 7)
    await sync_activity(session, owner, zone, since)

    version = await _source_version(session, owner)
    cached = await session.scalar(select(StatsCache).where(
        StatsCache.user_id == owner, StatsCache.period_key == period,
    ))
    if cached is not None and cached.data_version == version and as_utc(cached.expires_at) > utcnow():
        return cached.payload

    _, topics, mastery = await _catalog_mastery(session, owner, None)
    values = [mastery[topic_id].value for topic_id in topics if topic_id in mastery]
    tasks = await _tasks(session, owner, start, today, zone)
    windows = await rest_windows(session, owner, zone, start, today)
    reports = {
        row.plan_task_id: row.kept
        for row in await session.scalars(
            select(PlanRestReport).where(PlanRestReport.user_id == owner)
        )
    }
    kept = [reports[key] for key, _ in windows if key in reports]
    days = await _activity_days(session, owner, since)
    payload = {
        "period": period,
        "timezone": zone.key,
        "mastery_average": round(mean(values), 4) if values else None,
        "assessed_topics": len(values),
        "total_topics": len(topics),
        "weekly_completion": _weekly_completion(tasks, zone, start, today),
        "reported_rest_adherence": round(sum(kept) / len(windows), 4) if windows else None,
        "learning_streak_days": _streak(days, today),
    }
    statement = insert_with_conflict_handling(session, StatsCache).values(
        user_id=owner, period_key=period, data_version=version, payload=payload,
        expires_at=utcnow() + timedelta(seconds=settings.stats_cache_ttl),
    )
    await session.execute(statement.on_conflict_do_update(
        index_elements=[StatsCache.user_id, StatsCache.period_key],
        set_={"data_version": version, "payload": payload,
              "expires_at": utcnow() + timedelta(seconds=settings.stats_cache_ttl)},
    ))
    await session.flush()
    if started is not None:
        enforce_budget(started, payload, settings)
    return payload


async def mastery(
    session: AsyncSession, settings: Settings, owner: str, period: str | None, subject_id: str | None,
    cursor: str | None, limit: int | None,
) -> dict:
    if limit is not None and limit > settings.stats_page_size:
        raise validation_error("common.error.validation")
    size = limit or settings.stats_page_size
    zone = await resolve_zone(session, owner, settings)
    today = datetime.now(UTC).astimezone(zone).date()
    selected = period or "all_time"
    start = period_start(selected, today)
    _, topics, mastery_rows = await _catalog_mastery(session, owner, subject_id)

    def assessed(topic_id: str) -> bool:
        row = mastery_rows.get(topic_id)
        return bool(row) and _assessed_in(row.last_checked_at, zone, start, today)

    subject_payload = []
    for key in sorted({topic.subject_id for topic in topics.values()}):
        matching = [topic.id for topic in topics.values() if topic.subject_id == key]
        seen = [topic_id for topic_id in matching if assessed(topic_id)]
        values = [mastery_rows[topic_id].value for topic_id in seen]
        subject_payload.append({
            "subject_id": key, "mastery": round(mean(values), 4) if values else None,
            "assessed_topics": len(seen), "total_topics": len(matching),
        })
    visible = sorted(topic_id for topic_id in topics if cursor is None or topic_id > cursor)[:size + 1]
    items = []
    for topic_id in visible[:size]:
        topic = topics[topic_id]
        row = mastery_rows.get(topic_id)
        known = assessed(topic_id)
        items.append({
            "topic_id": topic_id, "subject_id": topic.subject_id, "name": topic.name,
            "mastery": row.value if known else None, "coverage": int(known), "trend": None,
            "last_checked_at": as_utc(row.last_checked_at).isoformat() if known else None,
            "source_available": topic.source_available,
        })
    return {
        "period": selected, "timezone": zone.key, "subjects": subject_payload, "topics": items,
        "next_cursor": visible[size - 1] if len(visible) > size else None,
    }


async def plan_actual(
    session: AsyncSession, settings: Settings, owner: str, start: date, end: date,
) -> dict:
    range_limit(settings, start, end)
    zone = await resolve_zone(session, owner, settings)
    tasks = await _tasks(session, owner, start, end, zone)
    per_day: dict[date, dict] = {
        start + timedelta(days=offset): {
            "date": (start + timedelta(days=offset)).isoformat(), "planned_minutes": 0,
            "reported_actual_minutes": None, "completed_tasks": 0, "confirmed_tasks": 0,
        }
        for offset in range((end - start).days + 1)
    }
    reported: dict[date, int] = {}
    for task in tasks:
        day = local_date(task.starts_at, zone)
        bucket = per_day.get(day)
        if bucket is None:
            continue
        if task.status in {"done", "confirmed"}:
            bucket["completed_tasks"] += 1
        if task.status == "confirmed" and task.evidence_attempt_id is not None:
            bucket["confirmed_tasks"] += 1
        if task.kind == "rest":
            continue
        bucket["planned_minutes"] += int(task.estimated_minutes or 0)
        if task.actual_minutes is not None:
            reported[day] = reported.get(day, 0) + int(task.actual_minutes)
    for day, minutes in reported.items():
        per_day[day]["reported_actual_minutes"] = minutes
    return {"timezone": zone.key, "days": [per_day[day] for day in sorted(per_day)]}


async def activity(session: AsyncSession, settings: Settings, owner: str, weeks: int | None) -> dict:
    if weeks is not None and weeks > settings.stats_heatmap_weeks:
        raise validation_error("common.error.validation")
    span = weeks or settings.stats_heatmap_weeks
    zone = await resolve_zone(session, owner, settings)
    today = datetime.now(UTC).astimezone(zone).date()
    since = today - timedelta(days=span * 7 - 1)
    await sync_activity(session, owner, zone, since)
    days = await _activity_days(session, owner, since)
    return {
        "timezone": zone.key,
        "days": [
            {"date": (since + timedelta(days=offset)).isoformat(),
             "count": days.get(since + timedelta(days=offset), 0)}
            for offset in range((today - since).days + 1)
        ],
    }


async def check_trend(
    session: AsyncSession, settings: Settings, owner: str, period: str, subject_id: str | None,
) -> dict:
    zone = await resolve_zone(session, owner, settings)
    today = datetime.now(UTC).astimezone(zone).date()
    start = period_start(period, today)
    _, topics, mastery_rows = await _catalog_mastery(session, owner, subject_id)
    subject_topics = {topic.id for topic in topics.values()}
    since = datetime.combine(start, datetime.min.time(), tzinfo=zone).astimezone(UTC) if start else None
    statement = select(CheckAttempt, CheckSession.topic_ids).join(
        CheckSession, (CheckSession.id == CheckAttempt.session_id)
        & (CheckSession.user_id == CheckAttempt.user_id),
    ).where(CheckAttempt.user_id == owner, CheckSession.status == "completed")
    if since is not None:
        statement = statement.where(CheckAttempt.created_at >= since)
    rows = (await session.execute(statement.order_by(CheckAttempt.created_at))).all()
    buckets: dict[date, dict] = {}
    for attempt, topic_ids in rows:
        matching = [topic_id for topic_id in topic_ids if topic_id in subject_topics]
        if subject_id is not None and not matching:
            continue
        day = local_date(attempt.created_at, zone)
        bucket = buckets.setdefault(day, {"scores": [], "attempts": 0, "topics": set()})
        bucket["scores"].append(attempt.score)
        bucket["attempts"] += 1
        bucket["topics"].update(matching)
    points = []
    for day in sorted(buckets):
        bucket = buckets[day]
        values = [mastery_rows[topic_id].value for topic_id in bucket["topics"] if topic_id in mastery_rows]
        points.append({
            "date": day.isoformat(), "score": round(mean(bucket["scores"]), 4),
            "mastery": round(mean(values), 4) if values else None,
            "attempt_count": bucket["attempts"],
        })
    return {"points": points}


async def _owned_root(session: AsyncSession, owner: str, root_id: str) -> tuple[str, str]:
    note = await session.scalar(select(Note.id).where(
        Note.id == root_id, Note.user_id == owner, Note.deleted_at.is_(None),
    ))
    if note is not None:
        return note, "note"
    document = await session.scalar(select(StorageNode.id).where(
        StorageNode.id == root_id, StorageNode.user_id == owner,
        StorageNode.kind == "document", StorageNode.deleted_at.is_(None),
    ))
    if document is not None:
        return document, "document"
    raise not_found("common.not_found")


async def note_graph(
    session: AsyncSession, settings: Settings, owner: str, root_id: str | None,
    node_limit: int | None, edge_limit: int | None,
) -> dict:
    if ((node_limit is not None and node_limit > settings.stats_graph_node_limit)
            or (edge_limit is not None and edge_limit > settings.stats_graph_edge_limit)):
        raise graph_limit()
    max_nodes = node_limit or settings.stats_graph_node_limit
    max_edges = edge_limit or settings.stats_graph_edge_limit
    root = await _owned_root(session, owner, root_id) if root_id else None
    links = list(await session.scalars(
        select(NoteLink).where(NoteLink.user_id == owner).order_by(NoteLink.created_at, NoteLink.id)
    ))
    if root is not None:
        adjacency: dict[str, list[NoteLink]] = {}
        for link in links:
            adjacency.setdefault(link.source_note_id, []).append(link)
        selected: list[NoteLink] = []
        seen_nodes = {root[0]}
        frontier = [root[0]]
        for _ in range(settings.stats_graph_depth_max):
            upcoming: list[str] = []
            for source_id in frontier:
                for link in adjacency.get(source_id, []):
                    if len(selected) >= max_edges:
                        break
                    selected.append(link)
                    if link.target_id and link.target_id not in seen_nodes:
                        seen_nodes.add(link.target_id)
                        upcoming.append(link.target_id)
            frontier = upcoming
            if not frontier or len(seen_nodes) >= max_nodes:
                break
    else:
        selected = list(links)

    truncated = len(selected) > max_edges
    selected = selected[:max_edges]
    types: dict[str, str] = {}
    for link in selected:
        types[link.source_note_id] = "note"
        if link.target_id:
            types[link.target_id] = link.target_type
    if root is not None:
        types.setdefault(root[0], root[1])
        ordered_ids = list(dict.fromkeys([root[0], *types.keys()]))
    else:
        ordered_ids = list(types.keys())
        # Include standalone notes after linked nodes, including notes in folders.
        if len(ordered_ids) <= max_nodes:
            standalone = await session.scalars(
                select(Note.id).where(
                    Note.user_id == owner, Note.deleted_at.is_(None), Note.id.not_in(ordered_ids),
                ).order_by(Note.updated_at.desc(), Note.id).limit(max_nodes + 1 - len(ordered_ids))
            )
            ordered_ids.extend(standalone)
    node_ids = set(ordered_ids[:max_nodes])
    if len(node_ids) < len(ordered_ids):
        truncated = True
    selected = [
        link for link in selected
        if link.source_note_id in node_ids and (link.target_id is None or link.target_id in node_ids)
    ]
    labels = await _node_labels(session, owner, node_ids)
    nodes = []
    for node_id in sorted(node_ids):
        kind = types.get(node_id, "note")
        label = labels.get((kind, node_id))
        nodes.append({
            "id": node_id, "type": kind, "label": label,
            "status": "ok" if label is not None else "broken",
        })
    edges_payload = []
    for link in selected:
        status = "broken" if link.target_id is None or link.status != "ok" else "ok"
        edges_payload.append({
            "source_id": link.source_note_id, "target_id": link.target_id,
            "type": link.target_type, "status": status,
        })
    return {"nodes": nodes, "edges": edges_payload, "truncated": truncated}


async def _node_labels(session: AsyncSession, owner: str, node_ids: set[str]) -> dict[tuple[str, str], str]:
    if not node_ids:
        return {}
    labels: dict[tuple[str, str], str] = {}
    notes = await session.execute(select(Note.id, Note.title).where(
        Note.user_id == owner, Note.id.in_(node_ids), Note.deleted_at.is_(None),
    ))
    for note_id, title in notes.all():
        labels[("note", note_id)] = title
    documents = await session.execute(select(StorageNode.id, StorageNode.display_name).where(
        StorageNode.user_id == owner, StorageNode.id.in_(node_ids),
        StorageNode.kind == "document", StorageNode.deleted_at.is_(None),
    ))
    for node_id, name in documents.all():
        labels[("document", node_id)] = name
    return labels


async def put_rest_report(
    session: AsyncSession, owner: str, report_id: str, kept: bool, if_match: str | None,
) -> dict:
    windows = await _all_rest_windows(session, owner)
    if report_id not in windows:
        raise not_found("common.not_found")
    current = await session.get(PlanRestReport, (owner, report_id))
    expected = f'"{current.version}"' if current else '"0"'
    if if_match is not None and if_match != expected:
        raise version_conflict()
    version = (current.version if current else 0) + 1
    now = utcnow()
    if current is None:
        session.add(PlanRestReport(user_id=owner, plan_task_id=report_id, kept=kept,
                                   reported_at=now, version=version))
    else:
        current.kept = kept
        current.reported_at = now
        current.version = version
    await session.flush()
    return {"plan_task_id": report_id, "kept": kept, "reported_at": now.isoformat(),
            "version": version}


async def _all_rest_windows(session: AsyncSession, owner: str) -> set[str]:
    rows = await session.scalars(
        select(WeeklyPlan).where(WeeklyPlan.user_id == owner).order_by(WeeklyPlan.week_start)
    )
    keys: set[str] = set()
    for row in rows:
        if not row.confirmed:
            continue
        for index in range(len(row.confirmed.get("rest_windows") or [])):
            keys.add(rest_window_key(row.week_start, index))
    return keys
