"""Add the platform LLM usage ledger and optional account timezone."""

import sqlalchemy as sa
from alembic import op

revision = "0009_llm_usage"
down_revision = "0008_weekly_plan"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "llm_usage_preferences",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("timezone", sa.String(64), nullable=False),
    )
    op.create_table(
        "llm_usage",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column("purpose", sa.String(64), nullable=False),
        sa.Column("provider", sa.String(64), nullable=False),
        sa.Column("model", sa.String(256), nullable=False),
        sa.Column("reserved", sa.BigInteger(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("tokens_in", sa.BigInteger()),
        sa.Column("tokens_out", sa.BigInteger()),
        sa.CheckConstraint(
            "(expires_at IS NOT NULL AND reserved > 0 AND tokens_in IS NULL AND tokens_out IS NULL)"
            " OR (expires_at IS NULL AND reserved = 0 AND tokens_in IS NOT NULL AND tokens_out IS NOT NULL"
            " AND tokens_in >= 0 AND tokens_out >= 0)",
            name="llm_usage_reservation_or_actual",
        ),
    )
    op.create_index("ix_llm_usage_owner_ts", "llm_usage", ["user_id", "ts"])
    if op.get_context().dialect.name == "postgresql":
        for table in ("llm_usage", "llm_usage_preferences"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(
                f"CREATE POLICY llm_usage_owner ON {table} "
                "USING (user_id = nullif(current_setting('trajectory.llm_user_id', true), '')) "
                "WITH CHECK (user_id = nullif(current_setting('trajectory.llm_user_id', true), ''))"
            )


def downgrade() -> None:
    op.drop_table("llm_usage")
    op.drop_table("llm_usage_preferences")
