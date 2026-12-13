from __future__ import annotations

import asyncio
import logging
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker

from ..auth_models import (
    Consent,
    EmailVerificationChallenge,
    LoginChallenge,
    ServerSession,
    User,
)
from ..config import Settings
from ..models import utcnow

logger = logging.getLogger(__name__)


async def purge_auth_data(sessionmaker: async_sessionmaker, settings: Settings) -> None:
    now = utcnow()
    cutoff = now - timedelta(hours=settings.auth_pending_ttl_hours)
    async with sessionmaker.begin() as session:
        expired_users = (await session.scalars(
            select(User.id).where(
                User.status == "pending",
                User.created_at < cutoff,
            ).limit(100)
        )).all()
        if expired_users:
            await session.execute(delete(Consent).where(Consent.user_id.in_(expired_users)))
            await session.execute(delete(EmailVerificationChallenge).where(
                EmailVerificationChallenge.user_id.in_(expired_users)
            ))
            await session.execute(delete(LoginChallenge).where(
                LoginChallenge.user_id.in_(expired_users)
            ))
            await session.execute(delete(ServerSession).where(
                ServerSession.user_id.in_(expired_users)
            ))
            await session.execute(delete(User).where(
                User.id.in_(expired_users), User.status == "pending",
            ))

        await session.execute(delete(EmailVerificationChallenge).where(
            EmailVerificationChallenge.expires_at <= now
        ))
        await session.execute(delete(LoginChallenge).where(
            LoginChallenge.expires_at <= now
        ))
        await session.execute(delete(ServerSession).where(
            ServerSession.absolute_expires_at <= now
        ))


async def maintain_auth(sessionmaker: async_sessionmaker, settings: Settings) -> None:
    while True:
        try:
            await purge_auth_data(sessionmaker, settings)
        except SQLAlchemyError:
            logger.warning("auth.maintenance_failed")
        await asyncio.sleep(3600)
