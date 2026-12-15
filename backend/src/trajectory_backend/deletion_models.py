from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class DeletionJob(Base):
    __tablename__ = "deletion_job"
    __table_args__ = (
        Index(
            "uq_deletion_job_active", "user_id", unique=True,
            sqlite_where=text("status IN ('scheduled', 'running')"),
            postgresql_where=text("status IN ('scheduled', 'running')"),
        ),
        Index("ix_deletion_job_due", "status", "execute_after"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    execute_after: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(16), default="scheduled")
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    step_state: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    failure_code: Mapped[str | None] = mapped_column(String(64), nullable=True)


class DeletionCancelToken(Base):
    __tablename__ = "deletion_cancel_token"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    deletion_job_id: Mapped[str] = mapped_column(
        ForeignKey("deletion_job.id", ondelete="CASCADE"), index=True,
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DeletionReceipt(Base):
    __tablename__ = "deletion_receipt"

    event_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    result_code: Mapped[str] = mapped_column(String(32))
    retention_policy_version: Mapped[str] = mapped_column(String(64))
