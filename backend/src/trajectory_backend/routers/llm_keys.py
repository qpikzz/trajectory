from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_schemas import AuthRequest
from ..config import Settings
from ..deps import get_session, get_settings, require_csrf
from ..services import provider_keys, sessions
from ..services.auth_rate import rate_limit

router = APIRouter(prefix="/api/v1/settings", tags=["llm-keys"])


class KeyInput(AuthRequest):
    provider: Literal["gigachat", "openrouter", "claude"]
    api_key: str = Field(min_length=8, max_length=4096, repr=False)


@router.get("/llm-keys")
async def list_keys(
    request: Request,
    session: AsyncSession = Depends(get_session),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "llm.key.read", user.id, config.rate_llm_key, 60)
    return await provider_keys.list_keys(session, user.id)


@router.post("/llm-keys", status_code=201, dependencies=[Depends(require_csrf)])
async def save_key(
    payload: KeyInput,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    user_id = user.id
    await rate_limit(request, "llm.key.write", user_id, config.rate_llm_key, 3600)
    await provider_keys.save_key(session, config, user_id, payload.provider, payload.api_key)
    try:
        await provider_keys.verify_with_provider(config, payload.provider, payload.api_key)
    except Exception as exc:  # noqa: BLE001 - persist failed status before propagating
        await session.rollback()
        failed = await provider_keys.save_key(
            session, config, user_id, payload.provider, payload.api_key,
        )
        failed.status = "failed"
        failed.failure_code = getattr(exc, "code", "LLM_PROVIDER_UNAVAILABLE")
        await session.commit()
        raise
    stored = await provider_keys.load_key_row(session, user_id, payload.provider)
    stored.status = "verified"
    stored.failure_code = None
    stored.verified_at = provider_keys.utcnow()
    await session.flush()
    return {
        "provider": stored.provider, "last4": stored.last4,
        "created_at": stored.created_at.isoformat(),
        "key_version": stored.key_version, "status": "verified",
    }


@router.post("/llm-keys/{provider}/verify", dependencies=[Depends(require_csrf)])
async def verify_key(
    provider: str,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "llm.key.verify", user.id, config.rate_llm_key, 3600)
    return await provider_keys.verify_key(session, config, user.id, provider)


@router.delete("/llm-keys/{provider}", status_code=204, dependencies=[Depends(require_csrf)])
async def delete_key(
    provider: str,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> None:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "llm.key.write", user.id, config.rate_llm_key, 3600)
    await provider_keys.delete_key(session, user.id, provider)
