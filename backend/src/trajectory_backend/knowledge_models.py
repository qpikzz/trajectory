from datetime import datetime

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import new_id, utcnow


class CheckSession(Base):
    __tablename__ = "check_session"
    __table_args__ = (UniqueConstraint("id", "user_id", name="check_session_owner_key"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    topic_ids: Mapped[list[str]] = mapped_column(JSON)
    source: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(16), default="ready")
    version: Mapped[int] = mapped_column(default=1)
    plan_task_id: Mapped[str | None] = mapped_column(String(36))
    plan_task_version: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CheckQuestion(Base):
    __tablename__ = "check_question"
    __table_args__ = (
        ForeignKeyConstraint(("session_id", "user_id"), ("check_session.id", "check_session.user_id"), ondelete="CASCADE"),
        UniqueConstraint("id", "user_id", name="check_question_owner_key"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    session_id: Mapped[str] = mapped_column(String(36), index=True)
    user_id: Mapped[str] = mapped_column(String(36), index=True)
    topic_id: Mapped[str] = mapped_column(String(36))
    ordinal: Mapped[int]
    chunk_id: Mapped[str] = mapped_column(String(36))
    document_id: Mapped[str] = mapped_column(String(36))
    fingerprint: Mapped[str] = mapped_column(String(64))
    generation_version: Mapped[str] = mapped_column(String(24))
    definition: Mapped[dict] = mapped_column(JSON)


class CheckAttempt(Base):
    __tablename__ = "check_attempt"
    __table_args__ = (
        ForeignKeyConstraint(("session_id", "user_id"), ("check_session.id", "check_session.user_id"), ondelete="CASCADE"),
        UniqueConstraint("session_id", "user_id", name="check_attempt_once"),
        CheckConstraint("score BETWEEN 0 AND 1", name="check_attempt_score"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    session_id: Mapped[str] = mapped_column(String(36))
    user_id: Mapped[str] = mapped_column(String(36), index=True)
    score: Mapped[float]
    source_hash: Mapped[str] = mapped_column(String(64))
    result: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class QuestionAttempt(Base):
    __tablename__ = "question_attempt"
    __table_args__ = (
        ForeignKeyConstraint(("question_id", "user_id"), ("check_question.id", "check_question.user_id"), ondelete="CASCADE"),
        UniqueConstraint("question_id", name="question_attempt_once"),
        CheckConstraint("score BETWEEN 0 AND 1", name="question_attempt_score"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    question_id: Mapped[str] = mapped_column(String(36), index=True)
    user_id: Mapped[str] = mapped_column(String(36), index=True)
    answer_payload: Mapped[str | list[str]] = mapped_column(JSON)
    answer_hash: Mapped[str] = mapped_column(String(64))
    score: Mapped[float]
    feedback: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TopicMastery(Base):
    __tablename__ = "topic_mastery"
    __table_args__ = (CheckConstraint("value BETWEEN 0 AND 1", name="topic_mastery_value"),)

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    topic_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    value: Mapped[float]
    qualified_checks: Mapped[int] = mapped_column(default=0)
    last_qualified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    next_review_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    review_step: Mapped[int] = mapped_column(default=0)
    version: Mapped[int] = mapped_column(default=1)


class QuestionCache(Base):
    __tablename__ = "question_cache"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    cache_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    result: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


KNOWLEDGE_TABLES = (CheckSession, CheckQuestion, CheckAttempt, QuestionAttempt, TopicMastery, QuestionCache)
