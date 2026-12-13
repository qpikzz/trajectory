from __future__ import annotations

import asyncio
import logging
from datetime import timedelta
from pathlib import Path

from sqlalchemy import delete, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..config import Settings
from ..db import insert_with_conflict_handling, set_database_owner
from ..document_files import FORMATS, TEXT_LIMIT, document_path, publish_job, read_result
from ..document_models import DocumentReservation, StoredDocument
from ..errors import ApiError, not_found
from ..models import StorageNode, new_id, utcnow
from ..security import normalize_display_name
from ..storage_models import DocumentChunk
from .storage import _assert_node_count, _validate_parent, lock_owner as lock_owner
from .storage_quota import current_quota, quota as quota, require_writable

logger = logging.getLogger(__name__)
PENDING = {"uploaded", "scanning", "parsing"}


async def reserve(sessionmaker, settings: Settings, user: User, size: int) -> str:
    reservation = DocumentReservation(
        id=new_id(), user_id=user.id, size_bytes=size, expires_at=utcnow() + timedelta(minutes=5),
    )
    async with sessionmaker.begin() as session:
        await set_database_owner(session, user.id)
        await lock_owner(session, user.id)
        current = await current_quota(session, settings, user.id)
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
        ).with_for_update())
        if reservation is None:
            raise ApiError(409, "UPLOAD_EXPIRED", "storage.upload_expired")
        current = await current_quota(session, settings, user_id)
        if current["used_bytes"] + current["reserved_bytes"] > current["limit_bytes"]:
            raise ApiError(413, "QUOTA_EXCEEDED", "storage.quota_exceeded")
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
            StoredDocument.deleted_at.is_(None),
            StorageNode.user_id == user_id, StorageNode.deleted_at.is_(None),
        )
    )
    row = (await session.execute(query)).one_or_none()
    if row is None:
        raise not_found("storage.not_found")
    return row


async def set_indexing(session: AsyncSession, settings: Settings, owner: str, document_id: str, enabled: bool) -> dict:
    await lock_owner(session, owner)
    document, _ = await owned_document(session, owner, document_id)
    await require_writable(session, settings, owner)
    if enabled and document.status != "ready":
        raise ApiError(409, "DOCUMENT_NOT_READY", "storage.document_not_ready")
    if document.indexed != enabled:
        await session.execute(delete(DocumentChunk).where(
            DocumentChunk.document_id == document.id, DocumentChunk.user_id == owner,
        ))
        if enabled and document.extracted_text:
            length = settings.storage_chunk_target_tokens * 4
            stride = length - min(settings.storage_chunk_overlap_tokens * 4, length // 2)
            chunks = []
            for ordinal, start in enumerate(range(0, len(document.extracted_text), stride)):
                section = document.extracted_text[start:start + length]
                chunks.append({"id": new_id(), "document_id": document.id, "user_id": owner,
                               "ordinal": ordinal, "content": section, "tainted": True})
                if start + length >= len(document.extracted_text):
                    break
            await session.execute(insert_with_conflict_handling(session, DocumentChunk), chunks)
        document.indexed = enabled
    return {"indexed": enabled, "indexing_state": "lexical_ready" if enabled else "disabled"}


async def chunk_source(session: AsyncSession, owner: str, document_id: str, after: int, limit: int) -> dict:
    document, _ = await owned_document(session, owner, document_id)
    if document.status != "ready" or not document.indexed:
        return {"chunks": [], "next_cursor": None}
    rows = (await session.scalars(
        select(DocumentChunk).join(StoredDocument, (StoredDocument.id == DocumentChunk.document_id)
                                  & (StoredDocument.user_id == DocumentChunk.user_id))
        .join(StorageNode, (StorageNode.id == StoredDocument.node_id) & (StorageNode.user_id == owner))
        .where(
            DocumentChunk.user_id == owner, DocumentChunk.document_id == document.id,
            DocumentChunk.ordinal > after, StoredDocument.indexed.is_(True),
            StoredDocument.status == "ready", StoredDocument.deleted_at.is_(None),
            StorageNode.deleted_at.is_(None),
        ).order_by(DocumentChunk.ordinal).limit(limit + 1),
    )).all()
    return {
        "chunks": [{"id": row.id, "document_id": row.document_id, "ordinal": row.ordinal,
                    "content": row.content, "tainted": row.tainted} for row in rows[:limit]],
        "next_cursor": rows[limit - 1].ordinal if len(rows) > limit else None,
    }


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
                   StoredDocument.status.in_(PENDING), StoredDocument.deleted_at.is_(None),
                   StorageNode.deleted_at.is_(None))
            .order_by(StoredDocument.created_at)
            .limit(50)
        )
        if (await session.scalar(query.with_only_columns(StoredDocument.id).limit(1))) is None:
            return
        await lock_owner(session, user_id)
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
        candidates = select(DocumentReservation.id).where(
            DocumentReservation.user_id == user_id, DocumentReservation.expires_at <= now,
        ).limit(50)
        candidate_ids = (await session.scalars(candidates)).all()
        expired = []
        if candidate_ids:
            expired = (await session.scalars(delete(DocumentReservation).where(
                DocumentReservation.id.in_(candidate_ids), DocumentReservation.user_id == user_id,
                DocumentReservation.expires_at <= now,
            ).returning(DocumentReservation.id))).all()
        query = (
            select(StoredDocument).join(StorageNode, StorageNode.id == StoredDocument.node_id)
            .where(StoredDocument.user_id == user_id, StorageNode.user_id == user_id,
                   StorageNode.deleted_at.is_not(None)).limit(50)
        )
        for document in await session.scalars(query):
            await asyncio.to_thread(forget_files, root, document.id, original=True)
            await session.delete(document)
    for document_id in expired:
        await asyncio.to_thread(forget_files, root, document_id, original=True)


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
