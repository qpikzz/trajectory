from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..onboarding_catalog import INTEREST_AREAS, STUDENT_TYPES
from ..onboarding_models import InterestArea, StudentType


async def seed_onboarding(session: AsyncSession) -> None:
    existing_areas = set(await session.scalars(select(InterestArea.slug)))
    for area in INTEREST_AREAS:
        if area["slug"] not in existing_areas:
            session.add(InterestArea(**area))

    existing_types = set(await session.scalars(select(StudentType.id)))
    for student_type in STUDENT_TYPES:
        if student_type["id"] not in existing_types:
            session.add(StudentType(**student_type))
