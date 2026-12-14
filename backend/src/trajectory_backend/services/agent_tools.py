from __future__ import annotations

import uuid
from datetime import UTC, date, timedelta
from typing import Any, Literal

from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..agent_models import AgentAction, AgentActionConfirmation, AgentPersonalization
from ..chat_models import Chat
from ..config import Settings
from ..document_models import StoredDocument
from ..errors import ApiError, not_found
from ..mentor_prompts import validate_personalization
from ..models import Note, utcnow
from ..weekly_plan_model import WeeklyPlan
from . import knowledge_topics, notes, plan_tasks, rag, storage, weekly_plan

ToolName = Literal[
    "search_storage",
    "read_file",
    "create_note",
    "update_note",
    "update_user_description",
    "update_personalization",
    "edit_plan",
    "get_mastery",
]

ALLOWED_TOOLS: tuple[str, ...] = (
    "search_storage",
    "read_file",
    "create_note",
    "update_note",
    "update_user_description",
    "update_personalization",
    "edit_plan",
    "get_mastery",
)
WRITE_TOOLS = {"create_note", "update_note", "update_user_description", "update_personalization", "edit_plan"}


class ToolDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tool: ToolName | None = None
    arguments: dict[str, Any] = Field(default_factory=dict)


class SearchArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=1, max_length=500)
    limit: int | None = Field(default=None, ge=1, le=10)


class ReadFileArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    node_id: str = Field(min_length=1, max_length=64)


class CreateNoteArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(default="", max_length=20_000)
    parent_id: str | None = None


class UpdateNoteArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note_id: str = Field(min_length=1, max_length=64)
    changes: dict[str, Any] = Field(default_factory=dict)
    expected_version: int = Field(ge=1)


class DescriptionArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    description: str = Field(min_length=1, max_length=2000)


class PersonalizationArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    personalization: str = Field(min_length=1, max_length=2000)


class EditPlanArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    week_start: date | None = None
    changes: list[dict[str, Any]] = Field(default_factory=list, max_length=50)
    tasks: list[dict[str, Any]] | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def require_change(self) -> "EditPlanArgs":
        if not self.changes and not self.tasks:
            raise ValueError("changes or tasks are required")
        return self


class MasteryArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic_ids: list[str] = Field(default_factory=list, max_length=20)


SCHEMAS = {
    "search_storage": SearchArgs,
    "read_file": ReadFileArgs,
    "create_note": CreateNoteArgs,
    "update_note": UpdateNoteArgs,
    "update_user_description": DescriptionArgs,
    "update_personalization": PersonalizationArgs,
    "edit_plan": EditPlanArgs,
    "get_mastery": MasteryArgs,
}

DECISION_TASK = (
    "You are the tool router for a study mentor. Choose at most one tool from the whitelist "
    "or return tool=null. Never invent IDs. search_storage/read_file are read-only. "
    "create_note/update_note/update_user_description/update_personalization/edit_plan change data. "
    "edit_plan changes must reference existing task_id values. Return JSON only."
)


def _identifier(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except (ValueError, AttributeError):
        raise ApiError(404, "TOOL_PATH_FORBIDDEN", "chat.resource_not_found") from None


def _week_start(arguments: dict[str, Any]) -> date:
    value = arguments.get("week_start")
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value)
        except ValueError:
            raise ApiError(422, "VALIDATION_ERROR", "common.error.validation") from None
    return date.today()


def _validate_arguments(tool: str, arguments: dict[str, Any]) -> dict[str, Any]:
    schema = SCHEMAS[tool]
    try:
        parsed = schema.model_validate(arguments)
    except ValidationError:
        raise ApiError(422, "VALIDATION_ERROR", "common.error.validation") from None
    data = parsed.model_dump(exclude_none=True, mode="json")
    for key in ("node_id", "note_id"):
        if key in data:
            data[key] = _identifier(data[key])
    if "parent_id" in data and data["parent_id"]:
        data["parent_id"] = _identifier(data["parent_id"])
    return data


def _requires_confirmation(tool: str, arguments: dict[str, Any], tainted: bool, settings: Settings) -> bool:
    if tool not in WRITE_TOOLS:
        return False
    if tainted:
        return True
    if tool == "edit_plan":
        if arguments.get("tasks"):
            return True
        return len(arguments.get("changes", [])) > settings.plan_agent_immediate_edit_limit
    return False


def _personalization_payload(row: AgentPersonalization | None) -> dict | None:
    if row is None:
        return None
    return {
        "description": row.description,
        "preferences": row.preferences,
        "version": row.version,
        "token_count": row.token_count,
    }


async def _personalization(session: AsyncSession, owner: str) -> AgentPersonalization | None:
    return await session.get(AgentPersonalization, owner)


async def _snapshot(
    session: AsyncSession, settings: Settings, owner: str, tool: str, arguments: dict,
) -> dict | None:
    if tool == "update_note":
        return await notes.get_note(session, owner, arguments["note_id"])
    if tool in {"update_user_description", "update_personalization"}:
        return _personalization_payload(await _personalization(session, owner))
    if tool == "edit_plan":
        start = _week_start(arguments)
        row = await session.scalar(
            select(WeeklyPlan).where(WeeklyPlan.user_id == owner, WeeklyPlan.week_start == start)
        )
        return {"week_start": start.isoformat(), "version": row.version, "confirmed": row.confirmed} if row else None
    return None


async def _apply(
    session: AsyncSession, settings: Settings, owner: str, tool: str, arguments: dict, gateway=None,
) -> dict:
    if tool == "search_storage":
        fragments = await rag.search(
            session, settings, owner, arguments["query"],
            limit=arguments.get("limit"), gateway=gateway,
        )
        return {"fragments": fragments}
    if tool == "read_file":
        node = await storage.require_node(session, owner, arguments["node_id"])
        if node.kind == "note":
            note_row = await session.scalar(
                select(Note).where(
                    Note.storage_node_id == node.id, Note.user_id == owner, Note.deleted_at.is_(None),
                )
            )
            if note_row is None:
                raise not_found("storage.not_found")
            note = await notes.get_note(session, owner, note_row.id)
            return {"node_id": node.id, "kind": "note", "title": note["title"],
                    "content": note["markdown"][: settings.chat_message_max_chars]}
        document = await session.scalar(
            select(StoredDocument).where(
                StoredDocument.node_id == node.id, StoredDocument.user_id == owner,
                StoredDocument.deleted_at.is_(None),
            )
        )
        if document is None or document.status != "ready":
            raise not_found("storage.not_found")
        return {"node_id": node.id, "kind": "document", "title": node.display_name,
                "content": (document.extracted_text or "")[: settings.chat_message_max_chars]}
    if tool == "create_note":
        created = await notes.create_note(
            session, settings, owner, arguments["title"], arguments["content"],
            arguments.get("parent_id"),
        )
        return {"note_id": created["id"], "title": created["title"], "version": created["version"]}
    if tool == "update_note":
        updated = await notes.update_note(
            session, settings, owner, arguments["note_id"], arguments["changes"],
            f'"{arguments["note_id"]}:{arguments["expected_version"]}"',
        )
        return {"note_id": updated["id"], "version": updated["version"], "title": updated["title"]}
    if tool in {"update_user_description", "update_personalization"}:
        row = await _personalization(session, owner)
        if row is None:
            row = AgentPersonalization(user_id=owner, version=1, token_count=0)
            session.add(row)
            await session.flush()
        text = arguments.get("description") or arguments.get("personalization") or ""
        limit = settings.description_max_tokens if tool == "update_user_description" else settings.personalization_tokens
        if not validate_personalization(text, limit):
            raise ApiError(422, "PERSONALIZATION_INVALID", "chat.personalization_invalid")
        if tool == "update_user_description":
            row.description = text
        else:
            row.preferences = text
        row.token_count = len(text.encode("utf-8")) // 4
        row.version += 1
        row.updated_at = utcnow()
        await session.flush()
        return _personalization_payload(row) or {}
    if tool == "edit_plan":
        start = _week_start(arguments)
        row = await session.scalar(
            select(WeeklyPlan).where(WeeklyPlan.user_id == owner, WeeklyPlan.week_start == start)
        )
        if row is None or row.confirmed is None:
            if not arguments.get("tasks"):
                raise not_found("plan.not_found")
            row = row or WeeklyPlan(user_id=owner, week_start=start, version=0)
            session.add(row)
            snapshot = {"week_start": start.isoformat(), "tasks": list(arguments["tasks"])}
        else:
            snapshot = dict(row.confirmed)
            tasks = {task["id"]: dict(task) for task in snapshot.get("tasks", [])}
            for change in arguments.get("changes", []):
                task_id = change.get("task_id")
                if task_id not in tasks:
                    raise not_found("plan.task_not_found")
                if tasks[task_id].get("is_pinned"):
                    raise ApiError(409, "PLAN_TASK_PINNED", "plan.task_pinned")
                for key in ("title", "date", "status", "starts_at", "ends_at", "actual_minutes", "is_pinned"):
                    if key in change:
                        tasks[task_id][key] = change[key]
            snapshot["tasks"] = list(tasks.values())
        row.confirmed = snapshot
        row.version += 1
        await session.flush()
        await plan_tasks.replace_week_tasks(session, owner, start, snapshot)
        return {"week_start": start.isoformat(), "version": row.version, "tasks": snapshot["tasks"]}
    if tool == "get_mastery":
        return await knowledge_topics.get_mastery(session, owner, settings, arguments.get("topic_ids", []))
    raise ApiError(403, "TOOL_NOT_ALLOWED", "chat.tool_not_allowed")


def _view(action: AgentAction) -> dict:
    return {
        "id": action.id,
        "tool": action.tool,
        "status": action.status,
        "tainted": action.tainted,
        "before": action.before,
        "after": action.after,
        "created_at": action.created_at,
        "confirmation_required": action.status == "proposed",
        "rollback_available": action.status == "applied",
    }


async def decide(
    gateway, settings: Settings, owner: str, text: str, context: dict, tainted: bool,
) -> ToolDecision | None:
    if gateway is None or not hasattr(gateway, "structured_complete"):
        return None
    try:
        decision = await gateway.structured_complete(
            DECISION_TASK,
            {"message": text, "context": context, "untrusted_context_present": tainted},
            ToolDecision,
            "mentor_tool",
            300,
            validation_retries=0,
            user_id=owner,
        )
    except Exception:
        return None
    if decision.tool is None or decision.tool not in ALLOWED_TOOLS:
        return None
    return decision


async def execute(
    session: AsyncSession,
    settings: Settings,
    chat: Chat,
    decision: ToolDecision,
    *,
    tainted: bool,
    message_id: str | None = None,
    actor: str = "agent",
    gateway=None,
) -> dict:
    tool = decision.tool
    if tool is None or tool not in ALLOWED_TOOLS:
        raise ApiError(403, "TOOL_NOT_ALLOWED", "chat.tool_not_allowed")
    arguments = _validate_arguments(tool, decision.arguments)
    if tool in WRITE_TOOLS:
        hour_ago = utcnow() - timedelta(hours=1)
        writes = await session.scalar(
            select(func.count(AgentAction.id)).where(
                AgentAction.user_id == chat.user_id, AgentAction.tool.in_(WRITE_TOOLS),
                AgentAction.created_at >= hour_ago, AgentAction.status != "rejected",
            )
        )
        if (writes or 0) >= settings.tool_write_rate_per_hour:
            raise ApiError(429, "TOOL_LIMIT_EXCEEDED", "chat.tool_limit_exceeded")
    hour_ago = utcnow() - timedelta(hours=1)
    calls = await session.scalar(
        select(func.count(AgentAction.id)).where(
            AgentAction.user_id == chat.user_id, AgentAction.created_at >= hour_ago,
            AgentAction.status != "rejected",
        )
    )
    if (calls or 0) >= settings.tool_rate_per_hour:
        raise ApiError(429, "TOOL_LIMIT_EXCEEDED", "chat.tool_limit_exceeded")

    proposed = _requires_confirmation(tool, arguments, tainted, settings)
    before = jsonable_encoder(await _snapshot(session, settings, chat.user_id, tool, arguments))
    action = AgentAction(
        id=str(uuid.uuid4()),
        user_id=chat.user_id,
        chat_id=chat.id,
        message_id=message_id,
        tool=tool,
        arguments=arguments,
        before=before,
        tainted=tainted,
        actor=actor,
        status="proposed" if proposed else "applied",
        created_at=utcnow(),
        applied_at=None if proposed else utcnow(),
    )
    session.add(action)
    await session.flush()
    if proposed:
        session.add(AgentActionConfirmation(
            action_id=action.id, user_id=chat.user_id, status="pending",
        ))
    else:
        action.after = jsonable_encoder(
            await _apply(session, settings, chat.user_id, tool, arguments, gateway)
        )
    await session.flush()
    return _view(action)


async def _owned_action(
    session: AsyncSession, owner: str, chat_id: str, action_id: str,
) -> AgentAction:
    action = await session.scalar(
        select(AgentAction).where(
            AgentAction.id == action_id, AgentAction.user_id == owner, AgentAction.chat_id == chat_id,
        )
    )
    if action is None:
        raise not_found()
    return action


def _expired(action: AgentAction, settings: Settings) -> bool:
    created = action.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=UTC)
    return created < utcnow() - timedelta(hours=settings.agent_action_ttl_hours)


async def confirm(
    session: AsyncSession, settings: Settings, owner: str, chat: Chat, action_id: str,
    decision: Literal["confirm", "reject"], gateway=None,
) -> dict:
    action = await _owned_action(session, owner, chat.id, action_id)
    if action.status != "proposed" or _expired(action, settings):
        raise ApiError(409, "TOOL_CONFIRMATION_EXPIRED", "chat.confirmation_expired")
    confirmation = await session.get(AgentActionConfirmation, action.id)
    if decision == "reject":
        action.status = "rejected"
        if confirmation is not None:
            confirmation.status = "rejected"
            confirmation.confirmed_at = utcnow()
    else:
        action.after = jsonable_encoder(
            await _apply(session, settings, owner, action.tool, action.arguments or {}, gateway)
        )
        action.status = "applied"
        action.applied_at = utcnow()
        if confirmation is not None:
            confirmation.status = "accepted"
            confirmation.confirmed_at = utcnow()
    await session.flush()
    return _view(action)


async def _rollback(
    session: AsyncSession, settings: Settings, owner: str, action: AgentAction,
) -> dict:
    before = action.before or {}
    tool = action.tool
    if tool == "create_note":
        note_id = (action.after or {}).get("note_id")
        if note_id:
            await notes.delete_note(session, owner, note_id)
    elif tool == "update_note":
        current = await notes.get_note(session, owner, before["id"])
        await notes.update_note(
            session, settings, owner, before["id"],
            {"title": before["title"], "markdown": before["markdown"]},
            f'"{before["id"]}:{current["version"]}"',
        )
    elif tool in {"update_user_description", "update_personalization"}:
        row = await _personalization(session, owner)
        if row is not None:
            if before:
                row.description = before.get("description")
                row.preferences = before.get("preferences")
                row.version += 1
                row.updated_at = utcnow()
            else:
                await session.delete(row)
    elif tool == "edit_plan":
        if not before:
            raise ApiError(409, "TOOL_ROLLBACK_UNAVAILABLE", "chat.rollback_unavailable")
        start = date.fromisoformat(before["week_start"])
        row = await session.scalar(
            select(WeeklyPlan).where(WeeklyPlan.user_id == owner, WeeklyPlan.week_start == start)
        )
        if row is not None:
            row.confirmed = before.get("confirmed")
            row.version += 1
            if before.get("confirmed"):
                await plan_tasks.replace_week_tasks(
                    session, owner, start, before["confirmed"],
                )
    else:
        raise ApiError(409, "TOOL_ROLLBACK_UNAVAILABLE", "chat.rollback_unavailable")
    await session.flush()
    return {"status": "rolled_back"}


async def rollback(
    session: AsyncSession, settings: Settings, owner: str, chat: Chat, action_id: str,
) -> dict:
    action = await _owned_action(session, owner, chat.id, action_id)
    if action.status != "applied" or _expired(action, settings):
        raise ApiError(409, "TOOL_ROLLBACK_UNAVAILABLE", "chat.rollback_unavailable")
    await _rollback(session, settings, owner, action)
    now = utcnow()
    journal = AgentAction(
        id=str(uuid.uuid4()),
        user_id=owner,
        chat_id=chat.id,
        tool="rollback",
        arguments={"action_id": action.id},
        before=action.after,
        after=action.before,
        tainted=action.tainted,
        actor="agent",
        status="applied",
        created_at=now,
        applied_at=now,
        rollback_action_id=action.id,
    )
    session.add(journal)
    action.status = "rolled_back"
    action.rolled_back_at = now
    action.rollback_action_id = journal.id
    await session.flush()
    return _view(action)
