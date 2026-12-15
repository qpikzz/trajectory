from dataclasses import dataclass
from datetime import UTC, datetime
from statistics import mean
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..document_models import StoredDocument
from ..errors import not_found
from ..knowledge_models import TopicMastery
from ..models import StorageNode
from ..schedule_models import Subject
from ..storage_models import DocumentChunk


@dataclass(frozen=True)
class Topic:
    id: str
    subject_id: str
    name: str
    document_id: str
    source_available: bool


def as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def catalog(session: AsyncSession, owner: str, subject_id: str | None = None):
    statement = select(Subject.id).where(Subject.user_id == owner)
    if subject_id is not None:
        statement = statement.where(Subject.id == subject_id)
    subjects = set(await session.scalars(statement))
    if subject_id is not None and not subjects:
        raise not_found()
    has_chunk = select(DocumentChunk.id).where(
        DocumentChunk.user_id == owner, DocumentChunk.document_id == StoredDocument.id,
    ).exists()
    available = StoredDocument.indexed.is_(True) & (StoredDocument.status == "ready") & has_chunk
    rows = (await session.execute(
        select(StoredDocument.id, StorageNode.subject_ids, StorageNode.display_name, available)
        .join(StorageNode, StoredDocument.node_id == StorageNode.id)
        .where(StoredDocument.user_id == owner, StorageNode.user_id == owner,
               StoredDocument.deleted_at.is_(None), StorageNode.deleted_at.is_(None))
    )).all()
    topics = {}
    for document_id, linked_subject_ids, name, source_available in rows:
        for linked_subject_id in subjects.intersection(linked_subject_ids):
            topic_id = str(uuid5(NAMESPACE_URL, f"trajectory:knowledge:{linked_subject_id}:{document_id}"))
            topics[topic_id] = Topic(topic_id, linked_subject_id, name, document_id, source_available)
    return subjects, topics


async def load_chunks(session: AsyncSession, owner: str, topic: Topic) -> list[DocumentChunk]:
    return list(await session.scalars(select(DocumentChunk).join(
        StoredDocument, DocumentChunk.document_id == StoredDocument.id,
    ).where(
        DocumentChunk.user_id == owner, StoredDocument.user_id == owner,
        StoredDocument.id == topic.document_id, StoredDocument.deleted_at.is_(None),
        StoredDocument.indexed.is_(True), StoredDocument.status == "ready",
    ).order_by(DocumentChunk.ordinal).limit(12)))


async def mastery_rows(session: AsyncSession, owner: str, topic_ids) -> dict[str, TopicMastery]:
    if not topic_ids:
        return {}
    rows = await session.scalars(select(TopicMastery).where(TopicMastery.user_id == owner))
    return {row.topic_id: row for row in rows if row.topic_id in topic_ids}


def mastery_view(topic_id: str, row: TopicMastery | None, settings: Settings) -> dict:
    return {
        "topic_id": topic_id, "mastery": row.value if row else None,
        "qualified_checks": row.qualified_checks if row else 0,
        "last_checked_at": as_utc(row.last_checked_at).isoformat() if row else None,
        "next_review_at": as_utc(row.next_review_at).isoformat() if row else None,
        "review_step": row.review_step if row else 0,
        "mastered": bool(row and row.value >= settings.mastery_threshold and row.qualified_checks >= settings.mastery_min_checks),
    }


async def get_mastery(session, owner, settings, topic_ids=(), subject_id=None) -> dict:
    subjects, topics = await catalog(session, owner, subject_id)
    if set(topic_ids) - topics.keys():
        raise not_found()
    data = await mastery_rows(session, owner, topics)
    aggregates = []
    for key in sorted(subjects):
        matching = [topic.id for topic in topics.values() if topic.subject_id == key]
        values = [data[topic_id].value for topic_id in matching if topic_id in data]
        aggregates.append({
            "subject_id": key, "mastery": mean(values) if values else None,
            "assessed_topics": len(values), "total_topics": len(matching),
        })
    return {"subjects": aggregates, "topics": [
        mastery_view(topic_id, data.get(topic_id), settings) for topic_id in (topic_ids or sorted(topics))
    ]}
