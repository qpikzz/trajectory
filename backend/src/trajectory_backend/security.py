from __future__ import annotations

import re
import unicodedata
import uuid
from dataclasses import dataclass

from .errors import ApiError, validation_error

HTML_TAG_START = re.compile(r"<(?=[A-Za-z!/?])")
MARKDOWN_LINK = re.compile(r"(!?)\[[^\]\n]*\]\(([^)\s]+)(?:\s+[\"'][^\"']*[\"'])?\)")
REFERENCE_DEFINITION = re.compile(r"^\s*\[[^\]\n]+\]:\s*(\S+)", re.MULTILINE)
WIKI_REFERENCE = re.compile(r"\[\[(doc:)?([^\[\]\n]{1,255})\]\]")

FORBIDDEN_SCHEMES = {"javascript", "data", "file", "vbscript", "blob", "http"}
ALLOWED_SCHEMES = {"https", "mailto"}
BIDI_RANGES = ((0x202A, 0x202E), (0x2066, 0x2069))
LINE_SEPARATORS = {"\u2028", "\u2029"}
INTERNAL_PREFIXES = ("/api/v1/storage/",)


def _has_forbidden_character(value: str) -> bool:
    for character in value:
        codepoint = ord(character)
        if character in LINE_SEPARATORS:
            return True
        if any(start <= codepoint <= end for start, end in BIDI_RANGES):
            return True
        category = unicodedata.category(character)
        if category in {"Cc", "Cf"}:
            return True
    return False


def normalize_display_name(value: str, max_chars: int, *, field: str = "name") -> str:
    normalized = unicodedata.normalize("NFKC", value)
    if _has_forbidden_character(normalized):
        raise validation_error("common.error.validation")
    if "\x00" in normalized:
        raise validation_error("common.error.validation")
    collapsed = " ".join(normalized.split())
    if not collapsed:
        raise validation_error("common.error.validation")
    if len(collapsed) > max_chars:
        raise validation_error("common.error.validation")
    if "/" in collapsed or "\\" in collapsed:
        raise validation_error("common.error.validation")
    if ".." in collapsed:
        raise validation_error("common.error.validation")
    if collapsed.startswith("."):
        raise validation_error("common.error.validation")
    if re.match(r"^[A-Za-z]:", collapsed):
        raise validation_error("common.error.validation")
    return collapsed


def markdown_size_bytes(markdown: str) -> int:
    return len(markdown.encode("utf-8"))


def _normalize_url(url: str) -> str:
    return "".join(character for character in url if not character.isspace()).strip()


def _scheme(url: str) -> str | None:
    match = re.match(r"^([A-Za-z][A-Za-z0-9+.-]*):", url)
    return match.group(1).lower() if match else None


def _is_valid_internal_target(url: str) -> bool:
    if url.startswith(INTERNAL_PREFIXES):
        return True
    if url.startswith("storage://"):
        candidate = url[len("storage://") :]
        try:
            uuid.UUID(candidate)
        except ValueError:
            return False
        return True
    return False


def validate_markdown_links(markdown: str) -> None:
    for match in MARKDOWN_LINK.finditer(markdown):
        is_image = match.group(1) == "!"
        url = _normalize_url(match.group(2))
        if not url:
            raise ApiError(422, "NOTE_LINK_INVALID", "notes.link_invalid")
        if url.startswith("#"):
            continue
        if _is_valid_internal_target(url):
            continue
        scheme = _scheme(url)
        if scheme is None:
            raise ApiError(422, "NOTE_LINK_INVALID", "notes.link_invalid")
        if scheme in FORBIDDEN_SCHEMES:
            raise ApiError(422, "NOTE_LINK_INVALID", "notes.link_invalid")
        if is_image:
            raise ApiError(422, "NOTE_LINK_INVALID", "notes.link_invalid")
        if scheme not in ALLOWED_SCHEMES:
            raise ApiError(422, "NOTE_LINK_INVALID", "notes.link_invalid")

    for match in REFERENCE_DEFINITION.finditer(markdown):
        url = _normalize_url(match.group(1))
        scheme = _scheme(url)
        if scheme in FORBIDDEN_SCHEMES:
            raise ApiError(422, "NOTE_LINK_INVALID", "notes.link_invalid")
        if scheme is not None and scheme not in ALLOWED_SCHEMES:
            raise ApiError(422, "NOTE_LINK_INVALID", "notes.link_invalid")
        if scheme is None and not (url.startswith("#") or _is_valid_internal_target(url)):
            raise ApiError(422, "NOTE_LINK_INVALID", "notes.link_invalid")


def sanitize_markdown(markdown: str) -> str:
    validate_markdown_links(markdown)
    return HTML_TAG_START.sub("&lt;", markdown)


@dataclass(frozen=True)
class WikiReference:
    syntax: str
    target_type: str
    query: str


def extract_wiki_references(markdown: str) -> list[WikiReference]:
    references: list[WikiReference] = []
    seen: set[tuple[str, str]] = set()
    for match in WIKI_REFERENCE.finditer(markdown):
        target_type = "document" if match.group(1) else "note"
        query = " ".join(match.group(2).split())
        if not query:
            continue
        key = (target_type, query)
        if key in seen:
            continue
        seen.add(key)
        references.append(WikiReference(syntax=match.group(0), target_type=target_type, query=query))
    return references


def note_etag(note_id: str, version: int) -> str:
    return f'"{note_id}:{version}"'


def if_match_matches(header: str | None, etag: str) -> bool:
    if not header:
        return False
    if header.strip() == "*":
        return True
    for candidate in header.split(","):
        candidate = candidate.strip()
        if candidate.startswith("W/"):
            candidate = candidate[2:].strip()
        if candidate == etag:
            return True
    return False
