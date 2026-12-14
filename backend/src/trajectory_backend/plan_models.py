from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    JSON, Boolean, DateTime, Float, ForeignKey, ForeignKeyConstraint, Integer, String, Text,
    UniqueConstraint, false,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import new_id, utcnow


class StudyPlan(Base):
    __tablename__ = "study_plan"
    __table_args__ = (
        UniqueConstraint("user_id", "horizon", "start_date", name="study_plan_owner_horizon"),
        UniqueConstraint("id", "user_id", name="study_plan_owner_key"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    horizon: Mapped[str] = mapped_column(String(8))
    start_date: Mapped[date]
    end_date: Mapped[date]
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    status: Mapped[str] = mapped_column(String(16), default="active", server_default="active")
    goal_version: Mapped[str | None] = mapped_column(String(64))
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PlanWeekBudget(Base):
    __tablename__ = "plan_week_budget"
    __table_args__ = (
        UniqueConstraint("plan_id", "week_start", "subject_id", name="plan_week_budget_subject"),
        ForeignKeyConstraint(("plan_id", "user_id"), ("study_plan.id", "study_plan.user_id"), ondelete="CASCADE"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    plan_id: Mapped[str] = mapped_column(String(36))
    user_id: Mapped[str] = mapped_column(String(36))
    week_start: Mapped[date]
    subject_id: Mapped[str] = mapped_column(String(36))
    budget_minutes: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    milestone_topic_ids: Mapped[list[str]] = mapped_column(JSON, default=list)


class PlanTask(Base):
    __tablename__ = "plan_task"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="plan_task_owner_key"),
        ForeignKeyConstraint(("plan_id", "user_id"), ("study_plan.id", "study_plan.user_id"), ondelete="CASCADE"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    plan_id: Mapped[str] = mapped_column(String(36))
    user_id: Mapped[str] = mapped_column(String(36), index=True)
    subject_id: Mapped[str | None] = mapped_column(String(36))
    topic_id: Mapped[str | None] = mapped_column(String(36))
    kind: Mapped[str] = mapped_column(String(16))
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    estimated_minutes: Mapped[int] = mapped_column(Integer)
    actual_minutes: Mapped[int | None] = mapped_column(Integer)
    priority_score: Mapped[float] = mapped_column(Float, default=0.0)
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    status: Mapped[str] = mapped_column(String(16), default="todo", server_default="todo")
    source: Mapped[str] = mapped_column(String(16), default="system", server_default="system")
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    evidence_attempt_id: Mapped[str | None] = mapped_column(String(36))


class PlanTaskVersion(Base):
    __tablename__ = "plan_task_version"
    __table_args__ = (
        ForeignKeyConstraint(("task_id", "user_id"), ("plan_task.id", "plan_task.user_id"), ondelete="CASCADE"),
        UniqueConstraint("task_id", "user_id", "version", name="plan_task_version_unique"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    task_id: Mapped[str] = mapped_column(String(36))
    user_id: Mapped[str] = mapped_column(String(36), index=True)
    version: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)
    editor: Mapped[str] = mapped_column(String(16), default="user")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
