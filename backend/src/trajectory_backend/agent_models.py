from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class AgentAction(Base):
    __tablename__ = "agent_action"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    chat_id: Mapped[str] = mapped_column(String(36), ForeignKey("chats.id", ondelete="CASCADE"), index=True)
    message_id: Mapped[str | None] = mapped_column(String(36))
    tool: Mapped[str] = mapped_column(String(32))
    arguments: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    before: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    after: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    tainted: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    actor: Mapped[str] = mapped_column(String(16), default="agent")
    status: Mapped[str] = mapped_column(String(24), default="applied")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rolled_back_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rollback_action_id: Mapped[str | None] = mapped_column(String(36))


class AgentActionConfirmation(Base):
    __tablename__ = "agent_action_confirmation"

    action_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("agent_action.id", ondelete="CASCADE"), primary_key=True,
    )
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(16))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AgentPersonalization(Base):
    __tablename__ = "agent_personalization"

    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    description: Mapped[str | None] = mapped_column(Text)
    preferences: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    token_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
