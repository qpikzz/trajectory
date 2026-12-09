from __future__ import annotations

from datetime import date

from sqlalchemy import JSON, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import new_id


class WeeklyPlan(Base):
    __tablename__ = "weekly_plan"
    __table_args__ = (UniqueConstraint("user_id", "week_start", name="weekly_plan_owner_week"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"))
    week_start: Mapped[date]
    version: Mapped[int] = mapped_column(default=0, server_default="0")
    confirmed: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    proposal_id: Mapped[str | None] = mapped_column(String(36), unique=True)
    proposal: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
