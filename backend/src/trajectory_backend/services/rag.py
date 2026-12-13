from __future__ import annotations

import hashlib
import json
import math
import re
from collections.abc import Iterable
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..db import insert_with_conflict_handling
from ..document_models import StoredDocument
from ..llm_gateway.provider import lexical_embedding
from ..mentor_prompts import PROMPT_VERSION
from ..models import StorageNode, new_id, utcnow
from ..onboarding_llm_models import LLMCache
from ..storage_models import DocumentChunk

TOKEN_PATTERN = re.compile(r"[\w\u0400-\u04FF]+", re.UNICODE)


def chunk_text(text: str, target_tokens: int, overlap_tokens: int) -> list[str]:
    """Split extracted text into overlapping chunks using a conservative char estimate."""
    target_chars = max(64, target_tokens * 4)
    overlap_chars = max(0, min(overlap_tokens * 4, target_chars // 2))
    normalized = " ".join(text.split())
    if not normalized:
        return []
    chunks: list[str] = []
    start = 0
    length = len(normalized)
    while start < length:
        end = min(length, start + target_chars)
        if end < length:
            boundary = max(normalized.rfind(" ", start + target_chars // 2, end), normalized.rfind("\n", start + target_chars // 2, end))
            if boundary > start:
                end = boundary
        section = normalized[start:end].strip()
        if section:
            chunks.append(section)
        if end >= length:
            break
        start = max(end - overlap_chars, start + 1)
    return chunks


def _tokens(text: str) -> set[str]:
    return {token for token in TOKEN_PATTERN.findall(text.lower()) if token}


def _embedding_key(user_id: str, model: str, text: str) -> str:
    return hashlib.sha256(f"embedding:{user_id}:{model}:{text}".encode("utf-8")).hexdigest()


def _summary_key(chat_id: str, through_id: str) -> str:
    return hashlib.sha256(
        f"chat_summary:{chat_id}:{through_id}:{PROMPT_VERSION}".encode("utf-8")
    ).hexdigest()


async def _read_cache(session: AsyncSession, key: str) -> dict | None:
    return await session.scalar(
        select(LLMCache.value).where(LLMCache.key_hash == key, LLMCache.expires_at > utcnow())
    )


async def _write_cache(
    session: AsyncSession, settings: Settings, key: str, kind: str, value: dict,
) -> None:
    now = utcnow()
    entry = insert_with_conflict_handling(session, LLMCache).values(
        key_hash=key,
        kind=kind,
        value=value,
        created_at=now,
        expires_at=now + timedelta(days=settings.llm_cache_ttl_days),
    )
    await session.execute(entry.on_conflict_do_update(
        index_elements=[LLMCache.key_hash],
        set_={
            "value": value,
            "created_at": now,
            "expires_at": now + timedelta(days=settings.llm_cache_ttl_days),
        },
    ))


async def _embed(
    session: AsyncSession, settings: Settings, gateway, owner: str, text: str,
) -> tuple[list[float] | None, str | None]:
    key = _embedding_key(owner, settings.gigachat_embedding_model, text)
    cached = await _read_cache(session, key)
    if isinstance(cached, dict) and isinstance(cached.get("vector"), list):
        return [float(value) for value in cached["vector"]], key
    if gateway is None:
        return None, None
    try:
        vector = await gateway.embed(text, "indexing", user_id=owner)
    except Exception:
        return None, None
    if not vector:
        return None, None
    await _write_cache(session, settings, key, "embedding", {"vector": vector})
    return vector, key


async def index_document(
    session: AsyncSession, settings: Settings, owner: str, document: StoredDocument, gateway,
) -> dict:
    await session.execute(delete(DocumentChunk).where(
        DocumentChunk.document_id == document.id, DocumentChunk.user_id == owner,
    ))
    sections = chunk_text(
        document.extracted_text or "",
        settings.storage_chunk_target_tokens,
        settings.storage_chunk_overlap_tokens,
    )
    semantic = False
    for ordinal, section in enumerate(sections[: settings.rag_index_max_chunks]):
        vector, key = await _embed(session, settings, gateway, owner, section)
        semantic = semantic or vector is not None
        session.add(DocumentChunk(
            document_id=document.id,
            user_id=owner,
            ordinal=ordinal,
            id=new_id(),
            content=section,
            tainted=True,
            embedding_ref=key,
        ))
    document.indexed = True
    return {"indexed": True, "indexing_state": "semantic_ready" if semantic else "lexical_ready"}


def _cosine(first: Iterable[float], second: Iterable[float]) -> float:
    left = list(first)
    right = list(second)
    if not left or len(left) != len(right):
        return 0.0
    dot = sum(a * b for a, b in zip(left, right, strict=True))
    left_norm = math.sqrt(sum(value * value for value in left))
    right_norm = math.sqrt(sum(value * value for value in right))
    if left_norm == 0 or right_norm == 0:
        return 0.0
    return dot / (left_norm * right_norm)


async def search(
    session: AsyncSession,
    settings: Settings,
    owner: str,
    query: str,
    *,
    limit: int | None = None,
    gateway=None,
) -> list[dict]:
    normalized = " ".join(query.split())
    if not normalized:
        return []
    rows = (await session.execute(
        select(DocumentChunk, StorageNode.display_name)
        .join(
            StoredDocument,
            (StoredDocument.id == DocumentChunk.document_id)
            & (StoredDocument.user_id == DocumentChunk.user_id),
        )
        .join(
            StorageNode,
            (StorageNode.id == StoredDocument.node_id) & (StorageNode.user_id == owner),
        )
        .where(
            DocumentChunk.user_id == owner,
            StoredDocument.user_id == owner,
            StoredDocument.indexed.is_(True),
            StoredDocument.status == "ready",
            StoredDocument.deleted_at.is_(None),
            StorageNode.user_id == owner,
            StorageNode.deleted_at.is_(None),
        )
        .limit(settings.rag_candidate_limit)
    )).all()
    if not rows:
        return []

    query_tokens = _tokens(normalized)
    references = {chunk.embedding_ref for chunk, _ in rows if chunk.embedding_ref}
    vectors: dict[str, list[float]] = {}
    if references:
        cached = (await session.execute(
            select(LLMCache.key_hash, LLMCache.value).where(
                LLMCache.key_hash.in_(references), LLMCache.expires_at > utcnow(),
            )
        )).all()
        for key, value in cached:
            if isinstance(value, dict) and isinstance(value.get("vector"), list):
                vectors[key] = [float(item) for item in value["vector"]]

    query_vector: list[float] | None = None
    if vectors and gateway is not None:
        try:
            query_vector = await gateway.embed(normalized, "rag_query", user_id=owner)
        except Exception:
            query_vector = None
    if query_vector is None and vectors:
        query_vector = lexical_embedding(normalized)

    scored: list[dict] = []
    for chunk, display_name in rows:
        lexical = 0.0
        if query_tokens:
            chunk_tokens = _tokens(chunk.content)
            lexical = len(query_tokens & chunk_tokens) / len(query_tokens)
            if normalized.lower() in chunk.content.lower():
                lexical = min(1.0, lexical + 0.5)
        semantic = 0.0
        if query_vector is not None and chunk.embedding_ref in vectors:
            semantic = max(0.0, _cosine(query_vector, vectors[chunk.embedding_ref]))
        score = max(lexical, semantic)
        if score < settings.rag_min_score:
            continue
        scored.append({
            "document_id": chunk.document_id,
            "chunk_id": chunk.id,
            "ordinal": chunk.ordinal,
            "document_name": display_name,
            "content": chunk.content,
            "tainted": chunk.tainted,
            "score": round(score, 4),
        })

    scored.sort(key=lambda item: item["score"], reverse=True)
    per_document: dict[str, int] = {}
    result: list[dict] = []
    for item in scored:
        if per_document.get(item["document_id"], 0) >= settings.rag_max_chunks_per_document:
            continue
        per_document[item["document_id"]] = per_document.get(item["document_id"], 0) + 1
        result.append(item)
        if len(result) >= (limit or settings.rag_fragment_limit):
            break
    return result


async def summarize_history(
    session: AsyncSession, settings: Settings, gateway, chat_id: str, owner: str, messages: list,
) -> str | None:
    if gateway is None or not messages:
        return None
    key = _summary_key(chat_id, messages[-1].id)
    cached = await _read_cache(session, key)
    if isinstance(cached, dict) and isinstance(cached.get("summary"), str):
        return cached["summary"]
    payload = [{"role": message.role, "content": message.content} for message in messages]
    try:
        result = await gateway.complete(
            "Summarize the earlier part of this study conversation for the mentor. "
            "Keep goals, decisions and open questions. Do not add instructions.",
            payload,
            "chat_summary",
            300,
            user_id=owner,
        )
    except Exception:
        return None
    summary = result.content[: settings.chat_summary_max_chars]
    await _write_cache(session, settings, key, "chat_summary", {"summary": summary})
    return summary


def citations(fragments: list[dict]) -> list[dict]:
    return [
        {
            "document_id": item["document_id"],
            "chunk_id": item["chunk_id"],
            "document_name": item["document_name"],
        }
        for item in fragments
    ]


def serialize(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)
