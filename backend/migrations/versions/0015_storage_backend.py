"""Store document chunks, system files and private exports."""

import sqlalchemy as sa
from alembic import op

revision = "0015_storage_backend"
down_revision = "0014_trusted_devices_reset"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
TABLES = ("document_chunk", "system_file", "storage_export", "storage_export_link")


def upgrade() -> None:
    op.add_column("stored_document", sa.Column("indexed", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("stored_document", sa.Column("deleted_at", sa.DateTime(timezone=True)))
    op.create_index("uq_stored_document_id_owner", "stored_document", ["id", "user_id"], unique=True)

    op.create_table(
        "document_chunk",
        sa.Column("document_id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), primary_key=True),
        sa.Column("ordinal", sa.Integer(), primary_key=True),
        sa.Column("id", sa.String(36), nullable=False, unique=True),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("tainted", sa.Boolean(), nullable=False),
        sa.Column("embedding_ref", sa.String(128)),
        sa.ForeignKeyConstraint(("document_id", "user_id"), ("stored_document.id", "stored_document.user_id"),
                                ondelete="CASCADE"),
    )
    op.create_table(
        "system_file",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("file_name", sa.String(64), primary_key=True),
        sa.Column("locale", sa.String(2), primary_key=True),
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_system_file_id", "system_file", ["id"])
    op.create_table(
        "storage_export",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("size_bytes", sa.BigInteger()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("failure_code", sa.String(40)),
        sa.Column("lease_id", sa.String(36)),
        sa.Column("lease_until", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_storage_export_user_id", "storage_export", ["user_id"])
    op.create_table(
        "storage_export_link",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("export_id", sa.String(36), sa.ForeignKey("storage_export.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_storage_export_link_export_id", "storage_export_link", ["export_id"])
    if op.get_context().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")
        op.execute(
            "CREATE POLICY export_token_lookup ON storage_export_link FOR SELECT "
            "USING (token_hash = nullif(current_setting('trajectory.export_link_hash', true), ''))"
        )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.drop_index("uq_stored_document_id_owner", table_name="stored_document")
    op.drop_column("stored_document", "deleted_at")
    op.drop_column("stored_document", "indexed")
