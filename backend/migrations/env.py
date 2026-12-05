from __future__ import annotations

import asyncio

from alembic import context

from trajectory_backend.auth_models import (
    AgeVerificationToken,
    AdminBootstrapMarker,
    AuthAttemptState,
    AuthRateCounter,
    Consent,
    EmailVerificationChallenge,
    ServerSession,
    User,
)
from trajectory_backend.config import Settings
from trajectory_backend.db import Base, create_engine, normalize_database_url

AUTH_TABLES = {
    model.__tablename__
    for model in (
        User, Consent, AgeVerificationToken, EmailVerificationChallenge,
        AuthAttemptState, AuthRateCounter, ServerSession, AdminBootstrapMarker,
    )
}


def include_name(name, type_, parent_names):
    return type_ != "table" or name in AUTH_TABLES


def include_object(obj, name, type_, reflected, compare_to):
    return type_ != "table" or name in AUTH_TABLES


def migrate(connection):
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        include_name=include_name,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


async def migrate_online():
    engine = create_engine(Settings())
    try:
        async with engine.connect() as connection:
            await connection.run_sync(migrate)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    context.configure(url=normalize_database_url(Settings().database_url), literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    asyncio.run(migrate_online())
