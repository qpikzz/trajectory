"""Curriculum imports, proposals, topics and private motivation cache."""
from alembic import op
import sqlalchemy as sa

revision = "0023_curriculum_subject_motivation"
down_revision = "0027_merge_deletion_billing"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"


def upgrade() -> None:
    op.create_table(
        "topic",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subject_id", sa.String(36), nullable=False),
        sa.Column("parent_id", sa.String(36)),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("source_fragment", sa.String(500)),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["subject_id", "user_id"], ["subject.id", "subject.user_id"], name="topic_subject_owner",
        ),
        sa.UniqueConstraint("id", "user_id", name="topic_owner_key"),
        sa.CheckConstraint("sort_order >= 0", name="topic_sort_order_valid"),
    )
    op.create_index("ix_topic_user_id", "topic", ["user_id"])
    op.create_index("ix_topic_parent_id", "topic", ["parent_id"])

    op.create_table(
        "curriculum_import",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("document_id", sa.String(36), sa.ForeignKey("stored_document.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("source_type", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("parser_version", sa.String(32), nullable=False),
        sa.Column("from_cache", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("failure_code", sa.String(64)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_curriculum_import_user_id", "curriculum_import", ["user_id"])
    op.create_index("ix_curriculum_import_owner_created", "curriculum_import", ["user_id", "created_at"])

    op.create_table(
        "curriculum_proposal",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("import_id", sa.String(36), sa.ForeignKey("curriculum_import.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subject_name", sa.String(120), nullable=False),
        sa.Column("hours", sa.Float()),
        sa.Column("assessment", sa.String(120)),
        sa.Column("semester_label", sa.String(80)),
        sa.Column("source_fragment", sa.String(500)),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("priority_weight", sa.Integer()),
        sa.Column("topics", sa.JSON(), nullable=False),
        sa.Column("decision", sa.String(16), server_default="pending", nullable=False),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.CheckConstraint(
            "decision IN ('accepted','edited','rejected','pending')",
            name="curriculum_proposal_decision",
        ),
    )
    op.create_index("ix_curriculum_proposal_user_id", "curriculum_proposal", ["user_id"])
    op.create_index("ix_curriculum_proposal_import", "curriculum_proposal", ["import_id"])

    op.create_table(
        "curriculum_cache",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("cache_key", sa.String(128), nullable=False),
        sa.Column("result", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "cache_key", name="uq_curriculum_cache_owner_key"),
    )
    op.create_index("ix_curriculum_cache_user_id", "curriculum_cache", ["user_id"])

    op.create_table(
        "subject_motivation_card",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subject_id", sa.String(36), nullable=False),
        sa.Column("cache_key", sa.String(180), nullable=False),
        sa.Column("facts", sa.JSON(), nullable=False),
        sa.Column("match_result", sa.JSON(), nullable=False),
        sa.Column("content", sa.JSON(), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "cache_key", name="uq_motivation_cache_owner_key"),
    )
    op.create_index("ix_subject_motivation_card_user_id", "subject_motivation_card", ["user_id"])

    if op.get_bind().dialect.name == "postgresql":
        for table in (
            "topic",
            "curriculum_import",
            "curriculum_proposal",
            "curriculum_cache",
            "subject_motivation_card",
        ):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY owner_scope ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")


def downgrade() -> None:
    for table in (
        "subject_motivation_card",
        "curriculum_cache",
        "curriculum_proposal",
        "curriculum_import",
        "topic",
    ):
        op.drop_table(table)
