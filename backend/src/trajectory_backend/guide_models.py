from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, ForeignKeyConstraint, String
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class GuideProgress(Base):
    __tablename__ = "guide_progress"

    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    guide_version: Mapped[str] = mapped_column(String(24), primary_key=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    skipped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    dismissed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_step_id: Mapped[str | None] = mapped_column(String(32))


class GuideStepEvent(Base):
    __tablename__ = "guide_step_event"
    __table_args__ = (
        ForeignKeyConstraint(
            ("user_id", "guide_version"),
            ("guide_progress.user_id", "guide_progress.guide_version"),
            ondelete="CASCADE",
        ),
    )

    user_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    guide_version: Mapped[str] = mapped_column(String(24), primary_key=True)
    step_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    source_event_id: Mapped[str] = mapped_column(String(64))
    evidence_type: Mapped[str] = mapped_column(String(24))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
