"""progress stats: daily activity, rest reports and private cache

Revision ID: 0028_progress_stats
Revises: 0027_merge_deletion_billing
Create Date: 2026-12-15 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0028_progress_stats"
down_revision: Union[str, Sequence[str], None] = "0027_merge_deletion_billing"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
OWNER_TABLES = ("daily_activity", "daily_activity_event", "plan_rest_report", "stats_cache")


def upgrade() -> None:
    op.create_table(
        "daily_activity",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "date"),
    )
    op.create_index("ix_daily_activity_owner_date", "daily_activity", ["user_id", "date"])
    op.create_table(
        "daily_activity_event",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("source_type", sa.String(length=16), nullable=False),
        sa.Column("source_id", sa.String(length=36), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "source_type", "source_id", name="daily_activity_event_source"),
    )
    op.create_index("ix_daily_activity_event_user_id", "daily_activity_event", ["user_id"])
    op.create_index("ix_daily_activity_event_owner_date", "daily_activity_event", ["user_id", "date"])
    op.create_table(
        "plan_rest_report",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("plan_task_id", sa.String(length=36), nullable=False),
        sa.Column("kept", sa.Boolean(), nullable=False),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.CheckConstraint("version >= 1", name="plan_rest_report_version"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "plan_task_id"),
    )
    op.create_table(
        "stats_cache",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("period_key", sa.String(length=64), nullable=False),
        sa.Column("data_version", sa.String(length=64), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "period_key"),
    )
    if op.get_context().dialect.name == "postgresql":
        for table in OWNER_TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")


def downgrade() -> None:
    op.drop_table("stats_cache")
    op.drop_table("plan_rest_report")
    op.drop_index("ix_daily_activity_event_owner_date", table_name="daily_activity_event")
    op.drop_index("ix_daily_activity_event_user_id", table_name="daily_activity_event")
    op.drop_table("daily_activity_event")
    op.drop_index("ix_daily_activity_owner_date", table_name="daily_activity")
    op.drop_table("daily_activity")
