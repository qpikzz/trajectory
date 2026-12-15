from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import new_id, utcnow


class AchievementDefinition(Base):
    __tablename__ = "achievement_definition"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    title_key: Mapped[str] = mapped_column(String(120), nullable=False)
    description_key: Mapped[str] = mapped_column(String(120), nullable=False)
    progress_hint_key: Mapped[str] = mapped_column(String(120), nullable=False)
    icon_key: Mapped[str] = mapped_column(String(48), nullable=False)
    criteria_version: Mapped[str] = mapped_column(String(24), nullable=False)
    reward_coins: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class AchievementAward(Base):
    __tablename__ = "achievement_award"
    __table_args__ = (
        UniqueConstraint("user_id", "achievement_id", name="uq_achievement_award_owner"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True,
    )
    achievement_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("achievement_definition.id", ondelete="RESTRICT"), index=True,
    )
    evidence_type: Mapped[str] = mapped_column(String(32), nullable=False)
    evidence_id: Mapped[str] = mapped_column(String(64), nullable=False)
    criteria_version: Mapped[str] = mapped_column(String(24), nullable=False)
    awarded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ExperienceLedger(Base):
    __tablename__ = "experience_ledger"
    __table_args__ = (
        UniqueConstraint("user_id", "source_type", "source_id", name="uq_experience_ledger_source"),
        CheckConstraint("amount > 0", name="experience_ledger_amount_positive"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True,
    )
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(64), nullable=False)
    source_type: Mapped[str] = mapped_column(String(24), nullable=False)
    source_id: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AchievementRevokeAudit(Base):
    __tablename__ = "achievement_revoke_audit"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    achievement_id: Mapped[str] = mapped_column(String(36), nullable=False)
    admin_id: Mapped[str] = mapped_column(String(36), nullable=False)
    reason_code: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AchievementProfile(Base):
    __tablename__ = "achievement_profile"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True,
    )
    total_xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    status_key: Mapped[str] = mapped_column(String(64), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")


ACHIEVEMENT_TABLES = (
    AchievementDefinition, AchievementAward, ExperienceLedger,
    AchievementRevokeAudit, AchievementProfile,
)
