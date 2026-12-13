from __future__ import annotations

import base64
from datetime import datetime, timezone

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..errors import ApiError, not_found, validation_error
from ..models import Note, NoteLink, NoteVersion, StorageNode
from ..security import (
    extract_wiki_references,
    if_match_matches,
    markdown_size_bytes,
    normalize_display_name,
    note_etag,
    sanitize_markdown,
)
from . import storage


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(str(offset).encode("ascii")).decode("ascii").rstrip("=")


def _decode_cursor(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        padding = "=" * (-len(cursor) % 4)
        value = int(base64.urlsafe_b64decode(cursor + padding).decode("ascii"))
    except (ValueError, UnicodeDecodeError) as exc:
        raise validation_error("common.error.validation") from exc
    if value < 0:
        raise validation_error("common.error.validation")
    return value


def _bounded_limit(limit: int | None, settings: Settings) -> int:
    if limit is None:
        return settings.notes_page_size
    return max(1, min(limit, settings.notes_page_size))


async def require_note(session: AsyncSession, user_id: str, note_id: str) -> Note:
    result = await session.execute(
        select(Note)
        .join(StorageNode, StorageNode.id == Note.storage_node_id)
        .where(
            Note.id == note_id,
            Note.user_id == user_id,
            Note.deleted_at.is_(None),
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
        )
    )
    note = result.scalar_one_or_none()
    if note is None:
        raise not_found("common.not_found")
    return note


async def _resolve_target(
    session: AsyncSession, user_id: str, target_type: str, query: str
) -> str | None:
    if target_type == "document":
        result = await session.execute(
            select(StorageNode.id)
            .where(
                StorageNode.user_id == user_id,
                StorageNode.kind == "document",
                StorageNode.deleted_at.is_(None),
                StorageNode.display_name == query,
            )
            .order_by(StorageNode.created_at, StorageNode.id)
            .limit(1)
        )
        return result.scalar_one_or_none()

    result = await session.execute(
        select(Note.id)
        .where(
            Note.user_id == user_id,
            Note.deleted_at.is_(None),
            Note.title == query,
        )
        .order_by(Note.created_at, Note.id)
        .limit(1)
    )
    return result.scalar_one_or_none()


async def _replace_links(session: AsyncSession, user_id: str, note_id: str, markdown: str) -> None:
    await session.execute(delete(NoteLink).where(NoteLink.user_id == user_id, NoteLink.source_note_id == note_id))
    seen: set[tuple[str, str]] = set()
    for reference in extract_wiki_references(markdown):
        target_id = await _resolve_target(session, user_id, reference.target_type, reference.query)
        key = (reference.target_type, target_id or f"broken:{reference.query}")
        if key in seen:
            continue
        seen.add(key)
        session.add(
            NoteLink(
                source_note_id=note_id,
                user_id=user_id,
                target_id=target_id,
                target_type=reference.target_type,
                status="ok" if target_id else "broken",
            )
        )
    await session.flush()


async def _links_for_note(session: AsyncSession, user_id: str, note_id: str) -> list[dict]:
    result = await session.execute(
        select(NoteLink)
        .where(NoteLink.user_id == user_id, NoteLink.source_note_id == note_id)
        .order_by(NoteLink.created_at, NoteLink.id)
    )
    return [
        {
            "target_id": link.target_id,
            "target_type": link.target_type,
            "status": link.status,
        }
        for link in result.scalars().all()
    ]


async def _broken_links_counts(session: AsyncSession, user_id: str, note_ids: list[str]) -> dict[str, int]:
    if not note_ids:
        return {}
    result = await session.execute(
        select(NoteLink.source_note_id, func.count(NoteLink.id))
        .where(
            NoteLink.user_id == user_id,
            NoteLink.source_note_id.in_(note_ids),
            NoteLink.status == "broken",
        )
        .group_by(NoteLink.source_note_id)
    )
    return {row[0]: int(row[1]) for row in result.all()}


def _note_payload(note: Note, links: list[dict]) -> dict:
    return {
        "id": note.id,
        "title": note.title,
        "markdown": note.markdown,
        "version": note.version,
        "etag": note_etag(note.id, note.version),
        "links": links,
        "updated_at": note.updated_at,
    }


async def _validate_parent(
    session: AsyncSession, settings: Settings, user_id: str, parent_id: str | None
) -> None:
    await storage._validate_parent(session, settings, user_id, parent_id)


async def create_note(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    title: str,
    markdown: str,
    parent_id: str | None,
) -> dict:
    normalized_title = normalize_display_name(title, settings.note_title_max_chars, field="title")
    if markdown_size_bytes(markdown) > settings.note_max_bytes:
        raise ApiError(413, "NOTE_TOO_LARGE", "notes.too_large")
    sanitized = sanitize_markdown(markdown)
    await storage.lock_owner(session, user_id)
    await _validate_parent(session, settings, user_id, parent_id)
    await storage._assert_node_count(session, settings, user_id)
    await storage.require_writable(session, settings, user_id)

    node = StorageNode(
        user_id=user_id,
        parent_id=parent_id,
        kind="note",
        display_name=normalized_title,
        version=1,
    )
    session.add(node)
    await session.flush()

    note = Note(
        user_id=user_id,
        storage_node_id=node.id,
        title=normalized_title,
        markdown=sanitized,
        version=1,
    )
    session.add(note)
    await session.flush()

    session.add(
        NoteVersion(
            note_id=note.id,
            user_id=user_id,
            version=1,
            title=note.title,
            markdown=note.markdown,
            editor="user",
        )
    )
    await _replace_links(session, user_id, note.id, sanitized)
    links = await _links_for_note(session, user_id, note.id)
    return _note_payload(note, links)


async def list_notes(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    parent_id: str | None,
    cursor: str | None,
    limit: int | None,
) -> dict:
    if parent_id is not None:
        parent = await storage.require_node(session, user_id, parent_id)
        if parent.kind != "folder":
            raise validation_error("common.error.validation")
    offset = _decode_cursor(cursor)
    page_size = _bounded_limit(limit, settings)

    parent_filter = (
        StorageNode.parent_id.is_(None) if parent_id is None else StorageNode.parent_id == parent_id
    )
    base = (
        select(Note, StorageNode)
        .join(StorageNode, StorageNode.id == Note.storage_node_id)
        .where(
            Note.user_id == user_id,
            Note.deleted_at.is_(None),
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
            parent_filter,
        )
    )
    result = await session.execute(
        base.order_by(Note.updated_at.desc(), Note.id).offset(offset).limit(page_size + 1)
    )
    rows = list(result.all())
    has_more = len(rows) > page_size
    rows = rows[:page_size]
    notes = [note for note, _node in rows]
    counts = await _broken_links_counts(session, user_id, [note.id for note in notes])
    items = [
        {
            "id": note.id,
            "title": note.title,
            "parent_id": parent_id,
            "storage_node_id": node.id,
            "storage_version": node.version,
            "icon": node.icon,
            "tags": list(node.tags or []),
            "subject_ids": list(node.subject_ids or []),
            "version": note.version,
            "updated_at": note.updated_at,
            "broken_links_count": counts.get(note.id, 0),
        }
        for note, node in rows
    ]
    return {
        "items": items,
        "next_cursor": _encode_cursor(offset + page_size) if has_more else None,
    }


async def get_note(session: AsyncSession, user_id: str, note_id: str) -> dict:
    note = await require_note(session, user_id, note_id)
    links = await _links_for_note(session, user_id, note.id)
    return _note_payload(note, links)


async def update_note(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    note_id: str,
    fields: dict,
    if_match: str | None,
) -> dict:
    await storage.lock_owner(session, user_id)
    note = await require_note(session, user_id, note_id)
    await storage.require_writable(session, settings, user_id)
    if not if_match_matches(if_match, note_etag(note.id, note.version)):
        raise ApiError(409, "NOTE_VERSION_CONFLICT", "notes.version_conflict")

    old_version = note.version
    new_title = note.title
    new_markdown = note.markdown
    new_parent = None
    parent_changed = False

    if "title" in fields and fields["title"] is not None:
        new_title = normalize_display_name(fields["title"], settings.note_title_max_chars, field="title")
    if "markdown" in fields and fields["markdown"] is not None:
        if markdown_size_bytes(fields["markdown"]) > settings.note_max_bytes:
            raise ApiError(413, "NOTE_TOO_LARGE", "notes.too_large")
        new_markdown = sanitize_markdown(fields["markdown"])
    if "parent_id" in fields:
        new_parent = fields["parent_id"]
        if new_parent is not None:
            new_parent = str(new_parent)
        await _validate_parent(session, settings, user_id, new_parent)
        await storage._assert_no_cycle(session, user_id, note.storage_node_id, new_parent)
        parent_changed = True

    result = await session.execute(
        update(Note)
        .where(
            Note.id == note.id,
            Note.user_id == user_id,
            Note.version == old_version,
            Note.deleted_at.is_(None),
        )
        .values(
            title=new_title,
            markdown=new_markdown,
            version=Note.version + 1,
            updated_at=utcnow(),
        )
    )
    if result.rowcount == 0:
        raise ApiError(409, "NOTE_VERSION_CONFLICT", "notes.version_conflict")

    node_result = await session.execute(
        select(StorageNode).where(
            StorageNode.id == note.storage_node_id,
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
        )
    )
    node = node_result.scalar_one_or_none()
    if node is None:
        raise not_found("common.not_found")
    node.display_name = new_title
    if parent_changed:
        node.parent_id = new_parent
    node.version += 1
    node.updated_at = utcnow()

    new_version = old_version + 1
    session.add(
        NoteVersion(
            note_id=note.id,
            user_id=user_id,
            version=new_version,
            title=new_title,
            markdown=new_markdown,
            editor="user",
        )
    )
    await _replace_links(session, user_id, note.id, new_markdown)
    await session.flush()

    refreshed = await require_note(session, user_id, note.id)
    links = await _links_for_note(session, user_id, refreshed.id)
    return _note_payload(refreshed, links)


async def delete_note(session: AsyncSession, user_id: str, note_id: str) -> dict:
    await storage.lock_owner(session, user_id)
    note = await require_note(session, user_id, note_id)
    timestamp = utcnow()
    note.deleted_at = timestamp
    node_result = await session.execute(
        select(StorageNode).where(
            StorageNode.id == note.storage_node_id,
            StorageNode.user_id == user_id,
        )
    )
    node = node_result.scalar_one_or_none()
    if node is not None:
        node.deleted_at = timestamp
    link_result = await session.execute(
        select(NoteLink).where(
            NoteLink.user_id == user_id,
            NoteLink.target_type == "note",
            NoteLink.target_id == note.id,
        )
    )
    for link in link_result.scalars().all():
        link.status = "broken"
    await session.flush()
    return {"status": "queued"}


async def resolve_links(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    note_id: str,
    references: list[dict],
) -> dict:
    await require_note(session, user_id, note_id)
    if len(references) > settings.note_links_per_note:
        raise validation_error("common.error.validation")
    entries = []
    for reference in references:
        query = " ".join(reference["query"].split())
        wants_document = reference.get("syntax", "").startswith("[[doc:") or query.startswith("doc:")
        if query.startswith("doc:"):
            query = query[len("doc:") :].strip()
        target_type = "document" if wants_document else "note"
        target_id = await _resolve_target(session, user_id, target_type, query)
        entries.append(
            {
                "syntax": reference["syntax"],
                "target_id": target_id,
                "target_type": target_type,
                "status": "ok" if target_id else "broken",
            }
        )
    return {"entries": entries}


async def backlinks(session: AsyncSession, user_id: str, note_id: str) -> dict:
    await require_note(session, user_id, note_id)
    result = await session.execute(
        select(NoteLink, Note.title)
        .join(Note, Note.id == NoteLink.source_note_id)
        .where(
            NoteLink.user_id == user_id,
            NoteLink.target_id == note_id,
            NoteLink.target_type == "note",
            Note.user_id == user_id,
            Note.deleted_at.is_(None),
        )
        .order_by(NoteLink.created_at, NoteLink.id)
    )
    links = [
        {
            "source_note_id": link.source_note_id,
            "title": title,
            "target_type": link.target_type,
        }
        for link, title in result.all()
    ]
    return {"links": links}


async def versions(session: AsyncSession, settings: Settings, user_id: str, note_id: str) -> dict:
    await require_note(session, user_id, note_id)
    result = await session.execute(
        select(NoteVersion)
        .where(NoteVersion.note_id == note_id, NoteVersion.user_id == user_id)
        .order_by(NoteVersion.version.desc())
        .limit(settings.note_version_count)
    )
    items = [
        {
            "version": item.version,
            "editor": item.editor,
            "created_at": item.created_at,
            "etag": note_etag(note_id, item.version),
        }
        for item in result.scalars().all()
    ]
    return {"items": items}


async def restore_version(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    note_id: str,
    version: int,
    if_match: str | None,
) -> dict:
    await storage.lock_owner(session, user_id)
    note = await require_note(session, user_id, note_id)
    await storage.require_writable(session, settings, user_id)
    if not if_match_matches(if_match, note_etag(note.id, note.version)):
        raise ApiError(409, "NOTE_VERSION_CONFLICT", "notes.version_conflict")
    version_result = await session.execute(
        select(NoteVersion).where(
            NoteVersion.note_id == note_id,
            NoteVersion.user_id == user_id,
            NoteVersion.version == version,
        )
    )
    source = version_result.scalar_one_or_none()
    if source is None:
        raise ApiError(404, "NOTE_VERSION_NOT_FOUND", "notes.version_not_found")

    old_version = note.version
    new_version = old_version + 1
    result = await session.execute(
        update(Note)
        .where(
            Note.id == note.id,
            Note.user_id == user_id,
            Note.version == old_version,
            Note.deleted_at.is_(None),
        )
        .values(
            title=source.title,
            markdown=source.markdown,
            version=Note.version + 1,
            updated_at=utcnow(),
        )
    )
    if result.rowcount == 0:
        raise ApiError(409, "NOTE_VERSION_CONFLICT", "notes.version_conflict")

    node_result = await session.execute(
        select(StorageNode).where(
            StorageNode.id == note.storage_node_id,
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
        )
    )
    node = node_result.scalar_one_or_none()
    if node is not None:
        node.display_name = source.title
        node.version += 1
        node.updated_at = utcnow()

    session.add(
        NoteVersion(
            note_id=note.id,
            user_id=user_id,
            version=new_version,
            title=source.title,
            markdown=source.markdown,
            editor="user",
        )
    )
    await _replace_links(session, user_id, note.id, source.markdown)
    await session.flush()

    refreshed = await require_note(session, user_id, note.id)
    links = await _links_for_note(session, user_id, refreshed.id)
    return _note_payload(refreshed, links)


async def search(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    query: str,
    limit: int | None,
) -> dict:
    normalized = " ".join(query.split())
    if not normalized or len(normalized) > settings.note_search_query_max:
        raise validation_error("common.error.validation")
    page_size = _bounded_limit(limit, settings)
    result = await session.execute(
        select(Note)
        .join(StorageNode, StorageNode.id == Note.storage_node_id)
        .where(
            Note.user_id == user_id,
            Note.deleted_at.is_(None),
            StorageNode.user_id == user_id,
            StorageNode.deleted_at.is_(None),
            Note.title.icontains(normalized, autoescape=True)
            | Note.markdown.icontains(normalized, autoescape=True),
        )
        .order_by(Note.updated_at.desc(), Note.id)
        .limit(page_size)
    )
    items = []
    for note in result.scalars().all():
        position = note.markdown.lower().find(normalized.lower())
        start = max(0, position - 40) if position >= 0 else 0
        snippet = note.markdown[start : start + 200]
        items.append(
            {
                "id": note.id,
                "title": note.title,
                "snippet": snippet,
                "version": note.version,
                "updated_at": note.updated_at,
            }
        )
    return {"items": items}
