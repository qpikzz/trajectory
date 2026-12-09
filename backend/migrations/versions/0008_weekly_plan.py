"""Store one weekly plan and its draft per user."""

import sqlalchemy as sa
from alembic import op

revision = "0008_weekly_plan"
down_revision = "0007_manual_schedule"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "weekly_plan",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("version", sa.Integer(), server_default="0", nullable=False),
        sa.Column("confirmed", sa.JSON()),
        sa.Column("proposal_id", sa.String(36), unique=True),
        sa.Column("proposal", sa.JSON()),
        sa.UniqueConstraint("user_id", "week_start", name="weekly_plan_owner_week"),
    )
    if op.get_context().dialect.name == "postgresql":
        op.execute("ALTER TABLE weekly_plan ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE weekly_plan FORCE ROW LEVEL SECURITY")
        op.execute(
            "CREATE POLICY weekly_plan_owner ON weekly_plan "
            "USING (user_id = nullif(current_setting('trajectory.schedule_user_id', true), '')) "
            "WITH CHECK (user_id = nullif(current_setting('trajectory.schedule_user_id', true), ''))"
        )


def downgrade() -> None:
    op.drop_table("weekly_plan")
