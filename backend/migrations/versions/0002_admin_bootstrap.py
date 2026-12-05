"""Record one-time administrator bootstrap."""

from alembic import op
import sqlalchemy as sa

revision = "0002_admin_bootstrap"
down_revision = "0001_auth"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "bootstrap_marker",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        if_not_exists=True,
    )


def downgrade() -> None:
    op.drop_table("bootstrap_marker")
