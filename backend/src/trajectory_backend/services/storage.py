from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import case, delete, func, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..config import Settings
from ..document_models import StoredDocument
from ..errors import ApiError, not_found, validation_error
from ..models import Note, NoteLink, NoteVersion, StorageNode
from ..schedule_models import Subject
from ..security import normalize_display_name
from ..storage_models import DocumentChunk, SystemFile
from . import system_files
from .storage_quota import require_writable

SYSTEM_NAME_KEY = "storage.system.name"


async def lock_owner(session: AsyncSession, user_id: str) -> None:
    users = User.__table__
    await session.execute(update(users).where(users.c.id == user_id).values(updated_at=users.c.updated_at))


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def system_node_id(user_id: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"trajectory:system:{user_id}"))


def node_summary(node: StorageNode, document: StoredDocument | None = None, note_id: str | None = None) -> dict:
    return {
        "id": node.id,
        "parent_id": node.parent_id,
        "kind": node.kind,
        "name": node.display_name,
        "name_key": None,
        "icon": node.icon,
        "status": document.status if document else None,
        "size_bytes": document.size_bytes if document else 0,
        "is_system": False,
        "tags": list(node.tags or []),
        "subject_ids": list(node.subject_ids or []),
        **({"document_id": document.id, "indexed": document.indexed} if document else {}),
        **({"note_id": note_id} if note_id else {}),
        "version": node.version,
    }


def system_summary(user_id: str) -> dict:
    return {
        "id": system_node_id(user_id),
        "parent_id": None,
        "kind": "folder",
        "name": None,
        "name_key": SYSTEM_NAME_KEY,
        "icon": None,
        "status": None,
        "size_bytes": 0,
        "is_system": True,
        "tags": [],
        "subject_ids": [],
        "version": 1,
    }


async def require_mutable_node(session: AsyncSession, user_id: str, node_id: str) -> None:
    if node_id == system_node_id(user_id) or await session.scalar(select(SystemFile.id).where(
        SystemFile.user_id == user_id, SystemFile.id == node_id,
    ).limit(1)):
        raise ApiError(409, "SYSTEM_NODE_READONLY", "storage.system_readonly")


async def get_node(session: AsyncSession, user_id: str, node_id: str) -> StorageNode | None:
    result = await session.execute(
        select(StorageNode).where(
            StorageNode.id == node_id,
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
        )
    )
    return result.scalar_one_or_none()


async def require_node(session: AsyncSession, user_id: str, node_id: str) -> StorageNode:
    node = await get_node(session, user_id, node_id)
    if node is None:
        raise not_found("storage.not_found")
    return node


async def _node_depth(session: AsyncSession, user_id: str, parent_id: str | None, limit: int) -> int:
    depth = 1
    current = parent_id
    while current is not None:
        depth += 1
        if depth > limit + 1:
            raise validation_error("common.error.validation")
        result = await session.execute(
            select(StorageNode.parent_id).where(
                StorageNode.id == current,
                StorageNode.user_id == user_id,
                StorageNode.deleted_at.is_(None),
            )
        )
        row = result.first()
        if row is None:
            raise not_found("storage.not_found")
        current = row[0]
    return depth


async def _validate_parent(
    session: AsyncSession, settings: Settings, user_id: str, parent_id: str | None
) -> StorageNode | None:
    if parent_id is None:
        return None
    if parent_id == system_node_id(user_id):
        raise ApiError(409, "SYSTEM_NODE_READONLY", "storage.system_readonly")
    parent = await get_node(session, user_id, parent_id)
    if parent is None:
        raise not_found("storage.not_found")
    if parent.kind != "folder":
        raise validation_error("common.error.validation")
    depth = await _node_depth(session, user_id, parent_id, settings.storage_max_depth)
    if depth >= settings.storage_max_depth:
        raise validation_error("common.error.validation")
    return parent


async def _assert_no_cycle(session: AsyncSession, user_id: str, node_id: str, parent_id: str | None) -> None:
    current = parent_id
    visited = {node_id}
    while current is not None:
        if current in visited:
            raise ApiError(409, "STORAGE_CYCLE", "storage.invalid_move")
        visited.add(current)
        result = await session.execute(
            select(StorageNode.parent_id).where(
                StorageNode.id == current,
                StorageNode.user_id == user_id,
                StorageNode.deleted_at.is_(None),
            )
        )
        row = result.first()
        if row is None:
            return
        current = row[0]


async def _assert_node_count(session: AsyncSession, settings: Settings, user_id: str) -> None:
    result = await session.execute(
        select(func.count(StorageNode.id)).where(
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
        )
    )
    if int(result.scalar_one()) >= settings.storage_node_count_max:
        raise validation_error("common.error.validation")


async def create_folder(
    session: AsyncSession, settings: Settings, user_id: str, name: str, parent_id: str | None
) -> dict:
    normalized = normalize_display_name(name, settings.storage_node_name_max)
    await lock_owner(session, user_id)
    await _validate_parent(session, settings, user_id, parent_id)
    await require_writable(session, settings, user_id)
    await _assert_node_count(session, settings, user_id)
    node = StorageNode(
        user_id=user_id,
        parent_id=parent_id,
        kind="folder",
        display_name=normalized,
        version=1,
    )
    session.add(node)
    await session.flush()
    return node_summary(node)


async def list_tree(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    parent_id: str | None,
    include_system: bool,
    locale: str = "ru",
) -> dict:
    if parent_id is not None:
        if parent_id == system_node_id(user_id):
            files = await system_files.list_files(session, user_id, locale)
            return {"nodes": [{
                "id": item.id, "parent_id": parent_id, "kind": "document", "name": item.file_name,
                "name_key": system_files.NAME_KEYS[item.kind], "status": "ready", "is_system": True,
                "size_bytes": len(item.content.encode()), "version": item.version, "system_file_id": item.id,
            } for item in files], "next_cursor": None}
        parent = await require_node(session, user_id, parent_id)
        if parent.kind != "folder":
            return {"nodes": [], "next_cursor": None}

    ordering = case((StorageNode.kind == "folder", 0), else_=1)
    parent_filter = (
        StorageNode.parent_id.is_(None) if parent_id is None else StorageNode.parent_id == parent_id
    )
    result = await session.execute(
        select(StorageNode, StoredDocument, Note.id)
        .outerjoin(StoredDocument, (StoredDocument.node_id == StorageNode.id) & (StoredDocument.user_id == user_id))
        .outerjoin(Note, (Note.storage_node_id == StorageNode.id) & (Note.user_id == user_id) & Note.deleted_at.is_(None))
        .where(
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
            parent_filter,
        )
        .order_by(ordering, StorageNode.display_name, StorageNode.created_at)
    )
    nodes = [node_summary(node, document, note_id) for node, document, note_id in result.all()]
    if parent_id is None and include_system:
        nodes.insert(0, system_summary(user_id))
    return {"nodes": nodes, "next_cursor": None}


async def _assert_subject_ids(
    session: AsyncSession, user_id: str, subject_ids: list[str]
) -> list[str]:
    if not subject_ids:
        return []
    result = await session.execute(
        select(Subject.id).where(
            Subject.user_id == user_id,
            Subject.id.in_(subject_ids),
        )
    )
    found = {str(value) for value in result.scalars().all()}
    if found != set(subject_ids):
        raise validation_error("common.error.validation")
    return subject_ids
  
  
async def search_nodes(
    session: AsyncSession, user_id: str, text: str, parent_id: str | None,
    kind: str | None, status: str | None, sort: str, descending: bool,
    cursor: str | None, limit: int,
) -> dict:
    if parent_id is not None:
        parent = await require_node(session, user_id, parent_id)
        if parent.kind != "folder":
            return {"nodes": [], "next_cursor": None}

    sort_key = {
        "name": func.lower(StorageNode.display_name),
        "kind": StorageNode.kind,
        "created_at": StorageNode.created_at,
        "status": func.coalesce(StoredDocument.status, ""),
    }[sort]
    query = (
        select(StorageNode, StoredDocument, Note.id, sort_key)
        .outerjoin(StoredDocument, (StoredDocument.node_id == StorageNode.id)
                   & (StoredDocument.user_id == user_id))
        .outerjoin(Note, (Note.storage_node_id == StorageNode.id)
                   & (Note.user_id == user_id) & Note.deleted_at.is_(None))
        .where(StorageNode.user_id == user_id, StorageNode.deleted_at.is_(None))
    )
    if parent_id is not None:
        query = query.where(StorageNode.parent_id == parent_id)
    if text:
        query = query.where(StorageNode.display_name.icontains(text, autoescape=True))
    if kind:
        query = query.where(StorageNode.kind == kind)
    if status:
        query = query.where(StoredDocument.status == status)

    position = tuple_(sort_key, StorageNode.id)
    if cursor:
        anchor = (await session.execute(
            query.with_only_columns(sort_key, StorageNode.id).where(StorageNode.id == cursor),
        )).one_or_none()
        if anchor is None:
            raise validation_error()
        boundary = (anchor[0], anchor[1])
        query = query.where(position < boundary if descending else position > boundary)

    ordering = (sort_key.desc(), StorageNode.id.desc()) if descending else (sort_key, StorageNode.id)
    rows = (await session.execute(query.order_by(*ordering).limit(limit + 1))).all()
    nodes = [
        {**node_summary(node, document, note_id), "created_at": node.created_at}
        for node, document, note_id, _ in rows[:limit]
    ]
    return {"nodes": nodes, "next_cursor": nodes[-1]["id"] if len(rows) > limit else None}


async def update_node(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    node_id: str,
    fields: dict,
) -> dict:
    await require_mutable_node(session, user_id, node_id)
    await lock_owner(session, user_id)
    node = await require_node(session, user_id, node_id)
    await require_writable(session, settings, user_id)
    if fields.get("version") != node.version:
        raise ApiError(409, "STORAGE_VERSION_CONFLICT", "storage.version_conflict")

    if "name" in fields and fields["name"] is not None:
        node.display_name = normalize_display_name(fields["name"], settings.storage_node_name_max)
        if node.kind == "note":
            await _sync_note_title(session, user_id, node.id, node.display_name)

    if "tags" in fields and fields["tags"] is not None:
        node.tags = list(fields["tags"])

    if "icon" in fields:
        node.icon = fields["icon"]

    if "subject_ids" in fields and fields["subject_ids"] is not None:
        subject_ids = [str(value) for value in fields["subject_ids"]]
        node.subject_ids = await _assert_subject_ids(session, user_id, subject_ids)

    if "parent_id" in fields:
        new_parent = fields["parent_id"]
        if new_parent is not None:
            new_parent = str(new_parent)
        if new_parent == node.id:
            raise ApiError(409, "STORAGE_CYCLE", "storage.invalid_move")
        await _validate_parent(session, settings, user_id, new_parent)
        await _assert_no_cycle(session, user_id, node.id, new_parent)
        node.parent_id = new_parent

    node.version += 1
    node.updated_at = utcnow()
    await session.flush()
    document = await session.scalar(select(StoredDocument).where(
        StoredDocument.node_id == node.id, StoredDocument.user_id == user_id,
    )) if node.kind == "document" else None
    note_id = await session.scalar(select(Note.id).where(
        Note.storage_node_id == node.id, Note.user_id == user_id, Note.deleted_at.is_(None),
    )) if node.kind == "note" else None
    return node_summary(node, document, note_id)


async def _sync_note_title(session: AsyncSession, user_id: str, node_id: str, title: str) -> None:
    result = await session.execute(
        select(Note).where(
            Note.storage_node_id == node_id,
            Note.user_id == user_id,
            Note.deleted_at.is_(None),
        )
    )
    note = result.scalar_one_or_none()
    if note is None:
        return
    note.title = title
    note.version += 1
    note.updated_at = utcnow()
    session.add(
        NoteVersion(
            note_id=note.id,
            user_id=user_id,
            version=note.version,
            title=note.title,
            markdown=note.markdown,
            editor="user",
        )
    )


async def delete_node(session: AsyncSession, user_id: str, node_id: str) -> dict:
    await require_mutable_node(session, user_id, node_id)
    await lock_owner(session, user_id)
    node = await require_node(session, user_id, node_id)

    result = await session.execute(
        select(StorageNode).where(
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
        )
    )
    all_nodes = result.scalars().all()
    children: dict[str | None, list[StorageNode]] = {}
    for item in all_nodes:
        children.setdefault(item.parent_id, []).append(item)

    subtree: list[StorageNode] = []
    stack = [node]
    visited: set[str] = set()
    while stack:
        current = stack.pop()
        if current.id in visited:
            raise ApiError(409, "STORAGE_CYCLE", "storage.invalid_move")
        visited.add(current.id)
        subtree.append(current)
        stack.extend(children.get(current.id, []))

    subtree_ids = [item.id for item in subtree]
    note_ids_result = await session.execute(
        select(Note.id).where(
            Note.user_id == user_id,
            Note.storage_node_id.in_(subtree_ids),
            Note.deleted_at.is_(None),
        )
    )
    note_ids = [row[0] for row in note_ids_result.all()]

    timestamp = utcnow()
    document_ids = select(StoredDocument.id).where(
        StoredDocument.user_id == user_id, StoredDocument.node_id.in_(subtree_ids),
    )
    await session.execute(delete(DocumentChunk).where(
        DocumentChunk.user_id == user_id, DocumentChunk.document_id.in_(document_ids),
    ))
    await session.execute(update(StoredDocument).where(
        StoredDocument.user_id == user_id, StoredDocument.node_id.in_(subtree_ids),
    ).values(deleted_at=timestamp, indexed=False, extracted_text=None))
    for item in subtree:
        item.deleted_at = timestamp
    for note_id in note_ids:
        note_result = await session.execute(
            select(Note).where(Note.id == note_id, Note.user_id == user_id)
        )
        note = note_result.scalar_one_or_none()
        if note is not None:
            note.deleted_at = timestamp
    if note_ids:
        links_result = await session.execute(
            select(NoteLink).where(
                NoteLink.user_id == user_id,
                NoteLink.target_type == "note",
                NoteLink.target_id.in_(note_ids),
            )
        )
        for link in links_result.scalars().all():
            link.status = "broken"

    await session.flush()
    return {"deletion_id": str(uuid.uuid4()), "status": "queued"}
