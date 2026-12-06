"""Create onboarding tables and seed catalogs."""

from alembic import op
import sqlalchemy as sa

from trajectory_backend.onboarding_catalog import INTEREST_AREAS, STUDENT_TYPES

revision = "0003_onboarding"
down_revision = "0002_admin_bootstrap"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "interest_areas",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("slug", sa.String(length=64), nullable=False),
        sa.Column("name_key", sa.String(length=128), nullable=False),
        sa.Column("group", sa.String(length=16), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("is_custom", sa.Boolean(), nullable=False),
        sa.CheckConstraint(
            '"group" IN (\'stem\', \'humanities\', \'creative\', \'practical\', \'custom\')',
            name="interest_area_group",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
        if_not_exists=True,
    )
    op.create_index(
        "ix_interest_areas_active_sort",
        "interest_areas",
        ["is_active", "sort_order"],
        if_not_exists=True,
    )
    op.create_table(
        "student_types",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("name_key", sa.String(length=128), nullable=False),
        sa.Column("description_key", sa.String(length=128), nullable=False),
        sa.Column("signals", sa.JSON(), nullable=False),
        sa.Column("advice_principles", sa.JSON(), nullable=False),
        sa.Column("load_guide", sa.JSON(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        if_not_exists=True,
    )
    op.create_table(
        "onboarding_progress",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("current_step", sa.Integer(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_restart_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.CheckConstraint(
            "status IN ('not_started', 'in_progress', 'completed')",
            name="onboarding_progress_status",
        ),
        sa.CheckConstraint("current_step BETWEEN 1 AND 9", name="onboarding_progress_step"),
        sa.CheckConstraint("attempt >= 1", name="onboarding_progress_attempt"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id"),
        if_not_exists=True,
    )
    op.create_table(
        "onboarding_answers",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("who_type", sa.String(length=16), nullable=True),
        sa.Column("who_other", sa.Text(), nullable=True),
        sa.Column("interest_area_ids", sa.JSON(), nullable=False),
        sa.Column("custom_interest", sa.Text(), nullable=True),
        sa.Column("primary_interest_area_id", sa.String(length=36), nullable=True),
        sa.Column("goal_text", sa.Text(), nullable=True),
        sa.Column("goal_status", sa.String(length=16), nullable=True),
        sa.Column("goal_source", sa.String(length=16), nullable=True),
        sa.Column("study_time", sa.String(length=16), nullable=True),
        sa.Column("study_status", sa.String(length=16), nullable=True),
        sa.Column("study_comment", sa.Text(), nullable=True),
        sa.Column("tone", sa.String(length=16), nullable=True),
        sa.Column("extra_info", sa.Text(), nullable=True),
        sa.Column("clarification_count", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("attempt >= 1", name="onboarding_answers_attempt"),
        sa.CheckConstraint(
            "goal_status IS NULL OR goal_status IN ('defined', 'undefined')",
            name="onboarding_answers_goal_status",
        ),
        sa.CheckConstraint(
            "goal_source IS NULL OR goal_source IN ('user', 'suggestion')",
            name="onboarding_answers_goal_source",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "attempt"),
        if_not_exists=True,
    )
    op.create_table(
        "user_goals",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("goal_text", sa.Text(), nullable=True),
        sa.Column("goal_status", sa.String(length=16), nullable=False),
        sa.Column("goal_source", sa.String(length=16), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "attempt", name="uq_user_goals_user_attempt"),
        if_not_exists=True,
    )
    op.create_index("ix_user_goals_user_id", "user_goals", ["user_id"], if_not_exists=True)
    op.create_table(
        "student_profile",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("type_id", sa.String(length=32), nullable=True),
        sa.Column("birth_date", sa.Date(), nullable=True),
        sa.Column("confidence", sa.Numeric(precision=3, scale=2), nullable=True),
        sa.Column("source", sa.String(length=16), nullable=True),
        sa.Column("classified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("model_version", sa.String(length=64), nullable=True),
        sa.Column("prompt_version", sa.String(length=64), nullable=True),
        sa.Column("next_reclassify_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "source IS NULL OR source IN ('llm', 'fallback')",
            name="student_profile_source",
        ),
        sa.CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name="student_profile_confidence",
        ),
        sa.ForeignKeyConstraint(["type_id"], ["student_types.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id"),
        if_not_exists=True,
    )

    interest_table = sa.table(
        "interest_areas",
        sa.column("id", sa.String()),
        sa.column("slug", sa.String()),
        sa.column("name_key", sa.String()),
        sa.column("group", sa.String()),
        sa.column("sort_order", sa.Integer()),
        sa.column("is_active", sa.Boolean()),
        sa.column("is_custom", sa.Boolean()),
    )
    bind = op.get_bind()
    if bind.execute(sa.text("SELECT 1 FROM interest_areas LIMIT 1")).first() is None:
        op.bulk_insert(interest_table, [dict(area) for area in INTEREST_AREAS])

    student_type_table = sa.table(
        "student_types",
        sa.column("id", sa.String()),
        sa.column("name_key", sa.String()),
        sa.column("description_key", sa.String()),
        sa.column("signals", sa.JSON()),
        sa.column("advice_principles", sa.JSON()),
        sa.column("load_guide", sa.JSON()),
        sa.column("is_active", sa.Boolean()),
    )
    if bind.execute(sa.text("SELECT 1 FROM student_types LIMIT 1")).first() is None:
        op.bulk_insert(student_type_table, [dict(item) for item in STUDENT_TYPES])


def downgrade() -> None:
    op.drop_table("student_profile")
    op.drop_index("ix_user_goals_user_id", table_name="user_goals")
    op.drop_table("user_goals")
    op.drop_table("onboarding_answers")
    op.drop_table("onboarding_progress")
    op.drop_table("student_types")
    op.drop_index("ix_interest_areas_active_sort", table_name="interest_areas")
    op.drop_table("interest_areas")
