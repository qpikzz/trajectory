from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, DDL, ForeignKey, Integer, String, event
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import new_id, utcnow


class AdminReauth(Base):
    """One outstanding challenge or single-use proof per session and action."""

    __tablename__ = "admin_reauth"
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id", ondelete="CASCADE"), primary_key=True)
    action: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    code_hmac: Mapped[str | None] = mapped_column(String(64))
    token_hash: Mapped[str | None] = mapped_column(String(64))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PlanChangeAudit(Base):
    __tablename__ = "plan_change_audit"
    __table_args__ = (
        CheckConstraint("old_plan IN ('free','plus','pro') AND new_plan IN ('free','plus','pro') "
                        "AND old_plan <> new_plan", name="plan_change_distinct"),
        CheckConstraint("reason_code IN ('pilot','support','correction')", name="plan_change_reason"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    actor_ref: Mapped[str] = mapped_column(String(64))
    target_ref: Mapped[str] = mapped_column(String(64))
    old_plan: Mapped[str] = mapped_column(String(8))
    new_plan: Mapped[str] = mapped_column(String(8))
    reason_code: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# Local SQLite creates metadata directly, without running PostgreSQL migrations.
for operation in ("UPDATE", "DELETE"):
    event.listen(PlanChangeAudit.__table__, "after_create", DDL(
        f"CREATE TRIGGER plan_audit_no_{operation.lower()} BEFORE {operation} ON plan_change_audit "
        "BEGIN SELECT RAISE(ABORT, 'append-only'); END"
    ).execute_if(dialect="sqlite"))
