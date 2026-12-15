from __future__ import annotations

from datetime import datetime
from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base
from .models import new_id, utcnow


class Topic(Base):
    __tablename__ = "topic"
    __table_args__ = (
        ForeignKeyConstraint(
            ["subject_id", "user_id"], ["subject.id", "subject.user_id"], name="topic_subject_owner",
        ),
        UniqueConstraint("id", "user_id", name="topic_owner_key"),
        CheckConstraint("sort_order >= 0", name="topic_sort_order_valid"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True,
    )
    subject_id: Mapped[str] = mapped_column(String(36))
    parent_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    source_fragment: Mapped[str | None] = mapped_column(String(500), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False,
    )


class CurriculumImport(Base):
    __tablename__ = "curriculum_import"
    __table_args__ = (Index("ix_curriculum_import_owner_created", "user_id", "created_at"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    document_id: Mapped[str] = mapped_column(String(36), ForeignKey("stored_document.id", ondelete="RESTRICT"))
    source_type: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="queued")
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    parser_version: Mapped[str] = mapped_column(String(32), nullable=False)
    from_cache: Mapped[bool] = mapped_column(default=False, nullable=False)
    failure_code: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CurriculumProposal(Base):
    __tablename__ = "curriculum_proposal"
    __table_args__ = (
        CheckConstraint("decision IN ('accepted','edited','rejected','pending')", name="curriculum_proposal_decision"),
        Index("ix_curriculum_proposal_import", "import_id"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    import_id: Mapped[str] = mapped_column(String(36), ForeignKey("curriculum_import.id", ondelete="CASCADE"))
    subject_name: Mapped[str] = mapped_column(String(120), nullable=False)
    hours: Mapped[float | None]
    assessment: Mapped[str | None] = mapped_column(String(120))
    semester_label: Mapped[str | None] = mapped_column(String(80))
    source_fragment: Mapped[str | None] = mapped_column(String(500))
    confidence: Mapped[float] = mapped_column(default=0.5)
    priority_weight: Mapped[int | None]
    topics: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    decision: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class CurriculumCache(Base):
    __tablename__ = "curriculum_cache"
    __table_args__ = (UniqueConstraint("user_id", "cache_key", name="uq_curriculum_cache_owner_key"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    cache_key: Mapped[str] = mapped_column(String(128))
    result: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class SubjectMotivationCard(Base):
    __tablename__ = "subject_motivation_card"
    __table_args__ = (UniqueConstraint("user_id", "cache_key", name="uq_motivation_cache_owner_key"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    subject_id: Mapped[str] = mapped_column(String(36))
    cache_key: Mapped[str] = mapped_column(String(180))
    facts: Mapped[dict] = mapped_column(JSON, nullable=False)
    match_result: Mapped[dict] = mapped_column(JSON, nullable=False)
    content: Mapped[dict] = mapped_column(JSON, nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
