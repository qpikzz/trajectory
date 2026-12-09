from __future__ import annotations

from datetime import date, datetime, time

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, String, UniqueConstraint
from sqlalchemy.orm import Mapped, declared_attr, mapped_column

from .db import Base
from .models import new_id


class OwnedScheduleRecord:
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(default=1, server_default="1")

    @declared_attr.directive
    def __mapper_args__(cls):
        return {"version_id_col": cls.version}


class Subject(OwnedScheduleRecord, Base):
    __tablename__ = "subject"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="subject_owner_key"),
        CheckConstraint("priority_weight BETWEEN 1 AND 5", name="subject_weight_valid"),
    )

    name: Mapped[str] = mapped_column(String(120))
    priority_weight: Mapped[int]


class Semester(OwnedScheduleRecord, Base):
    __tablename__ = "semester"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="semester_owner_key"),
        CheckConstraint("start_date <= end_date", name="semester_dates_valid"),
        CheckConstraint("first_week_parity IN ('odd', 'even')", name="semester_parity_valid"),
    )

    start_date: Mapped[date]
    end_date: Mapped[date]
    first_week_parity: Mapped[str] = mapped_column(String(4))


class SchedulePattern(OwnedScheduleRecord, Base):
    __tablename__ = "schedule_pattern"
    __table_args__ = (
        ForeignKeyConstraint(["subject_id", "user_id"], ["subject.id", "subject.user_id"], name="pattern_subject_owner"),
        ForeignKeyConstraint(["semester_id", "user_id"], ["semester.id", "semester.user_id"], name="pattern_semester_owner"),
        CheckConstraint("weekday BETWEEN 1 AND 7", name="pattern_weekday_valid"),
        CheckConstraint("start_time < end_time", name="pattern_times_valid"),
        CheckConstraint("parity IN ('every', 'even', 'odd')", name="pattern_parity_valid"),
    )

    subject_id: Mapped[str] = mapped_column(String(36))
    semester_id: Mapped[str] = mapped_column(String(36))
    weekday: Mapped[int]
    start_time: Mapped[time]
    end_time: Mapped[time]
    parity: Mapped[str] = mapped_column(String(5))
    place: Mapped[str] = mapped_column(String(120), default="", server_default="")


class Deadline(OwnedScheduleRecord, Base):
    __tablename__ = "deadline"
    __table_args__ = (
        ForeignKeyConstraint(["subject_id", "user_id"], ["subject.id", "subject.user_id"], name="deadline_subject_owner"),
        CheckConstraint("weight BETWEEN 1 AND 5", name="deadline_weight_valid"),
    )

    subject_id: Mapped[str] = mapped_column(String(36))
    title: Mapped[str] = mapped_column(String(120))
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    weight: Mapped[int]
