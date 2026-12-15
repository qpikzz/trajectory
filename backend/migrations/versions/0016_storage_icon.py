"""Add a user-selectable icon to storage nodes."""

import sqlalchemy as sa
from alembic import op

revision = "0016_storage_icon"
down_revision = "0015_storage_metadata"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "storage_node",
        sa.Column("icon", sa.String(length=32), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("storage_node", "icon")
