"""Account deletion jobs, receipts and owner-scoped LLM cache rows."""

import sqlalchemy as sa
from alembic import op

revision = "0025_account_deletion"
down_revision = "0024_chat_subject"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"


def upgrade() -> None:
    op.add_column("llm_cache", sa.Column("user_id", sa.String(36)))
    op.create_index("ix_llm_cache_user_id", "llm_cache", ["user_id"])

    op.create_table(
        "deletion_job",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("execute_after", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="scheduled"),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("step_state", sa.JSON()),
        sa.Column("failure_code", sa.String(64)),
    )
    op.create_index("ix_deletion_job_user_id", "deletion_job", ["user_id"])
    op.create_index("ix_deletion_job_due", "deletion_job", ["status", "execute_after"])
    op.create_index(
        "uq_deletion_job_active", "deletion_job", ["user_id"], unique=True,
        postgresql_where=sa.text("status IN ('scheduled', 'running')"),
        sqlite_where=sa.text("status IN ('scheduled', 'running')"),
    )

    op.create_table(
        "deletion_cancel_token",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column(
            "deletion_job_id", sa.String(36),
            sa.ForeignKey("deletion_job.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True)),
    )
    op.create_index(
        "ix_deletion_cancel_token_deletion_job_id", "deletion_cancel_token", ["deletion_job_id"],
    )

    op.create_table(
        "deletion_receipt",
        sa.Column("event_id", sa.String(36), primary_key=True),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("result_code", sa.String(32), nullable=False),
        sa.Column("retention_policy_version", sa.String(64), nullable=False),
    )

    if op.get_context().dialect.name == "postgresql":
        op.execute("ALTER TABLE deletion_job ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE deletion_job FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY user_owner ON deletion_job USING ({OWNER}) WITH CHECK ({OWNER})")
        # llm_cache keeps non-personal shared onboarding entries (user_id IS NULL) and
        # owner-scoped RAG/summary entries; both paths stay isolated from other users.
        op.execute("ALTER TABLE llm_cache ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE llm_cache FORCE ROW LEVEL SECURITY")
        op.execute(
            "CREATE POLICY user_owner ON llm_cache USING (user_id IS NULL OR "
            f"{OWNER}) WITH CHECK (user_id IS NULL OR {OWNER})"
        )


def downgrade() -> None:
    if op.get_context().dialect.name == "postgresql":
        op.execute("DROP POLICY user_owner ON llm_cache")
        op.execute("ALTER TABLE llm_cache NO FORCE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE llm_cache DISABLE ROW LEVEL SECURITY")
        op.execute("DROP POLICY user_owner ON deletion_job")
    op.drop_table("deletion_receipt")
    op.drop_index("ix_deletion_cancel_token_deletion_job_id", table_name="deletion_cancel_token")
    op.drop_table("deletion_cancel_token")
    op.drop_index("uq_deletion_job_active", table_name="deletion_job")
    op.drop_index("ix_deletion_job_due", table_name="deletion_job")
    op.drop_index("ix_deletion_job_user_id", table_name="deletion_job")
    op.drop_table("deletion_job")
    op.drop_index("ix_llm_cache_user_id", table_name="llm_cache")
    op.drop_column("llm_cache", "user_id")
