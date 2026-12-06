from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import timedelta

from pydantic import ValidationError
from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from ..chat_models import Chat, Message
from ..chat_schemas import MentorReply, MessageHistory, MessageResponse
from ..config import Settings
from ..db import insert_with_conflict_handling
from ..errors import ApiError, not_found, validation_error
from ..models import utcnow
from ..onboarding_models import StudentProfile
from .onboarding import summary


@dataclass(frozen=True, repr=False)
class MentorContext:
    student_type: str | None
    goal: str | None
    interests: tuple[str, ...]
    study_time: str | None
    study_status: str | None
    tone: str | None
    history: tuple[MessageResponse, ...]


MentorProvider = Callable[[MentorContext, str], Awaitable[MentorReply]]


def get_mentor_provider() -> MentorProvider | None:
    # The gateway task will supply a provider here.
    return None


async def ensure_mentor_chat(session: AsyncSession, user_id: str) -> Chat:
    query = select(Chat).where(Chat.user_id == user_id)
    chat = await session.scalar(query)
    if chat is None:
        await session.execute(
            insert_with_conflict_handling(session, Chat)
            .values(user_id=user_id)
            .on_conflict_do_nothing(index_elements=[Chat.user_id])
        )
        chat = (await session.scalars(query)).one()
    return chat


async def require_owned_chat(session: AsyncSession, user_id: str, chat_id: str) -> Chat:
    chat = await session.scalar(select(Chat).where(Chat.id == chat_id, Chat.user_id == user_id))
    if chat is None:
        raise not_found()
    return chat


def owned_messages(chat: Chat):
    return select(Message).where(Message.chat_id == chat.id, Message.user_id == chat.user_id)


async def message_history(
    session: AsyncSession, chat: Chat, limit: int, before: str | None, after: str | None,
) -> MessageHistory:
    if before is not None and after is not None:
        raise validation_error()
    query = owned_messages(chat)
    cursor_id = before if before is not None else after
    if cursor_id is not None:
        cursor = await session.scalar(query.where(Message.id == cursor_id))
        if cursor is None:
            raise not_found()
        position = tuple_(Message.created_at, Message.id)
        boundary = (cursor.created_at, cursor.id)
        query = query.where(position < boundary if before is not None else position > boundary)

    order = (Message.created_at, Message.id)
    if after is None:
        order = (Message.created_at.desc(), Message.id.desc())
    rows = (await session.scalars(query.order_by(*order).limit(limit + 1))).all()
    page = list(rows[:limit])
    if after is None:
        page.reverse()
    return MessageHistory(
        messages=[MessageResponse.model_validate(row) for row in page],
        has_more=len(rows) > limit,
    )


async def send_message(
    session: AsyncSession, chat: Chat, content: str,
    settings: Settings, provider: MentorProvider | None,
) -> tuple[Message, Message]:
    if len(content) > settings.chat_message_max_chars:
        raise ApiError(422, "CHAT_MESSAGE_TOO_LONG", "chat.message_too_long")
    if provider is None:
        raise ApiError(502, "LLM_PROVIDER_UNAVAILABLE", "llm.provider_unavailable")

    profile = await session.get(StudentProfile, chat.user_id)
    answers = await summary(session, chat.user_id)
    rows = await session.scalars(
        owned_messages(chat)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(settings.chat_context_window)
    )
    context = MentorContext(
        student_type=profile.type_id if profile else None,
        goal=answers["goal"]["text"],
        interests=tuple(item["slug"] for item in answers["interests"]),
        study_time=answers["study_time"],
        study_status=answers["study_status"],
        tone=answers["tone"],
        history=tuple(MessageResponse.model_validate(row) for row in reversed(rows.all())),
    )
    try:
        reply = MentorReply.model_validate(await provider(context, content))
    except (TimeoutError, ValidationError):
        raise ApiError(502, "LLM_PROVIDER_UNAVAILABLE", "llm.provider_unavailable") from None

    now = utcnow()
    user_message = Message(
        chat_id=chat.id, user_id=chat.user_id, role="user", content=content, created_at=now,
    )
    assistant_message = Message(
        chat_id=chat.id, user_id=chat.user_id, role="assistant", content=reply.content,
        created_at=now + timedelta(microseconds=1),
    )
    session.add_all((user_message, assistant_message))
    await session.flush()
    return user_message, assistant_message
