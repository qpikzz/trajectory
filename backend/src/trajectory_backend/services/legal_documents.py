from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime
from pathlib import Path

from ..config import Settings
from ..models import utcnow

DOCUMENT_TYPES = frozenset({"privacy_policy", "terms"})

VERSION_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,31}")


def current_version(settings: Settings, kind: str) -> str | None:
    return {
        "privacy_policy": settings.privacy_policy_document_version,
        "terms": settings.auth_terms_document_version,
    }.get(kind)


def published_document(
    directory: Path, kind: str, version: str | None, locale: str,
) -> dict | None:
    if not version or version == "demo-draft" or not VERSION_PATTERN.fullmatch(version):
        return None
    root = directory.resolve()
    folder = (root / kind / "_" / version).resolve()
    if not folder.is_relative_to(root):
        return None
    try:
        effective_at = datetime.fromisoformat(json.loads(
            (folder / "metadata.json").read_text(encoding="utf-8"),
        )["effective_at"])
        content = (folder / f"{locale}.md").read_text(encoding="utf-8")
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if "проект для согласования" in content.casefold():
        return None
    if effective_at.utcoffset() is None or effective_at > utcnow() or not content.strip():
        return None
    return {
        "document_type": kind, "version": version, "locale": locale,
        "effective_at": effective_at.isoformat(), "content_markdown": content,
        "content_hash": hashlib.sha256(content.encode("utf-8")).hexdigest(),
    }
