from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from ..chat_schemas import MessageExchange, MessageHistory, MessageRequest, MessageResponse
from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..errors import ApiError
from ..mentor_locale import request_locale
from ..mentor_safety import screen_input
from ..services import agent_tools, chats
from ..services.auth_rate import rate_limit

router = APIRouter(prefix="/api/v1/chats", tags=["chats"])


class AgentDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["confirm", "reject"]


@router.get("")
async def list_chats(
    request: Request,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
):
    chat = await chats.ensure_mentor_chat(session, user_id, request_locale(request.headers.get("Accept-Language", "")))
    await session.commit()
    return {"mentor_chat": {"id": chat.id, "name_key": "chat.mentor.name"}, "chats": []}


@router.get("/{chat_id}/messages")
async def history(
    chat_id: str,
    limit: int = Query(default=50, ge=1, le=100),
    before: str | None = None,
    after: str | None = None,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> MessageHistory:
    chat = await chats.require_owned_chat(session, user_id, chat_id)
    return await chats.message_history(session, chat, limit, before, after)


@router.post("/{chat_id}/messages", dependencies=[Depends(require_csrf)], response_model_exclude_none=True)
async def send(
    request: Request,
    chat_id: str,
    payload: MessageRequest,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
    provider: chats.MentorProvider | None = Depends(chats.get_mentor_provider),
) -> MessageExchange:
    chat = await chats.require_owned_chat(session, user_id, chat_id)
    # Authentication may have updated last-seen. Release that transaction before quota/rate writes.
    await session.commit()
    if len(payload.content) <= settings.chat_message_max_chars and screen_input(payload.content) != "crisis":
        await rate_limit(request, "chat.message", user_id, settings.rate_chat_message, 60)
    gateway = getattr(request.app.state, "llm_gateway", None)
    if provider is None:
        provider = chats.gateway_provider(
            gateway, user_id, settings.chat_max_output_tokens,
        )
    user_message, assistant_message, agent_action = await chats.send_message(
        session, chat, payload.content, settings, provider,
        request_locale(request.headers.get("Accept-Language", "")),
        gateway,
    )
    await session.commit()
    return MessageExchange(
        user_message=MessageResponse.model_validate(user_message),
        assistant_message=MessageResponse.model_validate(assistant_message),
        agent_action=agent_action,
    )


@router.delete("/{chat_id}", status_code=204, dependencies=[Depends(require_csrf)])
async def delete(
    chat_id: str,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> None:
    await chats.require_owned_chat(session, user_id, chat_id)
    raise ApiError(409, "MENTOR_DELETE_FORBIDDEN", "chat.mentor_delete_forbidden")


@router.post("/{chat_id}/agent-actions/{action_id}/confirm", dependencies=[Depends(require_csrf)])
async def confirm_agent_action(
    chat_id: str,
    action_id: str,
    payload: AgentDecision,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    chat = await chats.require_owned_chat(session, user_id, chat_id)
    gateway = getattr(request.app.state, "llm_gateway", None)
    return await agent_tools.confirm(
        session, settings, user_id, chat, action_id, payload.decision, gateway,
    )


@router.post("/{chat_id}/agent-actions/{action_id}/rollback", dependencies=[Depends(require_csrf)])
async def rollback_agent_action(
    chat_id: str,
    action_id: str,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    chat = await chats.require_owned_chat(session, user_id, chat_id)
    return await agent_tools.rollback(session, settings, user_id, chat, action_id)
