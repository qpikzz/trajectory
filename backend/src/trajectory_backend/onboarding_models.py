from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import new_id, utcnow


class InterestArea(Base):
    __tablename__ = "interest_areas"
    __table_args__ = (
        CheckConstraint(
            '"group" IN (\'stem\', \'humanities\', \'creative\', \'practical\', \'custom\')',
            name="interest_area_group",
        ),
        Index("ix_interest_areas_active_sort", "is_active", "sort_order"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name_key: Mapped[str] = mapped_column(String(128), nullable=False)
    group: Mapped[str] = mapped_column(String(16), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_custom: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class StudentType(Base):
    __tablename__ = "student_types"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name_key: Mapped[str] = mapped_column(String(128), nullable=False)
    description_key: Mapped[str] = mapped_column(String(128), nullable=False)
    signals: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    advice_principles: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    load_guide: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class OnboardingProgress(Base):
    __tablename__ = "onboarding_progress"
    __table_args__ = (
        CheckConstraint(
            "status IN ('not_started', 'in_progress', 'completed')",
            name="onboarding_progress_status",
        ),
        CheckConstraint("current_step BETWEEN 1 AND 9", name="onboarding_progress_step"),
        CheckConstraint("attempt >= 1", name="onboarding_progress_attempt"),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    attempt: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    current_step: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_restart_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="not_started")


class OnboardingAnswers(Base):
    __tablename__ = "onboarding_answers"
    __table_args__ = (
        CheckConstraint("attempt >= 1", name="onboarding_answers_attempt"),
        CheckConstraint(
            "goal_status IS NULL OR goal_status IN ('defined', 'undefined')",
            name="onboarding_answers_goal_status",
        ),
        CheckConstraint(
            "goal_source IS NULL OR goal_source IN ('user', 'suggestion')",
            name="onboarding_answers_goal_source",
        ),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    attempt: Mapped[int] = mapped_column(Integer, primary_key=True)
    who_type: Mapped[str | None] = mapped_column(String(16), nullable=True)
    who_other: Mapped[str | None] = mapped_column(Text, nullable=True)
    interest_area_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    custom_interest: Mapped[str | None] = mapped_column(Text, nullable=True)
    primary_interest_area_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    goal_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    goal_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    goal_source: Mapped[str | None] = mapped_column(String(16), nullable=True)
    study_time: Mapped[str | None] = mapped_column(String(16), nullable=True)
    study_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    study_comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    tone: Mapped[str | None] = mapped_column(String(16), nullable=True)
    extra_info: Mapped[str | None] = mapped_column(Text, nullable=True)
    clarification_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class UserGoal(Base):
    __tablename__ = "user_goals"
    __table_args__ = (UniqueConstraint("user_id", "attempt", name="uq_user_goals_user_attempt"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    attempt: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    goal_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    goal_status: Mapped[str] = mapped_column(String(16), nullable=False, default="undefined")
    goal_source: Mapped[str | None] = mapped_column(String(16), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class StudentProfile(Base):
    __tablename__ = "student_profile"
    __table_args__ = (
        CheckConstraint(
            "source IS NULL OR source IN ('llm', 'fallback')",
            name="student_profile_source",
        ),
        CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name="student_profile_confidence",
        ),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    type_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("student_types.id"), nullable=True
    )
    birth_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    confidence: Mapped[float | None] = mapped_column(Numeric(3, 2), nullable=True)
    source: Mapped[str | None] = mapped_column(String(16), nullable=True)
    classified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    model_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    prompt_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    next_reclassify_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
