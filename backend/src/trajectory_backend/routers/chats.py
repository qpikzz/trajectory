from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ..chat_schemas import MessageExchange, MessageHistory, MessageRequest, MessageResponse
from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..errors import ApiError
from ..services import chats

router = APIRouter(prefix="/api/v1/chats", tags=["chats"])


@router.get("")
async def list_chats(
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
):
    chat = await chats.ensure_mentor_chat(session, user_id)
    await session.commit()
    return {"mentor_chat": {"id": chat.id, "name_key": "chat.mentor.name"}, "chats": []}


@router.get("/{chat_id}/messages")
async def history(
    chat_id: str,
    limit: int = Query(default=50, ge=1, le=100),
    before: str | None = None,
    after: str | None = None,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> MessageHistory:
    chat = await chats.require_owned_chat(session, user_id, chat_id)
    return await chats.message_history(session, chat, limit, before, after)


@router.post("/{chat_id}/messages", dependencies=[Depends(require_csrf)])
async def send(
    chat_id: str,
    payload: MessageRequest,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
    provider: chats.MentorProvider | None = Depends(chats.get_mentor_provider),
) -> MessageExchange:
    chat = await chats.require_owned_chat(session, user_id, chat_id)
    user_message, assistant_message = await chats.send_message(
        session, chat, payload.content, settings, provider,
    )
    await session.commit()
    return MessageExchange(
        user_message=MessageResponse.model_validate(user_message),
        assistant_message=MessageResponse.model_validate(assistant_message),
    )


@router.delete("/{chat_id}", status_code=204, dependencies=[Depends(require_csrf)])
async def delete(
    chat_id: str,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> None:
    await chats.require_owned_chat(session, user_id, chat_id)
    raise ApiError(409, "MENTOR_DELETE_FORBIDDEN", "chat.mentor_delete_forbidden")
