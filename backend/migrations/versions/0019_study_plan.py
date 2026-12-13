"""Study plan entities: plans, weekly budgets, tasks and task versions."""

import sqlalchemy as sa
from alembic import op

revision = "0019_study_plan"
down_revision = "0018_chats_multi"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
TABLES = ("study_plan", "plan_week_budget", "plan_task", "plan_task_version")


def upgrade() -> None:
    op.create_table(
        "study_plan",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("horizon", sa.String(8), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("goal_version", sa.String(64)),
        sa.Column("generated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "horizon", "start_date", name="study_plan_owner_horizon"),
        sa.UniqueConstraint("id", "user_id", name="study_plan_owner_key"),
    )
    op.create_index("ix_study_plan_user_id", "study_plan", ["user_id"])

    op.create_table(
        "plan_week_budget",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("plan_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("subject_id", sa.String(36), nullable=False),
        sa.Column("budget_minutes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("milestone_topic_ids", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(
            ("plan_id", "user_id"), ("study_plan.id", "study_plan.user_id"), ondelete="CASCADE",
        ),
        sa.UniqueConstraint("plan_id", "week_start", "subject_id", name="plan_week_budget_subject"),
    )

    op.create_table(
        "plan_task",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("plan_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("subject_id", sa.String(36)),
        sa.Column("topic_id", sa.String(36)),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("estimated_minutes", sa.Integer(), nullable=False),
        sa.Column("actual_minutes", sa.Integer()),
        sa.Column("priority_score", sa.Float(), nullable=False, server_default="0"),
        sa.Column("is_pinned", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("status", sa.String(16), nullable=False, server_default="todo"),
        sa.Column("source", sa.String(16), nullable=False, server_default="system"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("evidence_attempt_id", sa.String(36)),
        sa.ForeignKeyConstraint(
            ("plan_id", "user_id"), ("study_plan.id", "study_plan.user_id"), ondelete="CASCADE",
        ),
        sa.UniqueConstraint("id", "user_id", name="plan_task_owner_key"),
    )
    op.create_index("ix_plan_task_user_id", "plan_task", ["user_id"])
    op.create_index("ix_plan_task_owner_start", "plan_task", ["user_id", "starts_at"])

    op.create_table(
        "plan_task_version",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("task_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("snapshot", sa.JSON(), nullable=False),
        sa.Column("editor", sa.String(16), nullable=False, server_default="user"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ("task_id", "user_id"), ("plan_task.id", "plan_task.user_id"), ondelete="CASCADE",
        ),
        sa.UniqueConstraint("task_id", "user_id", "version", name="plan_task_version_unique"),
    )
    op.create_index("ix_plan_task_version_user_id", "plan_task_version", ["user_id"])

    if op.get_context().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")


def downgrade() -> None:
    if op.get_context().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f"DROP POLICY user_owner ON {table}")
    op.drop_index("ix_plan_task_version_user_id", table_name="plan_task_version")
    op.drop_table("plan_task_version")
    op.drop_index("ix_plan_task_owner_start", table_name="plan_task")
    op.drop_index("ix_plan_task_user_id", table_name="plan_task")
    op.drop_table("plan_task")
    op.drop_table("plan_week_budget")
    op.drop_index("ix_study_plan_user_id", table_name="study_plan")
    op.drop_table("study_plan")
