from __future__ import annotations

from collections.abc import AsyncIterator

from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import StaticPool

from .config import Settings


class Base(DeclarativeBase):
    pass


def normalize_database_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+asyncpg://" + url[len("postgres://") :]
    if url.startswith("postgresql://"):
        return "postgresql+asyncpg://" + url[len("postgresql://") :]
    return url


def create_engine(settings: Settings) -> AsyncEngine:
    url = normalize_database_url(settings.database_url)
    if url.startswith("sqlite"):
        connect_args = {"check_same_thread": False}
        if ":memory:" in url or url.endswith("://"):
            return create_async_engine(
                url,
                connect_args=connect_args,
                poolclass=StaticPool,
                hide_parameters=True,
            )
        return create_async_engine(url, connect_args=connect_args, hide_parameters=True)
    return create_async_engine(url, pool_pre_ping=True, hide_parameters=True)


def create_sessionmaker(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


def insert_with_conflict_handling(session: AsyncSession, model):
    if session.get_bind().dialect.name == "sqlite":
        return sqlite_insert(model)
    return postgres_insert(model)


async def init_models(engine: AsyncEngine) -> None:
    from . import auth_models  # noqa: F401
    from . import chat_models  # noqa: F401
    from . import document_models  # noqa: F401
    from . import mail_models  # noqa: F401
    from . import models  # noqa: F401
    from . import onboarding_models  # noqa: F401
    from . import onboarding_llm_models  # noqa: F401
    from . import profile_models  # noqa: F401
    from . import schedule_models
    from .usage_models import Usage, UsagePreference
    from .weekly_plan_model import WeeklyPlan

    tables = None
    if engine.dialect.name == "postgresql":
        # Alembic creates these tables and their RLS policies together.
        schedule_tables = {
            model.__table__ for model in (
                schedule_models.Subject, schedule_models.Semester, schedule_models.SchedulePattern, schedule_models.Deadline,
            )
        }
        protected_tables = schedule_tables | {WeeklyPlan.__table__, Usage.__table__, UsagePreference.__table__}
        tables = [table for table in Base.metadata.sorted_tables if table not in protected_tables]

    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all, tables=tables)


async def session_scope(sessionmaker: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    async with sessionmaker() as session:
        yield session
