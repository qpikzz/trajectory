from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..achievement_models import (
    AchievementAward,
    AchievementDefinition,
    AchievementProfile,
    AchievementRevokeAudit,
    ExperienceLedger,
)
from ..auth_models import User
from ..config import Settings
from ..curriculum_models import SubjectMotivationCard
from ..db import insert_with_conflict_handling
from ..errors import ApiError, not_found
from ..knowledge_models import CheckAttempt, CheckSession, TopicMastery
from ..models import utcnow
from ..plan_models import PlanTask
from ..settings_models import UserSettings
from ..stats_models import PlanRestReport
from ..weekly_plan_model import WeeklyPlan
from . import onboarding, wallet
from .stats import rest_window_key

ACHIEVEMENTS = (
    {
        "id": "course_defined", "key": "course_defined",
        "title_key": "achievements.course_defined.title",
        "description_key": "achievements.course_defined.description",
        "progress_hint_key": "achievements.course_defined.hint",
        "icon_key": "icon_step", "sort_order": 10,
    },
    {
        "id": "first_topic_mastered", "key": "first_topic_mastered",
        "title_key": "achievements.first_topic_mastered.title",
        "description_key": "achievements.first_topic_mastered.description",
        "progress_hint_key": "achievements.first_topic_mastered.hint",
        "icon_key": "icon_check", "sort_order": 20,
    },
    {
        "id": "steady_rhythm", "key": "steady_rhythm",
        "title_key": "achievements.steady_rhythm.title",
        "description_key": "achievements.steady_rhythm.description",
        "progress_hint_key": "achievements.steady_rhythm.hint",
        "icon_key": "icon_balance", "sort_order": 30,
    },
    {
        "id": "no_debts", "key": "no_debts",
        "title_key": "achievements.no_debts.title",
        "description_key": "achievements.no_debts.description",
        "progress_hint_key": "achievements.no_debts.hint",
        "icon_key": "icon_check", "sort_order": 40,
    },
    {
        "id": "balance", "key": "balance",
        "title_key": "achievements.balance.title",
        "description_key": "achievements.balance.description",
        "progress_hint_key": "achievements.balance.hint",
        "icon_key": "icon_balance", "sort_order": 50,
    },
)


def reward_coins(settings: Settings, key: str) -> int:
    return getattr(settings, f"achievement_coin_reward_{key}")


async def seed_achievements(session: AsyncSession, settings: Settings) -> None:
    existing = set(await session.scalars(select(AchievementDefinition.id)))
    for item in ACHIEVEMENTS:
        values = {
            **item, "criteria_version": settings.achievement_catalog_version,
            "reward_coins": reward_coins(settings, item["key"]), "is_active": True,
        }
        if item["id"] in existing:
            row = await session.get(AchievementDefinition, item["id"])
            row.reward_coins = values["reward_coins"]
            row.criteria_version = values["criteria_version"]
            row.is_active = True
            continue
        session.add(AchievementDefinition(**values))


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


@dataclass
class Evidence:
    tasks: list[tuple[str, datetime, str | None, str | None]]
    attempts: list[tuple[str, datetime]]
    mastered_topics: list[str]
    learned_dates: set[date]


async def collect_evidence(session: AsyncSession, owner: str, settings: Settings) -> Evidence:
    zone = await resolve_zone(session, owner, settings)
    rows = (await session.execute(
        select(PlanTask.id, PlanTask.ends_at, PlanTask.subject_id, PlanTask.evidence_attempt_id,
               CheckAttempt.created_at)
        .outerjoin(CheckAttempt, (CheckAttempt.id == PlanTask.evidence_attempt_id)
                   & (CheckAttempt.user_id == PlanTask.user_id))
        .where(
            PlanTask.user_id == owner, PlanTask.status == "confirmed",
            PlanTask.kind != "rest", PlanTask.evidence_attempt_id.is_not(None),
        )
        .order_by(PlanTask.ends_at, PlanTask.id)
    )).all()
    tasks = []
    evidence_ids: set[str] = set()
    dates: set[date] = set()
    for task_id, ends_at, subject_id, attempt_id, attempt_at in rows:
        occurred = attempt_at or ends_at
        tasks.append((task_id, as_utc(occurred), subject_id, attempt_id))
        dates.add(local_date(occurred, zone))
        if attempt_id:
            evidence_ids.add(attempt_id)
    attempts_rows = (await session.execute(
        select(CheckAttempt.id, CheckAttempt.created_at)
        .join(CheckSession, (CheckSession.id == CheckAttempt.session_id)
              & (CheckSession.user_id == CheckAttempt.user_id))
        .where(CheckAttempt.user_id == owner, CheckSession.status == "completed")
        .order_by(CheckAttempt.created_at, CheckAttempt.id)
    )).all()
    attempts = []
    for attempt_id, created_at in attempts_rows:
        if attempt_id in evidence_ids:
            continue
        attempts.append((attempt_id, as_utc(created_at)))
        dates.add(local_date(created_at, zone))
    mastered = list(await session.scalars(
        select(TopicMastery.topic_id).where(
            TopicMastery.user_id == owner,
            TopicMastery.value >= settings.mastery_threshold,
            TopicMastery.qualified_checks >= settings.mastery_min_checks,
        ).order_by(TopicMastery.topic_id)
    ))
    return Evidence(tasks=tasks, attempts=attempts, mastered_topics=mastered, learned_dates=dates)


def level_for(settings: Settings, total_xp: int) -> tuple[int, str, int | None]:
    thresholds = sorted(settings.achievement_level_thresholds or (0,))
    level = 1
    for index, threshold in enumerate(thresholds):
        if total_xp >= threshold:
            level = index + 1
    keys = settings.achievement_status_keys or ("achievements.status.starter",)
    status_key = keys[min(level - 1, len(keys) - 1)]
    next_xp = thresholds[level] if level < len(thresholds) else None
    return level, status_key, next_xp


async def _award(
    session: AsyncSession, settings: Settings, owner: str, definition: AchievementDefinition,
    evidence_type: str, evidence_id: str,
) -> dict | None:
    statement = insert_with_conflict_handling(session, AchievementAward).values(
        user_id=owner, achievement_id=definition.id, evidence_type=evidence_type,
        evidence_id=evidence_id, criteria_version=definition.criteria_version,
        awarded_at=utcnow(),
    ).on_conflict_do_nothing(
        index_elements=[AchievementAward.user_id, AchievementAward.achievement_id],
    ).returning(AchievementAward.id)
    award_id = (await session.execute(statement)).scalar_one_or_none()
    if award_id is None:
        return None
    if definition.reward_coins > 0:
        await wallet.credit_once(
            session, settings, owner, source_type="achievement", source_id=award_id,
            amount=definition.reward_coins, reason_code=definition.key,
        )
    return {"award_id": award_id, "achievement_id": definition.id}


async def _xp_once(
    session: AsyncSession, owner: str, amount: int, reason: str, source_type: str, source_id: str,
) -> bool:
    statement = insert_with_conflict_handling(session, ExperienceLedger).values(
        user_id=owner, amount=amount, reason=reason, source_type=source_type,
        source_id=source_id, created_at=utcnow(),
    ).on_conflict_do_nothing(
        index_elements=[ExperienceLedger.user_id, ExperienceLedger.source_type,
                        ExperienceLedger.source_id],
    ).returning(ExperienceLedger.id)
    return (await session.execute(statement)).scalar_one_or_none() is not None


def _consecutive_streak(dates: set[date], length: int) -> date | None:
    ordered = sorted(dates)
    run = 0
    previous: date | None = None
    for day in ordered:
        run = run + 1 if previous is not None and day - previous == timedelta(days=1) else 1
        if run >= length:
            return day
        previous = day
    return None


async def _rest_windows(
    session: AsyncSession, owner: str, week_start: date, week_end: date,
) -> list[tuple[str, date]]:
    windows: list[tuple[str, date]] = []
    plans = await session.scalars(select(WeeklyPlan).where(
        WeeklyPlan.user_id == owner, WeeklyPlan.week_start >= week_start - timedelta(days=6),
    ))
    for plan in plans:
        if not plan.confirmed:
            continue
        for index, window in enumerate(plan.confirmed.get("rest_windows") or []):
            try:
                window_day = date.fromisoformat(window["date"])
            except (KeyError, TypeError, ValueError):
                continue
            if week_start <= window_day <= week_end:
                windows.append((rest_window_key(plan.week_start, index), window_day))
    return windows


async def evaluate(session: AsyncSession, settings: Settings, owner: str) -> None:
    evidence = await collect_evidence(session, owner, settings)
    zone = await resolve_zone(session, owner, settings)
    today = datetime.now(UTC).astimezone(zone).date()

    for task_id, _occurred, _subject, _attempt in evidence.tasks:
        await _xp_once(
            session, owner, settings.achievement_xp_reward_task, "confirmed_task",
            "plan_task", task_id,
        )
    for attempt_id, _created in evidence.attempts:
        await _xp_once(
            session, owner, settings.achievement_xp_reward_attempt, "completed_attempt",
            "check_attempt", attempt_id,
        )
    for topic_id in evidence.mastered_topics:
        await _xp_once(
            session, owner, settings.achievement_xp_reward_topic_mastered, "topic_mastered",
            "topic_mastered", topic_id,
        )

    definitions = {
        row.id: row for row in await session.scalars(
            select(AchievementDefinition).where(AchievementDefinition.is_active.is_(True))
        )
    }
    awarded: list[dict] = []

    async def grant(key: str, evidence_type: str, evidence_id: str) -> None:
        definition = definitions.get(key)
        if definition is None:
            return
        exists = await session.scalar(select(AchievementAward.id).where(
            AchievementAward.user_id == owner, AchievementAward.achievement_id == definition.id,
        ))
        if exists is not None:
            return
        created = await _award(session, settings, owner, definition, evidence_type, evidence_id)
        if created:
            awarded.append(created)

    if evidence.mastered_topics:
        first = evidence.mastered_topics[0]
        await grant("first_topic_mastered", "topic_mastered", first)

    streak_end = _consecutive_streak(evidence.learned_dates, settings.achievement_streak_days)
    if streak_end is not None:
        await grant("steady_rhythm", "streak", streak_end.isoformat())

    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)
    week_utc_start = datetime.combine(week_start, datetime.min.time(), tzinfo=zone).astimezone(UTC)
    week_utc_end = datetime.combine(week_end + timedelta(days=1), datetime.min.time(), tzinfo=zone).astimezone(UTC)
    week_tasks = list(await session.scalars(select(PlanTask).where(
        PlanTask.user_id == owner, PlanTask.kind != "rest",
        PlanTask.starts_at >= week_utc_start, PlanTask.starts_at < week_utc_end,
    )))
    windows = await _rest_windows(session, owner, week_start, week_end)
    week_key = week_start.isoformat()
    confirmed_tasks = [
        task for task in week_tasks
        if task.status == "confirmed" and task.evidence_attempt_id is not None
    ]
    if (len(week_tasks) >= settings.achievement_no_debts_min_tasks
            and len(confirmed_tasks) == len(week_tasks)):
        await grant("no_debts", "weekly", week_key)
    if week_tasks:
        completion = len(confirmed_tasks) / len(week_tasks)
        if completion >= settings.achievement_weekly_completion_min and windows:
            reports = {
                row.plan_task_id: row.kept
                for row in await session.scalars(select(PlanRestReport).where(
                    PlanRestReport.user_id == owner,
                ))
            }
            if all(reports.get(key) is True for key, _ in windows):
                await grant("balance", "weekly", week_key)

    summary = await onboarding.summary(session, owner)
    goal_defined = summary["goal"]["status"] == "defined"
    if goal_defined:
        motivation_subjects = set(await session.scalars(
            select(SubjectMotivationCard.subject_id).where(
                SubjectMotivationCard.user_id == owner,
            )
        ))
        confirmed_subjects = {
            subject_id for _task_id, _occurred, subject_id, _attempt in evidence.tasks if subject_id
        }
        matched = sorted(motivation_subjects & confirmed_subjects)
        if matched:
            await grant("course_defined", "subject_action", matched[0])

    total_xp = int(await session.scalar(select(func.coalesce(func.sum(ExperienceLedger.amount), 0)).where(
        ExperienceLedger.user_id == owner,
    )) or 0)
    level, status_key, _next = level_for(settings, total_xp)
    profile = await session.get(AchievementProfile, owner)
    if profile is None:
        session.add(AchievementProfile(
            user_id=owner, total_xp=total_xp, level=level, status_key=status_key, version=1,
        ))
    elif profile.total_xp != total_xp or profile.level != level or profile.status_key != status_key:
        profile.total_xp = total_xp
        profile.level = level
        profile.status_key = status_key
        profile.version += 1
    await session.flush()


async def catalog(session: AsyncSession) -> dict:
    rows = list(await session.scalars(
        select(AchievementDefinition).where(AchievementDefinition.is_active.is_(True))
        .order_by(AchievementDefinition.sort_order, AchievementDefinition.id)
    ))
    return {"items": [
        {
            "id": row.id, "key": row.key, "title_key": row.title_key,
            "description_key": row.description_key, "icon_key": row.icon_key,
            "criteria_version": row.criteria_version, "reward_coins": row.reward_coins,
            "progress_hint_key": row.progress_hint_key,
        }
        for row in rows
    ]}


async def earned(session: AsyncSession, owner: str, cursor: str | None, limit: int) -> dict:
    query = (
        select(AchievementAward, AchievementDefinition)
        .join(AchievementDefinition, AchievementDefinition.id == AchievementAward.achievement_id)
        .where(AchievementAward.user_id == owner, AchievementAward.revoked_at.is_(None))
        .order_by(AchievementAward.awarded_at, AchievementAward.id)
    )
    if cursor:
        anchor = await session.scalar(select(AchievementAward).where(
            AchievementAward.id == cursor, AchievementAward.user_id == owner,
        ))
        if anchor is None:
            raise not_found("common.not_found")
        query = query.where(
            (AchievementAward.awarded_at > anchor.awarded_at)
            | ((AchievementAward.awarded_at == anchor.awarded_at) & (AchievementAward.id > anchor.id))
        )
    rows = list((await session.execute(query.limit(limit + 1))).all())
    items = [
        {
            "id": award.id, "achievement_id": award.achievement_id, "key": definition.key,
            "title_key": definition.title_key, "icon_key": definition.icon_key,
            "earned_at": award.awarded_at.isoformat(), "evidence_type": award.evidence_type,
        }
        for award, definition in rows[:limit]
    ]
    return {"items": items, "next_cursor": rows[limit][0].id if len(rows) > limit else None}


async def progress(session: AsyncSession, settings: Settings, owner: str) -> dict:
    profile = await session.get(AchievementProfile, owner)
    if profile is None:
        level, status_key, next_xp = level_for(settings, 0)
        return {
            "total_xp": 0, "level": level, "status_key": status_key,
            "next_level_xp": next_xp, "earned_count": 0, "version": 0,
        }
    level, status_key, next_xp = level_for(settings, profile.total_xp)
    earned_count = int(await session.scalar(select(func.count(AchievementAward.id)).where(
        AchievementAward.user_id == owner, AchievementAward.revoked_at.is_(None),
    )) or 0)
    return {
        "total_xp": profile.total_xp, "level": level, "status_key": status_key,
        "next_level_xp": next_xp, "earned_count": earned_count, "version": profile.version,
    }


async def revoke(
    session: AsyncSession, owner_id: str, achievement_id: str, admin_id: str, reason_code: str,
) -> dict:
    award = await session.scalar(select(AchievementAward).where(
        AchievementAward.user_id == owner_id, AchievementAward.achievement_id == achievement_id,
        AchievementAward.revoked_at.is_(None),
    ))
    if award is None:
        raise not_found("common.not_found")
    award.revoked_at = utcnow()
    audit = AchievementRevokeAudit(
        user_id=owner_id, achievement_id=achievement_id, admin_id=admin_id,
        reason_code=reason_code, created_at=utcnow(),
    )
    session.add(audit)
    await session.flush()
    return {"achievement_id": achievement_id, "revoked_at": award.revoked_at.isoformat(),
            "audit_id": audit.id}
