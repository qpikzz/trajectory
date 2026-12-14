from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import timedelta

from pydantic import ValidationError
from sqlalchemy import delete, func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..chat_models import Chat, Message
from ..chat_schemas import MentorReply, MessageHistory, MessageResponse
from ..config import Settings
from ..db import insert_with_conflict_handling
from ..errors import ApiError, not_found, validation_error
from ..llm_gateway import LLMConfigurationError, LLMGatewayError, SecretScrubber
from ..mentor_locale import TEXT, Locale, greeting
from ..mentor_prompts import L2_TEMPLATES, build_system_prompt, delimit_mentor_data, select_topic
from ..mentor_safety import local_reply, log_event, screen_input, screen_output
from ..models import utcnow
from ..agent_models import AgentPersonalization
from ..onboarding_models import StudentProfile
from ..schedule_models import Deadline, Subject
from .onboarding import summary
from . import agent_tools, rag


PLAN_REQUEST_MARKERS = (
    "составь план", "сделай план", "план на", "расписание на", "спланируй",
    "make a plan", "build a plan", "plan my", "schedule my", "制定计划", "做个计划",
)
DO_FOR_ME_MARKERS = (
    "сделай всё за меня", "сделай все за меня", "реши за меня", "напиши за меня",
    "do everything for me", "solve it for me", "do my homework", "write it for me",
    "帮我做完", "替我写",
)


async def _plan_inputs(session: AsyncSession, user_id: str) -> tuple[bool, bool]:
    subjects = await session.scalar(
        select(func.count(Subject.id)).where(Subject.user_id == user_id)
    )
    deadlines = await session.scalar(
        select(func.count(Deadline.id)).where(Deadline.user_id == user_id)
    )
    return bool(subjects), bool(deadlines)


@dataclass(frozen=True, repr=False)
class MentorContext:
    student_type: str | None
    goal: str | None
    interests: tuple[str, ...]
    study_time: str | None
    study_status: str | None
    tone: str | None
    history: tuple[MessageResponse, ...]
    locale: Locale = "ru"
    summary: str | None = None
    rag_fragments: tuple[dict, ...] = ()
    topic: str = "general"
    subject: str | None = None
    personalization: str | None = None


MentorProvider = Callable[[MentorContext, str], Awaitable[MentorReply]]


def get_mentor_provider() -> MentorProvider | None:
    # The gateway task will supply a provider here.
    return None


def gateway_provider(gateway, user_id: str, max_tokens: int) -> MentorProvider | None:
    if gateway is None:
        return None

    async def reply(context: MentorContext, content: str) -> MentorReply:
        payload = delimit_mentor_data({
            "student_type": context.student_type,
            "goal": context.goal,
            "interests": context.interests,
            "study_time": context.study_time,
            "study_status": context.study_status,
            "tone": context.tone,
            "subject": context.subject,
            "locale": context.locale,
            "history": [{"role": message.role, "content": message.content} for message in context.history],
            "summary": context.summary,
            "rag_fragments": [
                {
                    "document_id": fragment["document_id"],
                    "chunk_id": fragment["chunk_id"],
                    "document_name": fragment["document_name"],
                    "content": fragment["content"],
                    "tainted": fragment["tainted"],
                }
                for fragment in context.rag_fragments
            ],
            "message": content,
        })
        try:
            result = await gateway.complete(
                build_system_prompt(context.topic, context.personalization),
                payload, "mentor_chat", max_tokens, user_id=user_id,
            )
        except LLMGatewayError as error:
            raise ApiError(error.http_status, error.code, error.message_key) from None
        except LLMConfigurationError:
            raise ApiError(502, "LLM_PROVIDER_UNAVAILABLE", "llm.provider_unavailable") from None
        return MentorReply(content=result.content)

    return reply


async def ensure_mentor_chat(session: AsyncSession, user_id: str, locale: Locale) -> Chat:
    query = select(Chat).where(Chat.user_id == user_id, Chat.kind == "mentor")
    chat = await session.scalar(query)
    if chat is None:
        await session.execute(
            insert_with_conflict_handling(session, Chat)
            .values(user_id=user_id, kind="mentor", template_id="general", status="active")
            .on_conflict_do_nothing(
                index_elements=[Chat.user_id], index_where=Chat.kind == "mentor",
            )
        )
        chat = (await session.scalars(query)).one()
    existing_message = await session.scalar(owned_messages(chat).with_only_columns(Message.id).limit(1))
    if existing_message is None:
        answers = await summary(session, user_id)
        # A stable ID deduplicates concurrent provisioning without changing existing conversations.
        await session.execute(
            insert_with_conflict_handling(session, Message)
            .values(id=chat.id, chat_id=chat.id, user_id=user_id, role="assistant", content=greeting(locale, answers["tone"]))
            .on_conflict_do_nothing(index_elements=[Message.id])
        )
    return chat


def chat_view(chat: Chat, message_count: int = 0) -> dict:
    return {
        "id": chat.id,
        "name": chat.name,
        "template_id": chat.template_id,
        "subject_id": chat.subject_id,
        "status": chat.status,
        "message_count": message_count,
    }


async def list_chats(
    session: AsyncSession, user_id: str, locale: Locale, status: str | None, limit: int,
) -> dict:
    mentor = await ensure_mentor_chat(session, user_id, locale)
    query = select(Chat).where(Chat.user_id == user_id, Chat.kind == "custom")
    if status in {"active", "archived"}:
        query = query.where(Chat.status == status)
    rows = list((await session.scalars(
        query.order_by(Chat.created_at.desc(), Chat.id).limit(limit)
    )).all())
    counts: dict[str, int] = {}
    if rows:
        counts = {
            chat_id: int(count)
            for chat_id, count in (await session.execute(
                select(Message.chat_id, func.count(Message.id))
                .where(Message.user_id == user_id, Message.chat_id.in_([chat.id for chat in rows]))
                .group_by(Message.chat_id)
            )).all()
        }
    return {
        "mentor_chat": {"id": mentor.id, "name_key": "chat.mentor.name"},
        "chats": [chat_view(chat, counts.get(chat.id, 0)) for chat in rows],
    }


async def create_chat(
    session: AsyncSession, settings: Settings, user_id: str, name: str,
    template_id: str | None, subject_id: str | None = None,
) -> Chat:
    if template_id is not None and template_id not in L2_TEMPLATES:
        raise validation_error("common.error.validation")
    if subject_id is not None:
        owned_subject = await session.scalar(
            select(Subject.id).where(Subject.id == subject_id, Subject.user_id == user_id)
        )
        if owned_subject is None:
            raise validation_error("common.error.validation")
    clean_name = " ".join(name.split())
    if not clean_name or len(clean_name) > settings.chat_name_max:
        raise validation_error("common.error.validation")
    user = await session.get(User, user_id)
    if user is None:
        raise not_found()
    active = await session.scalar(
        select(func.count(Chat.id)).where(
            Chat.user_id == user_id, Chat.kind == "custom", Chat.status == "active",
        )
    )
    limit = getattr(settings, f"chat_active_limit_{user.plan}")
    if (active or 0) >= limit:
        raise ApiError(409, "CHAT_LIMIT_EXCEEDED", "chat.limit_exceeded")
    chat = Chat(
        user_id=user_id, name=clean_name, template_id=template_id or "general",
        subject_id=subject_id, kind="custom", status="active",
    )
    session.add(chat)
    await session.flush()
    return chat


async def rename_chat(
    session: AsyncSession, settings: Settings, user_id: str, chat_id: str, name: str,
) -> Chat:
    chat = await require_owned_chat(session, user_id, chat_id)
    if chat.kind == "mentor":
        raise ApiError(409, "MENTOR_RENAME_FORBIDDEN", "chat.mentor_rename_forbidden")
    clean_name = " ".join(name.split())
    if not clean_name or len(clean_name) > settings.chat_name_max:
        raise validation_error("common.error.validation")
    chat.name = clean_name
    await session.flush()
    return chat


async def archive_chat(session: AsyncSession, user_id: str, chat_id: str) -> Chat:
    chat = await require_owned_chat(session, user_id, chat_id)
    if chat.kind == "mentor":
        raise ApiError(409, "MENTOR_ARCHIVE_FORBIDDEN", "chat.mentor_archive_forbidden")
    chat.status = "archived"
    chat.archived_at = utcnow()
    await session.flush()
    return chat


async def delete_chat(session: AsyncSession, user_id: str, chat_id: str) -> None:
    chat = await require_owned_chat(session, user_id, chat_id)
    if chat.kind == "mentor":
        raise ApiError(409, "MENTOR_DELETE_FORBIDDEN", "chat.mentor_delete_forbidden")
    await session.execute(delete(Message).where(Message.chat_id == chat.id, Message.user_id == user_id))
    await session.delete(chat)
    await session.flush()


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
    settings: Settings, provider: MentorProvider | None, locale: Locale,
    gateway=None,
) -> tuple[Message, Message]:
    if chat.status != "active":
        raise ApiError(409, "CHAT_ARCHIVED_READONLY", "chat.archived_readonly")
    if len(content) > settings.chat_message_max_chars:
        raise ApiError(422, "CHAT_MESSAGE_TOO_LONG", "chat.message_too_long")
    action = screen_input(content)
    if action is not None:
        category = {"crisis": "self_harm", "refusal": "prompt_injection", "warning": "profanity"}[action]
        log_event(action, "input", category=category)
        user_message, assistant_message = await save_exchange(
            session, chat, content, local_reply(action, locale, settings.chat_crisis_contacts),
        )
        return user_message, assistant_message, None
    lowered = content.casefold()
    if any(marker in lowered for marker in DO_FOR_ME_MARKERS):
        user_message, assistant_message = await save_exchange(
            session, chat, content, TEXT[locale]["quality_policy"],
        )
        return user_message, assistant_message, None
    if any(marker in lowered for marker in PLAN_REQUEST_MARKERS):
        has_subjects, has_deadlines = await _plan_inputs(session, chat.user_id)
        if not has_subjects or not has_deadlines:
            user_message, assistant_message = await save_exchange(
                session, chat, content, TEXT[locale]["plan_questions"],
            )
            return user_message, assistant_message, None
    if provider is None:
        raise ApiError(502, "LLM_PROVIDER_UNAVAILABLE", "llm.provider_unavailable")

    profile = await session.get(StudentProfile, chat.user_id)
    answers = await summary(session, chat.user_id)
    rows = (await session.scalars(
        owned_messages(chat)
        .where(Message.id != chat.id)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(settings.chat_context_window * 3)
    )).all()
    ordered = list(reversed(rows))
    window = settings.chat_context_window
    older = ordered[:-window] if len(ordered) > window else []
    recent = ordered[-window:] if window else []
    summary_text = (
        await rag.summarize_history(session, settings, gateway, chat.id, chat.user_id, older)
        if older else None
    )
    fragments = await rag.search(session, settings, chat.user_id, content, gateway=gateway)
    personalization_row = await session.get(AgentPersonalization, chat.user_id)
    personalization = None
    if personalization_row is not None:
        personalization = "\n".join(
            part for part in (personalization_row.description, personalization_row.preferences) if part
        ) or None
    subject_name = None
    if chat.subject_id:
        subject_name = await session.scalar(
            select(Subject.name).where(
                Subject.id == chat.subject_id, Subject.user_id == chat.user_id,
            )
        )
    local_responses = {
        local_reply(action, language, settings.chat_crisis_contacts)
        for language in TEXT
        for action in ("crisis", "refusal", "warning")
    }
    context = MentorContext(
        student_type=profile.type_id if profile else None,
        goal=answers["goal"]["text"],
        interests=tuple(item["slug"] for item in answers["interests"]),
        study_time=answers["study_time"],
        study_status=answers["study_status"],
        tone=answers["tone"],
        history=tuple(
            MessageResponse.model_validate(row) for row in recent
            if (row.role == "user" and screen_input(row.content) is None)
            or (row.role == "assistant" and row.content not in local_responses)
        ),
        locale=locale,
        summary=summary_text,
        rag_fragments=tuple(fragments),
        topic=(
            chat.template_id
            if chat.template_id in L2_TEMPLATES and chat.template_id != "general"
            else select_topic(content)
        ),
        subject=subject_name,
        personalization=personalization,
    )
    try:
        reply = MentorReply.model_validate(await provider(context, content))
    except (TimeoutError, ValidationError):
        raise ApiError(502, "LLM_PROVIDER_UNAVAILABLE", "llm.provider_unavailable") from None

    scrubber = SecretScrubber((settings.gigachat_credentials.get_secret_value(),))
    reply_content = reply.content
    if not screen_output(reply_content, scrubber):
        log_event("refusal", "output", category="private_content")
        reply_content = local_reply("refusal", locale, settings.chat_crisis_contacts)
    user_message, assistant_message = await save_exchange(session, chat, content, reply_content)

    action_view = None
    if settings.agent_tools_enabled and gateway is not None and hasattr(gateway, "structured_complete"):
        tainted = any(fragment.get("tainted") for fragment in fragments)
        try:
            decision = await agent_tools.decide(
                gateway, settings, chat.user_id, content,
                {
                    "student_type": context.student_type,
                    "goal": context.goal,
                    "interests": list(context.interests),
                    "rag_documents": [fragment["document_name"] for fragment in fragments],
                },
                tainted,
            )
            if decision is not None:
                action_view = await agent_tools.execute(
                    session, settings, chat, decision,
                    tainted=tainted, message_id=assistant_message.id, gateway=gateway,
                )
        except Exception:
            action_view = None
    return user_message, assistant_message, action_view


async def save_exchange(
    session: AsyncSession, chat: Chat, content: str, reply: str,
) -> tuple[Message, Message]:
    now = utcnow()
    user_message = Message(
        chat_id=chat.id, user_id=chat.user_id, role="user", content=content, created_at=now,
    )
    assistant_message = Message(
        chat_id=chat.id, user_id=chat.user_id, role="assistant", content=reply,
        created_at=now + timedelta(microseconds=1),
    )
    session.add_all((user_message, assistant_message))
    await session.flush()
    return user_message, assistant_message
