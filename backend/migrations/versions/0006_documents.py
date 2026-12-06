"""Manage uploaded documents and transient quota reservations."""

from alembic import op
import sqlalchemy as sa

revision = "0006_documents"
down_revision = "0005_user_profile"
branch_labels = None
depends_on = None

# These storage tables predate Alembic. Register their existing schema so a
# fresh database can create the document foreign key during migration.
def upgrade() -> None:
    bind = op.get_bind()
    if not sa.inspect(bind).has_table("storage_node"):
        op.create_table(
            "storage_node",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=False),
            sa.Column("parent_id", sa.String(36), sa.ForeignKey("storage_node.id", ondelete="CASCADE")),
            sa.Column("kind", sa.String(16), nullable=False),
            sa.Column("display_name", sa.String(255), nullable=False),
            sa.Column("version", sa.Integer, nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("deleted_at", sa.DateTime(timezone=True)),
        )
        op.create_index("ix_storage_node_user_id", "storage_node", ["user_id"])
        op.create_index("ix_storage_node_parent_id", "storage_node", ["parent_id"])
        op.create_index("ix_storage_node_owner_parent", "storage_node", ["user_id", "parent_id", "deleted_at"])
        op.create_index("ix_storage_node_owner_kind", "storage_node", ["user_id", "kind"])

    op.create_table(
        "stored_document",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("node_id", sa.String(36), sa.ForeignKey("storage_node.id", ondelete="CASCADE"),
                  nullable=False, unique=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("document_type", sa.String(24), nullable=False),
        sa.Column("media_type", sa.String(128), nullable=False),
        sa.Column("extension", sa.String(8), nullable=False),
        sa.Column("size_bytes", sa.BigInteger, nullable=False),
        sa.Column("checksum", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("failure_code", sa.String(48)),
        sa.Column("extracted_text", sa.Text),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_stored_document_user_id", "stored_document", ["user_id"])
    op.create_index("ix_document_status", "stored_document", ["status", "created_at"])
    op.create_table(
        "document_reservation",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("size_bytes", sa.BigInteger, nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_document_reservation_user_id", "document_reservation", ["user_id"])
    op.create_index("ix_document_reservation_expires_at", "document_reservation", ["expires_at"])


def downgrade() -> None:
    op.drop_table("document_reservation")
    op.drop_table("stored_document")
    # Keep storage_node; older releases already own and use its data.
