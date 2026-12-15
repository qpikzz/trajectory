"""Preserve append-only consent decisions alongside registration records."""

import sqlalchemy as sa
from alembic import op

revision = "0022_consent_decisions"
down_revision = "0021_email_change"
branch_labels = None
depends_on = None

TABLE = "consent_decision"
OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("sequence", sa.Integer(), primary_key=True),
        sa.Column("event_id", sa.String(36), nullable=False, unique=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("consent_type", sa.String(32), nullable=False),
        sa.Column("scope", sa.String(16), nullable=False),
        sa.Column("document_version", sa.String(32), nullable=False),
        sa.Column("accepted", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_consent_decision_owner_scope", TABLE, ["user_id", "consent_type", "scope"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute(f"ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY owner_read ON {TABLE} FOR SELECT USING ({OWNER})")
        op.execute(f"CREATE POLICY owner_append ON {TABLE} FOR INSERT WITH CHECK ({OWNER})")


def downgrade() -> None:
    op.drop_table(TABLE)
