"""The deployment's plan matrix. User entitlements always come from users.plan."""
from __future__ import annotations

from dataclasses import asdict, dataclass

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..chat_models import Chat
from ..config import Settings
from ..errors import ApiError, not_found

PLANS = ("free", "plus", "pro")


@dataclass(frozen=True)
class PlanConfig:
    id: str
    model_class: str
    daily_tokens: int
    monthly_tokens: int
    extra_chats: int
    storage_bytes: int
    max_file_bytes: int
    indexing_budget: int
    exports_per_hour: int
    export_max_bytes: int

    def payload(self) -> dict:
        return asdict(self)


def plan_config(settings: Settings, plan: str) -> PlanConfig:
    """Apply global safety ceilings before exposing or enforcing any plan limit."""
    invalid = ApiError(500, "PLAN_CONFIG_INVALID", "billing.invalidConfig")
    if plan not in PLANS or not settings.plan_config_version.strip():
        raise invalid
    model_class = getattr(settings, f"plan_{plan}_model_class")
    file_bytes = getattr(settings, f"plan_{plan}_max_file_bytes")
    if file_bytes is None:
        file_bytes = settings.storage_max_file_bytes
    values = {
        "daily_tokens": getattr(settings, f"llm_daily_tokens_{plan}"),
        "monthly_tokens": getattr(settings, f"llm_monthly_tokens_{plan}"),
        "extra_chats": getattr(settings, f"chat_active_limit_{plan}"),
        "storage_bytes": getattr(settings, f"storage_quota_{plan}"),
        "max_file_bytes": min(file_bytes, settings.storage_max_file_bytes),
        "indexing_budget": getattr(settings, f"indexing_budget_{plan}"),
        "exports_per_hour": settings.storage_export_rate_per_hour,
        "export_max_bytes": min(settings.storage_export_max_bytes, getattr(settings, f"storage_export_max_bytes_{plan}")),
    }
    if model_class not in {"basic", "standard", "advanced"} or any(
        type(value) is not int or value < 1 for value in values.values()
    ):
        raise invalid
    return PlanConfig(id=plan, model_class=model_class, **values)


async def effective_plan(session: AsyncSession, settings: Settings, owner: str) -> PlanConfig:
    plan = await session.scalar(select(User.plan).where(User.id == owner))
    if plan is None:
        raise not_found()
    return plan_config(settings, plan)


async def extra_chats_used(session: AsyncSession, owner: str) -> int:
    return await session.scalar(select(func.count(Chat.id)).where(
        Chat.user_id == owner, Chat.kind == "custom", Chat.status == "active",
    )) or 0
