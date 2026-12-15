from __future__ import annotations

import math
from collections.abc import Callable
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel
from sqlalchemy import case, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from ..auth_models import User
from ..config import Settings
from ..db import set_database_owner
from ..errors import ApiError, not_found
from ..models import new_id, utcnow
from ..services.consents import has_active_consent
from ..usage_models import Usage, UsagePreference


class UsagePeriod(BaseModel):
    period_start: datetime
    reset_at: datetime
    tokens_used: int
    tokens_limit: int
    tokens_remaining: int


class UsageSummary(UsagePeriod):
    plan: str
    timezone: str
    monthly: UsagePeriod
    penalty_factor: float = 1.0
    cooldown_until: datetime | None = None
    key_source: str = "system"


def usage_windows(now: datetime, timezone: str | None) -> tuple[ZoneInfo, tuple[datetime, ...]]:
    try:
        zone = ZoneInfo(timezone or "Europe/Moscow")
    except (ValueError, ZoneInfoNotFoundError):
        zone = ZoneInfo("Europe/Moscow")
    today = now.astimezone(zone).date()
    month = today.replace(day=1)
    next_month = (month + timedelta(days=32)).replace(day=1)
    boundaries = (today, today + timedelta(days=1), month, next_month)
    return zone, tuple(datetime.combine(day, time.min, tzinfo=zone) for day in boundaries)


class TokenUsage:
    def __init__(self, sessionmaker: async_sessionmaker[AsyncSession], settings: Settings) -> None:
        self.sessionmaker = sessionmaker
        self.settings = settings
        self.call_timeout = 4 * settings.gigachat_timeout_seconds

    async def summary(self, user_id: str) -> UsageSummary:
        async with self.sessionmaker.begin() as session:
            await set_database_owner(session, user_id)
            user = await session.get(User, user_id)
            if user is None:
                raise not_found()
            return await self._summary(session, user, utcnow())

    async def _summary(self, session: AsyncSession, user: User, now: datetime) -> UsageSummary:
        preference = await session.get(UsagePreference, user.id)
        zone, (day_start, day_end, month_start, month_end) = usage_windows(
            now, preference.timezone if preference else None,
        )
        tokens = Usage.reserved + func.coalesce(Usage.tokens_in + Usage.tokens_out, 0)
        daily, monthly = (await session.execute(
            select(
                func.coalesce(func.sum(case((Usage.ts >= day_start.astimezone(UTC), tokens), else_=0)), 0),
                func.coalesce(func.sum(tokens), 0),
            ).where(
                Usage.user_id == user.id,
                Usage.ts >= month_start.astimezone(UTC),
                Usage.ts < month_end.astimezone(UTC),
                Usage.purpose != "indexing",
                or_(Usage.expires_at.is_(None), Usage.expires_at > now),
            )
        )).one()

        def period(start: datetime, end: datetime, used: int, limit: int) -> UsagePeriod:
            return UsagePeriod(
                period_start=start, reset_at=end, tokens_used=used,
                tokens_limit=limit, tokens_remaining=max(0, limit - used),
            )

        daily_limit = getattr(self.settings, f"llm_daily_tokens_{user.plan}")
        monthly_limit = getattr(self.settings, f"llm_monthly_tokens_{user.plan}")
        return UsageSummary(
            plan=user.plan, timezone=zone.key,
            monthly=period(month_start, month_end, monthly, monthly_limit),
            **period(day_start, day_end, daily, daily_limit).model_dump(),
        )

    async def reserve(
        self, user_id: str, purpose: str, provider: str, model_for: Callable[[str], str], tokens: int,
    ) -> tuple[str, str]:
        async with self.sessionmaker.begin() as session:
            user = await self._lock_user(session, user_id)
            if user is None:
                raise not_found()
            await set_database_owner(session, user_id)
            await self._require_consent(session, user_id)
            scope = provider.lower()
            if scope in {"openrouter", "claude"} and not await has_active_consent(
                session, user_id, "cross_border_transfer", self.settings.privacy_cross_border_versions.get(scope), scope,
            ):
                raise ApiError(403, "CROSS_BORDER_CONSENT_REQUIRED", "privacy.cross_border_required")
            now = utcnow()
            if purpose == "indexing":
                await self._require_indexing_budget(session, user, now, tokens)
            else:
                summary = await self._summary(session, user, now)
                exceeded = [p for p in (summary, summary.monthly) if tokens > p.tokens_remaining]
                if exceeded:
                    reset = max(p.reset_at for p in exceeded)
                    raise ApiError(
                        429, "LLM_LIMIT_EXCEEDED", "llm.limit_exceeded",
                        fields={"reset_at": reset.isoformat()},
                        headers={"Retry-After": str(max(1, math.ceil((reset - now).total_seconds())))},
                    )
            await session.execute(delete(Usage).where(Usage.user_id == user_id, Usage.expires_at <= now))
            request_id = new_id()
            model = model_for(user.plan)
            # The GigaChat adapter can retry authorization once. Keep the reservation live
            # through both OAuth/completion attempts even with a custom HTTP timeout.
            ttl = max(self.settings.llm_reservation_ttl_seconds, self.call_timeout + 30)
            session.add(Usage(
                id=request_id, user_id=user_id, ts=now, purpose=purpose, provider=provider,
                model=model, reserved=tokens, expires_at=now + timedelta(seconds=ttl),
            ))
        return request_id, model

    async def _lock_user(self, session: AsyncSession, user_id: str) -> User | None:
        if session.get_bind().dialect.name == "sqlite":
            # SQLite ignores FOR UPDATE, so acquire its writer lock before reading the quota.
            users = User.__table__
            await session.execute(
                update(users).where(users.c.id == user_id).values(
                    id=users.c.id, updated_at=users.c.updated_at,
                )
            )
        return await session.scalar(select(User).where(User.id == user_id).with_for_update())

    async def _require_indexing_budget(
        self, session: AsyncSession, user: User, now: datetime, tokens: int,
    ) -> None:
        preference = await session.get(UsagePreference, user.id)
        _, (day_start, day_end, _, _) = usage_windows(
            now, preference.timezone if preference else None,
        )
        used = await session.scalar(
            select(func.coalesce(func.sum(Usage.reserved + func.coalesce(Usage.tokens_in + Usage.tokens_out, 0)), 0))
            .where(
                Usage.user_id == user.id,
                Usage.purpose == "indexing",
                Usage.ts >= day_start.astimezone(UTC),
                Usage.ts < day_end.astimezone(UTC),
                or_(Usage.expires_at.is_(None), Usage.expires_at > now),
            )
        )
        limit = getattr(self.settings, f"indexing_budget_{user.plan}")
        if (used or 0) + tokens > limit:
            reset = day_end
            raise ApiError(
                429, "LLM_LIMIT_EXCEEDED", "llm.limit_exceeded",
                fields={"reset_at": reset.isoformat()},
                headers={"Retry-After": str(max(1, math.ceil((reset - now).total_seconds())))},
            )

    async def _require_consent(self, session: AsyncSession, user_id: str) -> None:
        version = self.settings.auth_ai_provider_document_version
        if not await has_active_consent(session, user_id, "ai_provider_processing", version):
            raise ApiError(403, "AI_PROVIDER_CONSENT_REQUIRED", "privacy.ai_provider_required")

    async def settle(
        self, user_id: str, request_id: str, tokens_in: int, tokens_out: int,
    ) -> None:
        async with self.sessionmaker.begin() as session:
            if await self._lock_user(session, user_id) is None:
                return
            await set_database_owner(session, user_id)
            await session.execute(
                update(Usage).where(
                    Usage.id == request_id, Usage.user_id == user_id, Usage.expires_at.is_not(None),
                ).values(reserved=0, expires_at=None, tokens_in=tokens_in, tokens_out=tokens_out)
            )

    async def release(self, user_id: str, request_id: str) -> None:
        async with self.sessionmaker.begin() as session:
            await set_database_owner(session, user_id)
            await session.execute(delete(Usage).where(
                Usage.id == request_id, Usage.user_id == user_id, Usage.expires_at.is_not(None),
            ))

    async def apply_penalty(self, user_id: str, factor: float, reason: str, expires_at: datetime) -> None:
        """Reserve the service interface for Sprint 2; no penalty endpoint is exposed."""
        raise NotImplementedError("LLM penalties are not implemented")
