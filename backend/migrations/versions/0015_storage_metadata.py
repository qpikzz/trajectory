"""Add user tags and curriculum subject links to storage nodes."""

import sqlalchemy as sa
from alembic import op

revision = "0015_storage_metadata"
down_revision = "0014_trusted_devices_reset"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "storage_node",
        sa.Column("tags", sa.JSON(), nullable=False, server_default=sa.text("'[]'")),
    )
    op.add_column(
        "storage_node",
        sa.Column("subject_ids", sa.JSON(), nullable=False, server_default=sa.text("'[]'")),
    )


def downgrade() -> None:
    op.drop_column("storage_node", "subject_ids")
    op.drop_column("storage_node", "tags")
