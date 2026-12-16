from __future__ import annotations

from collections.abc import AsyncIterator

from sqlalchemy import event, text
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Session
from sqlalchemy.pool import StaticPool

from .config import Settings


class Base(DeclarativeBase):
    pass


class OwnerSession(Session):
    pass


SET_OWNER = text("SELECT set_config('trajectory.user_id', :user_id, true)")


@event.listens_for(OwnerSession, "after_begin")
def apply_database_owner(session, transaction, connection) -> None:
    if connection.dialect.name == "postgresql" and "user_id" in session.info:
        connection.execute(SET_OWNER, {"user_id": session.info["user_id"]})


async def set_database_owner(session: AsyncSession, user_id: str) -> None:
    if session.get_bind().dialect.name != "postgresql" or session.info.get("user_id") == user_id:
        return
    if session.in_transaction():
        connection = await session.connection()
        await connection.execute(SET_OWNER, {"user_id": user_id})
    session.info["user_id"] = user_id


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
    return async_sessionmaker(engine, expire_on_commit=False, sync_session_class=OwnerSession)


def insert_with_conflict_handling(session: AsyncSession, model):
    if session.get_bind().dialect.name == "sqlite":
        return sqlite_insert(model)
    return postgres_insert(model)


async def init_models(engine: AsyncEngine) -> None:
    # PostgreSQL schema ownership belongs to the Alembic migration role.
    if engine.dialect.name == "postgresql":
        return

    from . import achievement_models  # noqa: F401
    from . import auth_models  # noqa: F401
    from . import agent_models  # noqa: F401
    from . import billing_models  # noqa: F401
    from . import chat_models  # noqa: F401
    from . import deletion_models  # noqa: F401
    from . import document_models  # noqa: F401
    from . import curriculum_models  # noqa: F401
    from . import guide_models  # noqa: F401
    from . import knowledge_models  # noqa: F401
    from . import mail_models  # noqa: F401
    from . import models  # noqa: F401
    from . import onboarding_models  # noqa: F401
    from . import onboarding_llm_models  # noqa: F401
    from . import plan_models  # noqa: F401
    from . import profile_models  # noqa: F401
    from . import provider_key_models  # noqa: F401
    from . import schedule_models  # noqa: F401
    from . import stats_models  # noqa: F401
    from . import storage_models  # noqa: F401
    from . import usage_models  # noqa: F401
    from . import wallet_models  # noqa: F401
    from . import weekly_plan_model  # noqa: F401

    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)


async def session_scope(sessionmaker: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    async with sessionmaker() as session:
        yield session
