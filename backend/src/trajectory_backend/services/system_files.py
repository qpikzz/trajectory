from __future__ import annotations

import json
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import insert_with_conflict_handling
from ..models import utcnow
from ..onboarding_models import OnboardingAnswers, OnboardingProgress, StudentProfile
from ..storage_models import SystemFile
from ..weekly_plan_model import WeeklyPlan

DESCRIPTIONS = {
    "ru": {
        "driven": "Вам может подойти план с самостоятельными задачами и понятными целями.",
        "diligent": "Попробуйте регулярные короткие занятия с понятным порядком действий.",
        "scattered": "Начните с одной небольшой задачи и добавляйте следующие постепенно.",
        "pragmatic": "Связывайте каждую тему с конкретной задачей, где её можно применить.",
        "struggling": "Начните с посильного шага и оставьте время на повторение и отдых.",
    },
    "en": {
        "driven": "Try a plan with independent tasks and clear goals.",
        "diligent": "Try regular, short study sessions with a clear sequence of steps.",
        "scattered": "Start with one small task and add the next ones gradually.",
        "pragmatic": "Connect each topic to a concrete task where you can apply it.",
        "struggling": "Start with a manageable step and allow time for review and rest.",
    },
    "zh": {
        "driven": "可以尝试目标明确、可独立完成的学习计划。",
        "diligent": "可以定期进行短时学习，并为每次学习安排清晰的步骤。",
        "scattered": "从一个小任务开始，再逐步增加其他任务。",
        "pragmatic": "把每个主题和一个可以实际应用的任务联系起来。",
        "struggling": "从力所能及的一步开始，留出复习与休息时间。",
    },
}

HEADINGS = {
    "ru": ("Подход к учёбе", "Настройки обучения", "Снимок плана"),
    "en": ("Study approach", "Learning preferences", "Plan snapshot"),
    "zh": ("学习方法", "学习偏好", "计划快照"),
}

NAME_KEYS = {
    "student_type": "storage.system.studentType",
    "personalization": "storage.system.personalization",
    "plan_snapshot": "storage.system.planSnapshot",
}


async def upsert_system_file(
    session: AsyncSession, owner: str, file_name: str, kind: str, locale: str, content: str,
) -> None:
    statement = insert_with_conflict_handling(session, SystemFile).values(
        user_id=owner, file_name=file_name, kind=kind, locale=locale, content=content,
        id=str(uuid5(NAMESPACE_URL, f"trajectory:system-file:{owner}:{file_name}")),
        version=1, updated_at=utcnow(),
    )
    await session.execute(statement.on_conflict_do_update(
        index_elements=[SystemFile.user_id, SystemFile.file_name, SystemFile.locale],
        set_={"content": statement.excluded.content, "version": SystemFile.version + 1,
              "updated_at": statement.excluded.updated_at},
        where=SystemFile.content != statement.excluded.content,
    ))


def markdown_snapshot(heading: str, values: dict) -> str:
    return "# " + heading + "\n\n```json\n" + json.dumps(values, ensure_ascii=False, indent=2) + "\n```\n"


async def sync_onboarding_files(session: AsyncSession, owner: str, locale: str) -> None:
    progress = await session.get(OnboardingProgress, owner)
    if not progress or progress.status != "completed":
        return
    profile = await session.get(StudentProfile, owner)
    description = DESCRIPTIONS[locale].get(profile.type_id) if profile else None
    if description:
        await upsert_system_file(session, owner, "student-type.md", "student_type", locale,
                                 "# " + HEADINGS[locale][0] + "\n\n" + description + "\n")
    answers = await session.scalar(select(OnboardingAnswers).where(
        OnboardingAnswers.user_id == owner, OnboardingAnswers.attempt == progress.attempt,
    ))
    if answers:
        values = {"tone": answers.tone, "study_time": answers.study_time}
        await upsert_system_file(session, owner, "personalization.md", "personalization", locale,
                                 markdown_snapshot(HEADINGS[locale][1], values))


async def sync_plan_file(session: AsyncSession, owner: str, locale: str, plan: WeeklyPlan) -> None:
    if plan.confirmed is None:
        return
    name = f"plan-{plan.week_start.isoformat()}.md"
    await upsert_system_file(session, owner, name, "plan_snapshot", locale,
                             markdown_snapshot(HEADINGS[locale][2], plan.confirmed))


async def list_files(session: AsyncSession, owner: str, locale: str) -> list[SystemFile]:
    # Refresh legacy accounts that predate system files; source projections stay in their domain helpers.
    await sync_onboarding_files(session, owner, locale)
    plans = (await session.scalars(select(WeeklyPlan).where(
        WeeklyPlan.user_id == owner, WeeklyPlan.confirmed.is_not(None),
    ).order_by(WeeklyPlan.week_start))).all()
    for plan in plans:
        await sync_plan_file(session, owner, locale, plan)
    return list(await session.scalars(select(SystemFile).where(
        SystemFile.user_id == owner, SystemFile.locale == locale,
    ).order_by(SystemFile.file_name)))
