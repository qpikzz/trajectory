from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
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
        CheckConstraint("privacy_mode IN ('private', 'link')", name="user_profile_privacy"),
        UniqueConstraint("share_token_hash", name="uq_user_profiles_share_token_hash"),
    )

    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    avatar_id: Mapped[str] = mapped_column(String(8), server_default="avatar_1")
    theme_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("profile_themes.id", name="fk_user_profiles_theme"), server_default="theme_default",
    )
    background_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("profile_backgrounds.id", name="fk_user_profiles_background"), nullable=True,
    )
    frame_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("profile_frames.id", name="fk_user_profiles_frame"), nullable=True,
    )
    privacy_mode: Mapped[str] = mapped_column(String(8), server_default="private")
    share_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    share_token_created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    username_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class ProfileTheme(Base):
    __tablename__ = "profile_themes"
    __table_args__ = (
        CheckConstraint(
            "required_plan IS NULL OR required_plan IN ('plus', 'pro')",
            name="profile_theme_required_plan",
        ),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name_key: Mapped[str] = mapped_column(String(128), nullable=False)
    background_token: Mapped[str] = mapped_column(String(64), nullable=False)
    accent_token: Mapped[str] = mapped_column(String(64), nullable=False)
    frame_token: Mapped[str] = mapped_column(String(64), nullable=False)
    required_plan: Mapped[str | None] = mapped_column(String(8), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class ProfileBackground(Base):
    __tablename__ = "profile_backgrounds"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    asset_key: Mapped[str] = mapped_column(String(64), nullable=False)
    required_plan: Mapped[str | None] = mapped_column(String(8), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class ProfileFrame(Base):
    __tablename__ = "profile_frames"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    asset_key: Mapped[str] = mapped_column(String(64), nullable=False)
    required_plan: Mapped[str | None] = mapped_column(String(8), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class ProfileAvatar(Base):
    __tablename__ = "profile_avatars"

    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    asset_path: Mapped[str] = mapped_column(String(128), nullable=False)
    alt_text_key: Mapped[str] = mapped_column(String(128), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class ProfileShowcase(Base):
    __tablename__ = "profile_showcase"
    __table_args__ = (Index("ix_profile_showcase_owner_position", "user_id", "position"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    achievement_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class UsernameHistory(Base):
    __tablename__ = "username_history"
    __table_args__ = (
        UniqueConstraint("username", name="uq_username_history_username"),
        Index("ix_username_history_owner_reserved", "user_id", "reserved_until"),
    )

    username: Mapped[str] = mapped_column(String(20), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    released_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reserved_until: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
