"""Persist onboarding LLM budget, cache and clarifications."""

import sqlalchemy as sa
from alembic import op

revision = "0008_onboarding_llm"
down_revision = "0007_manual_schedule"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "onboarding_llm_budget",
        sa.Column("user_id", sa.String(36), primary_key=True),
        sa.Column("attempt", sa.Integer(), primary_key=True),
        sa.Column("calls", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("goal_calls", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["user_id", "attempt"], ["onboarding_answers.user_id", "onboarding_answers.attempt"], ondelete="CASCADE"),
    )
    op.create_table(
        "onboarding_clarification",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("field", sa.String(20), nullable=False),
        sa.Column("text_hash", sa.String(64), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(["user_id", "attempt"], ["onboarding_answers.user_id", "onboarding_answers.attempt"], ondelete="CASCADE"),
        sa.UniqueConstraint("user_id", "attempt", "field", "text_hash", name="onboarding_clarification_input"),
    )
    op.create_table(
        "llm_cache",
        sa.Column("key_hash", sa.String(64), primary_key=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("hit_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_llm_cache_expires_at", "llm_cache", ["expires_at"])


def downgrade() -> None:
    op.drop_table("llm_cache")
    op.drop_table("onboarding_clarification")
    op.drop_table("onboarding_llm_budget")
