from __future__ import annotations

import re
import sys
import unicodedata
from pathlib import Path
from zipfile import ZipFile

from defusedxml.ElementTree import fromstring
from pypdf import PdfReader
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject

from .document_files import TEXT_LIMIT, write_result

TEST_MARKER = b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE"
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
PDF_BLOCKED = {
    "/JS", "/JavaScript", "/Launch", "/EmbeddedFiles", "/EmbeddedFile", "/RichMedia", "/SubmitForm",
}
ARCHIVE_MAX_FILES = 1024
ARCHIVE_MAX_UNPACKED = 64 * 1024 * 1024
ARCHIVE_MAX_RATIO = 200
XML_MAX = 8 * 1024 * 1024


class ForbiddenDocument(ValueError):
    pass


def check_marker(data: bytes) -> None:
    if TEST_MARKER in data:
        raise ForbiddenDocument


def extract_pdf(source: Path) -> str:
    reader = PdfReader(source, strict=True)
    try:
        if reader.is_encrypted:
            raise ForbiddenDocument
        seen = set()
        pending = [reader.trailer]
        # Iterative graph traversal also catches actions on nested objects and name trees.
        while pending:
            item = pending.pop()
            if isinstance(item, IndirectObject):
                key = (item.idnum, item.generation)
                if key in seen:
                    continue
                seen.add(key)
                item = item.get_object()
            if isinstance(item, DictionaryObject):
                if any(str(key) in PDF_BLOCKED for key in item):
                    raise ForbiddenDocument
                pending.extend(item.values())
            elif isinstance(item, ArrayObject):
                pending.extend(item)
            elif isinstance(item, str) and (item in PDF_BLOCKED or TEST_MARKER.decode() in item):
                raise ForbiddenDocument

        chunks = []
        remaining = TEXT_LIMIT
        for page in reader.pages:
            chunk = page.extract_text() or ""
            check_marker(chunk.encode("utf-8", errors="replace"))
            if remaining:
                chunks.append(chunk[:remaining])
                remaining -= min(len(chunk) + 1, remaining)
        return "\n".join(chunks)[:TEXT_LIMIT]
    finally:
        reader.close()


def extract_docx(source: Path) -> str:
    with ZipFile(source) as archive:
        members = archive.infolist()
        if len(members) > ARCHIVE_MAX_FILES or sum(m.file_size for m in members) > ARCHIVE_MAX_UNPACKED:
            raise ForbiddenDocument

        names = set()
        for member in members:
            name = unicodedata.normalize("NFKC", member.filename).casefold()
            parts = name.rstrip("/").split("/")
            if (
                name in names or "\\" in name or ":" in name or "\x00" in name
                or any(part in {"", ".", ".."} for part in parts)
                or member.flag_bits & 1
                or member.file_size > ARCHIVE_MAX_RATIO * max(1, member.compress_size)
                or "vbaproject" in name or name.startswith("word/embeddings/")
            ):
                raise ForbiddenDocument
            names.add(name)

        for member in members:
            if member.is_dir():
                continue
            with archive.open(member) as content:
                tail = b""
                while chunk := content.read(64 * 1024):
                    check_marker(tail + chunk)
                    tail = chunk[-len(TEST_MARKER):]

        def xml(name: str):
            with archive.open(name) as part:
                data = part.read(XML_MAX + 1)
            if len(data) > XML_MAX or b"macroenabled" in data.lower():
                raise ForbiddenDocument
            return fromstring(data, forbid_dtd=True)

        content_types = xml("[Content_Types].xml")
        if not any(
            item.get("PartName") == "/word/document.xml"
            and item.get("ContentType") == "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
            for item in content_types
        ):
            raise ForbiddenDocument

        root = xml("word/document.xml")
        if root.tag != WORD + "document":
            raise ForbiddenDocument
        text = "\n".join(
            "".join(node.text or "" for node in paragraph.iter(WORD + "t"))
            for paragraph in root.iter(WORD + "p")
        )
        check_marker(text.encode("utf-8"))
        return text[:TEXT_LIMIT]


def extract_markdown(raw: bytes) -> str:
    if raw.startswith((b"%PDF-", b"PK\x03\x04", b"MZ", b"\x7fELF")):
        raise ForbiddenDocument
    text = raw.decode("utf-8-sig")
    if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", text):
        raise ForbiddenDocument
    return text[:TEXT_LIMIT]


def inspect_document(source: Path, phase_path: Path | None = None) -> dict:
    try:
        extension = source.suffix[1:]
        raw = source.read_bytes()
        check_marker(raw)
        if phase_path is not None:
            write_result(phase_path, {"status": "parsing"})
        if extension == "pdf" and raw.startswith(b"%PDF-"):
            text = extract_pdf(source)
        elif extension == "docx" and raw.startswith(b"PK\x03\x04"):
            text = extract_docx(source)
        elif extension == "md":
            text = extract_markdown(raw)
        else:
            raise ForbiddenDocument
        return {"status": "ready", "text": text.encode("utf-8", errors="replace").decode().replace("\x00", "")}
    except ForbiddenDocument:
        return {"status": "quarantined", "code": "DOCUMENT_QUARANTINED"}
    except Exception:
        return {"status": "failed", "code": "DOCUMENT_PROCESSING_FAILED"}


def main() -> None:
    source, result, phase = map(Path, sys.argv[1:])
    write_result(result, inspect_document(source, phase))


if __name__ == "__main__":
    main()
