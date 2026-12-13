from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path
from uuid import UUID
from zipfile import ZIP_STORED, ZipFile

from sqlalchemy import select

from ..auth_models import User
from ..chat_models import Message
from ..document_files import document_path
from ..document_models import StoredDocument
from ..models import Note, StorageNode
from ..profile_models import UserProfile
from ..schedule_models import Deadline, SchedulePattern, Semester, Subject
from ..weekly_plan_model import WeeklyPlan
from .system_files import list_files


class ExportTooLarge(Exception):
    pass


def segment(name: str, identifier: str) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(" .")
    return f"{UUID(identifier).hex}-{cleaned[:66] or 'item'}"


def folder_path(node: StorageNode, nodes: dict[str, StorageNode], max_depth: int) -> str:
    path = []
    visited = {node.id}
    parent = node.parent_id
    while parent is not None:
        if parent in visited or parent not in nodes or len(path) >= max_depth:
            raise ValueError("invalid storage tree")
        visited.add(parent)
        item = nodes[parent]
        path.append(segment(item.display_name, item.id))
        parent = item.parent_id
    return "/".join(reversed(path)) + ("/" if path else "")


class Archive:
    def __init__(self, path: Path, limit: int):
        self.zip = ZipFile(path, "x", ZIP_STORED)
        self.limit = limit
        self.bytes = 0

    def reserve(self, size: int) -> None:
        self.bytes += size
        if self.bytes > self.limit:
            raise ExportTooLarge

    def add(self, name: str, payload: str) -> None:
        content = payload.encode("utf-8")
        self.reserve(len(content))
        self.zip.writestr(name, content)
        if self.zip.fp.tell() > self.limit:
            raise ExportTooLarge

    def write(self, target, content: bytes) -> None:
        self.reserve(len(content))
        target.write(content)

    async def original(self, name: str, path: Path, expected_bytes: int) -> None:
        with path.open("rb") as source:
            self.reserve(expected_bytes)
            with self.zip.open(name, "w") as target:
                total = 0
                while data := await asyncio.to_thread(source.read, 128 * 1024):
                    total += len(data)
                    if total > expected_bytes:
                        raise ValueError("document size changed")
                    target.write(data)
                if total != expected_bytes:
                    raise ValueError("document size changed")
        if self.zip.fp.tell() > self.limit:
            raise ExportTooLarge

    async def json_rows(self, target, stream, mapper) -> None:
        self.write(target, b"[")
        first = True
        async for row in stream:
            item = json.dumps(mapper(row), ensure_ascii=False, default=str).encode()
            if not first:
                self.write(target, b",")
            self.write(target, item)
            first = False
        self.write(target, b"]")


async def build(session, settings, owner: str, path: Path, limit: int) -> int:
    user = await session.get(User, owner)
    if user is None or user.status != "active":
        raise ValueError("export owner is unavailable")
    profile = await session.get(UserProfile, owner)
    nodes = {
        row.id: row for row in (await session.scalars(select(StorageNode).where(
            StorageNode.user_id == owner, StorageNode.deleted_at.is_(None),
        ).order_by(StorageNode.id))).all()
    }
    files = await list_files(session, owner, settings.app_default_locale)
    archive = Archive(path, limit)
    try:
        notes = await session.stream_scalars(select(Note).where(
            Note.user_id == owner, Note.deleted_at.is_(None), Note.storage_node_id.in_(nodes),
        ).order_by(Note.id))
        async for note in notes:
            node = nodes[note.storage_node_id]
            name = folder_path(node, nodes, settings.storage_max_depth) + segment(note.title, node.id) + ".md"
            archive.add("notes/" + name, note.markdown)

        omitted = []
        documents = await session.scalars(select(StoredDocument).where(
            StoredDocument.user_id == owner, StoredDocument.deleted_at.is_(None),
        ).order_by(StoredDocument.id))
        for document in documents:
            node = nodes.get(document.node_id)
            if node is None:
                continue
            if document.status != "ready":
                omitted.append({"document_id": document.id, "reason": "DOCUMENT_" + document.status.upper()})
                continue
            original = document_path(settings.storage_document_root, "objects", document.id, "bin")
            name = folder_path(node, nodes, settings.storage_max_depth) + segment(node.display_name, node.id)
            suffix = "." + document.extension
            if not name.lower().endswith(suffix):
                name += suffix
            await archive.original("documents/" + name, original, document.size_bytes)

        messages = await session.stream_scalars(select(Message).where(
            Message.user_id == owner,
        ).order_by(Message.chat_id, Message.created_at, Message.id))
        with archive.zip.open("chats.json", "w") as target:
            await archive.json_rows(target, messages, lambda message: {
                "id": message.id, "chat_id": message.chat_id, "role": message.role,
                "content": message.content, "created_at": message.created_at.isoformat(),
            })
        archive.add("profile.json", json.dumps({
            "email": user.email_normalized, "username": user.username, "display_name": user.display_name,
            "locale": settings.app_default_locale, "avatar_id": profile.avatar_id if profile else "avatar_1",
        }, ensure_ascii=False))

        sections = (
            ("weeks", WeeklyPlan, ("week_start", "version", "confirmed")),
            ("subjects", Subject, ("id", "name", "priority_weight")),
            ("semesters", Semester, ("id", "start_date", "end_date", "first_week_parity")),
            ("schedule", SchedulePattern, ("subject_id", "semester_id", "weekday", "start_time", "end_time", "parity", "place")),
            ("deadlines", Deadline, ("subject_id", "title", "due_at", "weight")),
        )
        with archive.zip.open("plan.json", "w") as target:
            archive.write(target, b"{")
            for index, (label, model, fields) in enumerate(sections):
                if index:
                    archive.write(target, b",")
                archive.write(target, json.dumps(label).encode() + b":")
                rows = await session.stream_scalars(select(model).where(model.user_id == owner).order_by(model.id))
                await archive.json_rows(target, rows, lambda row: {field: getattr(row, field) for field in fields})
            archive.write(target, b"}")
        archive.add("achievements.json", "[]")
        archive.add("metadata.json", json.dumps({"omitted_documents": omitted}))
        for item in files:
            archive.add("system/" + item.file_name, item.content)
    finally:
        archive.zip.close()
    size = path.stat().st_size
    if size > limit:
        raise ExportTooLarge
    return size
