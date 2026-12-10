from __future__ import annotations

import asyncio
import logging
from datetime import timedelta
from pathlib import Path

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..config import Settings
from ..db import set_database_owner
from ..document_files import FORMATS, TEXT_LIMIT, document_path, publish_job, read_result
from ..document_models import DocumentReservation, StoredDocument
from ..errors import ApiError, not_found
from ..models import StorageNode, new_id, utcnow
from ..security import normalize_display_name
from .storage import _assert_node_count, _validate_parent

logger = logging.getLogger(__name__)
PENDING = {"uploaded", "scanning", "parsing"}


async def lock_owner(session: AsyncSession, user_id: str) -> None:
    users = User.__table__
    await session.execute(update(users).where(users.c.id == user_id).values(updated_at=users.c.updated_at))


async def quota(session: AsyncSession, settings: Settings, user_id: str, plan: str) -> dict:
    limit = {
        "free": settings.storage_quota_free,
        "plus": settings.storage_quota_plus,
        "pro": settings.storage_quota_pro,
    }[plan]
    used = await session.scalar(
        select(func.coalesce(func.sum(StoredDocument.size_bytes), 0))
        .join(StorageNode, (StorageNode.id == StoredDocument.node_id) & (StorageNode.user_id == user_id))
        .where(StoredDocument.user_id == user_id, StorageNode.deleted_at.is_(None))
    )
    reserved = await session.scalar(
        select(func.coalesce(func.sum(DocumentReservation.size_bytes), 0))
        .where(DocumentReservation.user_id == user_id, DocumentReservation.expires_at > utcnow())
    )
    return {
        "plan": plan, "limit_bytes": limit, "used_bytes": used, "reserved_bytes": reserved,
        "upload_allowed": used + reserved < limit,
    }


async def reserve(sessionmaker, settings: Settings, user: User, size: int) -> str:
    reservation = DocumentReservation(
        id=new_id(), user_id=user.id, size_bytes=size, expires_at=utcnow() + timedelta(minutes=5),
    )
    async with sessionmaker.begin() as session:
        await set_database_owner(session, user.id)
        await lock_owner(session, user.id)
        current = await quota(session, settings, user.id, user.plan)
        if current["used_bytes"] + current["reserved_bytes"] + size > current["limit_bytes"]:
            raise ApiError(413, "QUOTA_EXCEEDED", "storage.quota_exceeded")
        session.add(reservation)
    return reservation.id


async def release(sessionmaker, user_id: str, document_id: str) -> bool:
    async with sessionmaker.begin() as session:
        await set_database_owner(session, user_id)
        removed = await session.scalar(delete(DocumentReservation).where(
            DocumentReservation.id == document_id, DocumentReservation.user_id == user_id,
        ).returning(DocumentReservation.id))
        return removed is not None


async def create_document(
    sessionmaker, settings: Settings, user_id: str, document_id: str, name: str,
    parent_id: str | None, document_type: str, extension: str, media_type: str, checksum: str,
) -> StoredDocument:
    async with sessionmaker.begin() as session:
        await set_database_owner(session, user_id)
        await lock_owner(session, user_id)
        reservation = await session.scalar(select(DocumentReservation).where(
            DocumentReservation.id == document_id, DocumentReservation.user_id == user_id,
            DocumentReservation.expires_at > utcnow(),
        ))
        if reservation is None:
            raise ApiError(409, "UPLOAD_EXPIRED", "storage.upload_expired")
        await _validate_parent(session, settings, user_id, parent_id)
        await _assert_node_count(session, settings, user_id)
        node = StorageNode(
            id=new_id(), user_id=user_id, parent_id=parent_id, kind="document",
            display_name=normalize_display_name(name, settings.storage_node_name_max),
        )
        session.add(node)
        await session.flush()
        document = StoredDocument(
            id=document_id, node_id=node.id, user_id=user_id, document_type=document_type,
            extension=extension, media_type=media_type, size_bytes=reservation.size_bytes,
            checksum=checksum, status="uploaded",
        )
        session.add(document)
        await session.delete(reservation)
    return document


async def owned_document(session: AsyncSession, user_id: str, document_id: str):
    query = (
        select(StoredDocument, StorageNode).join(StorageNode, StorageNode.id == StoredDocument.node_id)
        .where(
            StoredDocument.id == document_id, StoredDocument.user_id == user_id,
            StorageNode.user_id == user_id, StorageNode.deleted_at.is_(None),
        )
    )
    row = (await session.execute(query)).one_or_none()
    if row is None:
        raise not_found("storage.not_found")
    return row


def forget_files(root: Path, document_id: str, *, original: bool = False) -> None:
    if original:
        document_path(root, "objects", document_id, "bin").unlink(missing_ok=True)
    for extension in FORMATS:
        document_path(root, "incoming", document_id, extension).unlink(missing_ok=True)
    for suffix in ("json", "phase"):
        document_path(root, "results", document_id, suffix).unlink(missing_ok=True)


async def apply_result(document: StoredDocument, path: Path) -> bool:
    try:
        payload = await asyncio.to_thread(read_result, path)
    except FileNotFoundError:
        return False
    except (OSError, ValueError):
        payload = {}
    text = payload.get("text")
    if payload.get("status") == "ready" and isinstance(text, str) and len(text) <= TEXT_LIMIT:
        document.status = "ready"
        document.extracted_text = text
    elif payload.get("status") == "quarantined":
        document.status = "quarantined"
        document.failure_code = "DOCUMENT_QUARANTINED"
    else:
        document.status = "failed"
        document.failure_code = "DOCUMENT_PROCESSING_FAILED"
    return True


async def prepare_pending(sessionmaker, root: Path, user_id: str) -> None:
    completed = []
    async with sessionmaker.begin() as session:
        await set_database_owner(session, user_id)
        query = (
            select(StoredDocument)
            .join(StorageNode, StorageNode.id == StoredDocument.node_id)
            .where(StoredDocument.user_id == user_id, StorageNode.user_id == user_id,
                   StoredDocument.status.in_(PENDING), StorageNode.deleted_at.is_(None))
            .order_by(StoredDocument.created_at)
            .limit(50)
        )
        for document in await session.scalars(query):
            queued = document_path(root, "incoming", document.id, document.extension)
            result = document_path(root, "results", document.id, "json")
            phase = document_path(root, "results", document.id, "phase")
            if await apply_result(document, result):
                completed.append(document.id)
                continue
            if not queued.exists() and not result.exists():
                try:
                    await asyncio.to_thread(publish_job, root, document.id, document.extension)
                except FileNotFoundError:
                    document.status = "failed"
                    document.failure_code = "DOCUMENT_PROCESSING_FAILED"
            if phase.exists():
                try:
                    state = (await asyncio.to_thread(read_result, phase)).get("status")
                except (OSError, ValueError):
                    continue
                if state in ("scanning", "parsing"):
                    await session.execute(update(StoredDocument).where(
                        StoredDocument.id == document.id, StoredDocument.user_id == user_id,
                        StoredDocument.status.in_(PENDING),
                    ).values(status=state))
    for document_id in completed:
        await asyncio.to_thread(forget_files, root, document_id)


async def cleanup_deleted(sessionmaker, root: Path, user_id: str) -> None:
    async with sessionmaker.begin() as session:
        await set_database_owner(session, user_id)
        now = utcnow()
        expired = (await session.scalars(
            select(DocumentReservation.id).where(DocumentReservation.user_id == user_id,
                                                  DocumentReservation.expires_at <= now).limit(50)
        )).all()
        for document_id in expired:
            await session.execute(delete(DocumentReservation).where(
                DocumentReservation.id == document_id, DocumentReservation.user_id == user_id,
            ))
            await asyncio.to_thread(forget_files, root, document_id, original=True)
        query = (
            select(StoredDocument).join(StorageNode, StorageNode.id == StoredDocument.node_id)
            .where(StoredDocument.user_id == user_id, StorageNode.user_id == user_id,
                   StorageNode.deleted_at.is_not(None)).limit(50)
        )
        for document in await session.scalars(query):
            await asyncio.to_thread(forget_files, root, document.id, original=True)
            await session.delete(document)


async def maintain_documents(sessionmaker, root: Path) -> None:
    cursor = ""
    while True:
        try:
            async with sessionmaker() as session:
                owners = (await session.scalars(
                    select(User.id).where(User.id > cursor).order_by(User.id).limit(50)
                )).all()
            for owner in owners:
                cursor = owner
                await prepare_pending(sessionmaker, root, owner)
                await cleanup_deleted(sessionmaker, root, owner)
            if len(owners) < 50:
                cursor = ""
        except (OSError, ValueError, SQLAlchemyError):
            logger.warning("storage.document_maintenance_failed")
        await asyncio.sleep(0.5)
