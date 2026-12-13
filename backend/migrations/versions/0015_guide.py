"""Store first-run guide progress and confirmed evidence."""

import sqlalchemy as sa
from alembic import op

revision = "0015_guide"
down_revision = "0015_storage_backend"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"


def upgrade() -> None:
    op.create_table(
        "guide_progress",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("guide_version", sa.String(24), primary_key=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("skipped_at", sa.DateTime(timezone=True)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("dismissed_at", sa.DateTime(timezone=True)),
        sa.Column("last_step_id", sa.String(32)),
    )
    op.create_table(
        "guide_step_event",
        sa.Column("user_id", sa.String(36), primary_key=True),
        sa.Column("guide_version", sa.String(24), primary_key=True),
        sa.Column("step_id", sa.String(32), primary_key=True),
        sa.Column("source_event_id", sa.String(64), nullable=False),
        sa.Column("evidence_type", sa.String(24), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ("user_id", "guide_version"),
            ("guide_progress.user_id", "guide_progress.guide_version"),
            ondelete="CASCADE",
        ),
    )
    if op.get_context().dialect.name == "postgresql":
        for table in ("guide_progress", "guide_step_event"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")


def downgrade() -> None:
    op.drop_table("guide_step_event")
    op.drop_table("guide_progress")
