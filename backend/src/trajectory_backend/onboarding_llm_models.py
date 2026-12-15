from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKeyConstraint, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import new_id, utcnow


class OnboardingLLMBudget(Base):
    __tablename__ = "onboarding_llm_budget"
    __table_args__ = (
        ForeignKeyConstraint(["user_id", "attempt"], ["onboarding_answers.user_id", "onboarding_answers.attempt"], ondelete="CASCADE"),
    )

    user_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    attempt: Mapped[int] = mapped_column(primary_key=True)
    calls: Mapped[int] = mapped_column(default=0, server_default="0")
    goal_calls: Mapped[int] = mapped_column(default=0, server_default="0")


class OnboardingClarification(Base):
    __tablename__ = "onboarding_clarification"
    __table_args__ = (
        ForeignKeyConstraint(["user_id", "attempt"], ["onboarding_answers.user_id", "onboarding_answers.attempt"], ondelete="CASCADE"),
        UniqueConstraint("user_id", "attempt", "field", "text_hash", name="onboarding_clarification_input"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36))
    attempt: Mapped[int]
    field: Mapped[str] = mapped_column(String(20))
    text_hash: Mapped[str] = mapped_column(String(64))
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LLMCache(Base):
    __tablename__ = "llm_cache"

    key_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(20))
    value: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    hit_count: Mapped[int] = mapped_column(default=0, server_default="0")
    user_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
