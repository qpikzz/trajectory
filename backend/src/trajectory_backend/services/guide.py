from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..chat_models import Chat, Message
from ..db import insert_with_conflict_handling
from ..guide_models import GuideProgress, GuideStepEvent
from ..models import Note, utcnow

VERSION = "tour-v1"
ROUTES = {
    "/plan": ("plan",),
    "/schedule": ("schedule",),
    "/storage": ("storage",),
    "/notes": ("notes",),
    "/progress": ("progress",),
    "/settings": ("settings", "open_settings"),
    "/profile": ("open_profile",),
}
TOUR_STEPS = ("mentor_chat", "first_message", "plan", "schedule", "storage", "notes", "progress", "settings")
ACTION_STEPS = ("create_note", "open_profile", "open_settings", "shop_purchase")


async def progress(session: AsyncSession, user_id: str) -> GuideProgress | None:
    return await session.get(GuideProgress, (user_id, VERSION))


async def start(session: AsyncSession, user_id: str) -> GuideProgress:
    statement = insert_with_conflict_handling(session, GuideProgress).values(
        user_id=user_id, guide_version=VERSION, started_at=utcnow(),
    )
    await session.execute(statement.on_conflict_do_nothing())
    return await progress(session, user_id)


async def record(session: AsyncSession, row: GuideProgress, step: str, source: str, kind: str) -> None:
    statement = insert_with_conflict_handling(session, GuideStepEvent).values(
        user_id=row.user_id, guide_version=VERSION, step_id=step,
        source_event_id=source, evidence_type=kind, created_at=utcnow(),
    )
    result = await session.execute(statement.on_conflict_do_nothing().returning(GuideStepEvent.step_id))
    if result.scalar_one_or_none() is not None:
        row.last_step_id = step


async def events(session: AsyncSession, user_id: str) -> dict:
    rows = await session.scalars(select(GuideStepEvent).where(
        GuideStepEvent.user_id == user_id, GuideStepEvent.guide_version == VERSION,
    ))
    return {event.step_id: event.created_at for event in rows}


async def state(session: AsyncSession, row: GuideProgress | None, user_id: str) -> dict:
    confirmed = await events(session, user_id) if row else {}
    tour_completed = all(step in confirmed for step in TOUR_STEPS)
    status = "not_started"
    if row:
        if tour_completed and row.completed_at is None:
            row.completed_at = utcnow()
        if row.skipped_at:
            status = "skipped"
        elif row.completed_at:
            status = "completed"
        else:
            status = "in_progress"
    return {
        "guide_version": VERSION,
        "phase": "actions" if tour_completed else "tour",
        "status": status,
        "dismissed": bool(row and row.dismissed_at),
        "last_step_id": row.last_step_id if row else None,
        "steps": [
            {
                "step_id": step,
                "kind": "tour" if step in TOUR_STEPS else "action",
                "status": "confirmed" if step in confirmed else "pending",
                "confirmed_at": confirmed.get(step),
                "reward_status": "not_eligible",
            }
            for step in (*TOUR_STEPS, *ACTION_STEPS)
        ],
    }


async def sync_domain_evidence(session: AsyncSession, row: GuideProgress) -> None:
    if row.skipped_at or row.dismissed_at:
        return
    confirmed = await events(session, row.user_id)
    if "mentor_chat" not in confirmed or "first_message" not in confirmed:
        chat_id = await session.scalar(select(Chat.id).where(Chat.user_id == row.user_id, Chat.kind == "mentor"))
        if chat_id and "mentor_chat" not in confirmed:
            await record(session, row, "mentor_chat", chat_id, "mentor_chat")
        if chat_id and "first_message" not in confirmed:
            message_id = await session.scalar(select(Message.id).where(
                Message.user_id == row.user_id, Message.chat_id == chat_id, Message.role == "user",
            ).order_by(Message.created_at, Message.id).limit(1))
            if message_id:
                await record(session, row, "first_message", message_id, "message")
    if "create_note" not in confirmed:
        note_id = await session.scalar(select(Note.id).where(
            Note.user_id == row.user_id, Note.deleted_at.is_(None),
        ).order_by(Note.created_at, Note.id).limit(1))
        if note_id:
            await record(session, row, "create_note", note_id, "note")
