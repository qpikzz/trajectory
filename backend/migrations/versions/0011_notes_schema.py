"""Bring the existing note schema under Alembic before enabling RLS."""

import sqlalchemy as sa
from alembic import op

revision = "0011_notes_schema"
down_revision = "0010_merge_mail_llm_usage"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "note",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("storage_node_id", sa.String(36), sa.ForeignKey("storage_node.id", ondelete="CASCADE"),
                  unique=True, nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("markdown", sa.Text, nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        if_not_exists=True,
    )
    op.create_table(
        "note_version",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("note_id", sa.String(36), sa.ForeignKey("note.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("markdown", sa.Text, nullable=False),
        sa.Column("editor", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("note_id", "version", name="uq_note_version_note_version"),
        if_not_exists=True,
    )
    op.create_table(
        "note_link",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("source_note_id", sa.String(36), sa.ForeignKey("note.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("target_id", sa.String(36)),
        sa.Column("target_type", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("source_note_id", "target_id", "target_type", name="uq_note_link_source_target"),
        if_not_exists=True,
    )
    op.create_index("ix_note_user_id", "note", ["user_id"], if_not_exists=True)
    op.create_index("ix_note_owner_updated", "note", ["user_id", "updated_at"], if_not_exists=True)
    op.create_index("ix_note_version_note_id", "note_version", ["note_id"], if_not_exists=True)
    op.create_index("ix_note_version_user_id", "note_version", ["user_id"], if_not_exists=True)
    op.create_index("ix_note_link_source_note_id", "note_link", ["source_note_id"], if_not_exists=True)
    op.create_index("ix_note_link_user_id", "note_link", ["user_id"], if_not_exists=True)
    op.create_index("ix_note_link_target_id", "note_link", ["target_id"], if_not_exists=True)


def downgrade() -> None:
    # Earlier releases also use these tables. Keep notes and their history on rollback.
    pass
