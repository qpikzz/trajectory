from __future__ import annotations

import json
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..chat_models import Message
from ..chat_schemas import MessageExchange, MessageHistory, MessageRequest, MessageResponse
from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..errors import ApiError, not_found
from ..mentor_locale import request_locale
from ..mentor_safety import screen_input
from ..services import agent_tools, chats, notes
from ..services.auth_rate import rate_limit

router = APIRouter(prefix="/api/v1/chats", tags=["chats"])


class AgentDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["confirm", "reject"]


class ChatCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    template_id: str | None = Field(default=None, min_length=1, max_length=24)
    subject_id: str | None = Field(default=None, min_length=1, max_length=36)


class ChatRename(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)


class SaveNoteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=80)
    parent_id: str | None = Field(default=None, min_length=1, max_length=64)


def _sse(payload: dict) -> str:
    return f"event: {payload['type']}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.get("")
async def list_chats(
    request: Request,
    status: str | None = Query(default=None, pattern="^(active|archived|all)$"),
    limit: int = Query(default=50, ge=1, le=100),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
):
    return await chats.list_chats(
        session, user_id, request_locale(request.headers.get("Accept-Language", "")),
        None if status in {None, "all"} else status, limit,
    )


@router.post("", status_code=201, dependencies=[Depends(require_csrf)])
async def create_chat(
    request: Request,
    payload: ChatCreate,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(request, "chat.create", user_id, settings.rate_chat_create, 60)
    chat = await chats.create_chat(
        session, settings, user_id, payload.name, payload.template_id, payload.subject_id,
    )
    await session.commit()
    return chats.chat_view(chat)


@router.patch("/{chat_id}", dependencies=[Depends(require_csrf)])
async def rename_chat(
    chat_id: str,
    payload: ChatRename,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    chat = await chats.rename_chat(session, settings, user_id, chat_id, payload.name)
    await session.commit()
    return chats.chat_view(chat)


@router.post("/{chat_id}/archive", dependencies=[Depends(require_csrf)])
async def archive_chat(
    chat_id: str,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    chat = await chats.archive_chat(session, user_id, chat_id)
    await session.commit()
    return {"id": chat.id, "status": chat.status}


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
    if "text/event-stream" in request.headers.get("accept", ""):
        async def events():
            yield _sse({"type": "delta", "text": assistant_message.content})
            yield _sse({
                "type": "done",
                "message_id": assistant_message.id,
                "agent_action": agent_action,
            })

        return StreamingResponse(
            events(), media_type="text/event-stream",
            headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
        )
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
    await chats.delete_chat(session, user_id, chat_id)
    await session.commit()


@router.post(
    "/{chat_id}/messages/{message_id}/save-note", status_code=201,
    dependencies=[Depends(require_csrf)],
)
async def save_note(
    request: Request,
    chat_id: str,
    message_id: str,
    payload: SaveNoteRequest,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    chat = await chats.require_owned_chat(session, user_id, chat_id)
    message = await session.scalar(
        select(Message).where(
            Message.id == message_id, Message.chat_id == chat.id, Message.user_id == user_id,
        )
    )
    if message is None:
        raise not_found()
    await rate_limit(request, "chat.save_note", user_id, settings.rate_chat_message, 60)
    title = payload.title or " ".join(message.content.split())[:80] or "Chat note"
    created = await notes.create_note(
        session, settings, user_id, title, message.content, payload.parent_id,
    )
    await session.commit()
    return {"note_id": created["id"]}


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
