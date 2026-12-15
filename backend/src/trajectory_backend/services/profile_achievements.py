from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


async def earned_achievements(
    session: AsyncSession, user_id: str, achievement_ids: list[str] | None = None,
) -> list[dict]:
    """Read earned achievements through the achievements module seam.

    The achievements module is a separate task; until it exists the profile
    exposes an honest empty list instead of fabricating awards.
    """
    try:
        from ..achievement_models import AchievementAward, AchievementDefinition
    except ImportError:
        return []

    query = (
        select(AchievementAward, AchievementDefinition)
        .join(AchievementDefinition, AchievementAward.achievement_id == AchievementDefinition.id)
        .where(
            AchievementAward.user_id == user_id,
            AchievementAward.revoked_at.is_(None),
        )
        .order_by(AchievementAward.awarded_at, AchievementAward.id)
    )
    if achievement_ids is not None:
        query = query.where(AchievementAward.achievement_id.in_(achievement_ids))
    rows = (await session.execute(query)).all()
    return [
        {
            "id": award.achievement_id,
            "title_key": definition.title_key,
            "icon": definition.icon_key,
            "earned_at": award.awarded_at,
        }
        for award, definition in rows
    ]
