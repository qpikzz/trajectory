from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class UserProfile(Base):
    __tablename__ = "user_profiles"
    __table_args__ = (
        CheckConstraint(
            "avatar_id IN ('avatar_1', 'avatar_2', 'avatar_3', 'avatar_4')",
            name="user_profile_avatar",
        ),
        CheckConstraint("privacy_mode = 'private'", name="user_profile_privacy"),
    )

    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    avatar_id: Mapped[str] = mapped_column(String(8), server_default="avatar_1")
    privacy_mode: Mapped[str] = mapped_column(String(8), server_default="private")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
