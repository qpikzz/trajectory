from __future__ import annotations

import hashlib
import json
import os
import shutil
import stat
from pathlib import Path
from typing import BinaryIO
from uuid import UUID, uuid4

FORMATS = {
    "pdf": frozenset({"application/pdf"}),
    "docx": frozenset({"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}),
    "md": frozenset({"text/markdown", "text/x-markdown", "text/plain"}),
}
GENERIC_MIME = {"", "application/octet-stream"}
TEXT_LIMIT = 500_000
RESULT_LIMIT = TEXT_LIMIT * 4 + 4096


def document_path(root: Path, directory: str, document_id: str, suffix: str) -> Path:
    return root / directory / f"{UUID(document_id)}.{suffix}"


def copy_upload(source: BinaryIO, root: Path, document_id: str, size: int) -> str:
    target = document_path(root, "objects", document_id, "bin")
    target.parent.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    remaining = size
    with target.open("xb") as original:
        while chunk := source.read(min(remaining + 1, 128 * 1024)):
            if len(chunk) > remaining:
                raise ValueError("upload size mismatch")
            digest.update(chunk)
            original.write(chunk)
            remaining -= len(chunk)
        if remaining:
            raise ValueError("upload size mismatch")
    return digest.hexdigest()


def publish_job(root: Path, document_id: str, extension: str) -> None:
    target = document_path(root, "objects", document_id, "bin")
    queued = document_path(root, "incoming", document_id, extension)
    queued.parent.mkdir(parents=True, exist_ok=True)
    temporary = queued.with_suffix("." + uuid4().hex)
    try:
        shutil.copyfile(target, temporary)
        temporary.replace(queued)
    finally:
        temporary.unlink(missing_ok=True)


def write_result(path: Path, payload: dict) -> None:
    temporary = path.with_suffix("." + uuid4().hex)
    try:
        temporary.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def read_result(path: Path) -> dict:
    # Treat worker-written files as untrusted across the container boundary.
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags), "rb") as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ValueError("invalid document result file")
        raw = source.read(RESULT_LIMIT + 1)
    if len(raw) > RESULT_LIMIT:
        raise ValueError("document result exceeds limit")
    payload = json.loads(raw)
    if not isinstance(payload, dict):
        raise ValueError("invalid document result")
    return payload
