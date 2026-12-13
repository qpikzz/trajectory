"""Store the two proofs required for an email change."""

import sqlalchemy as sa
from alembic import op

revision = "0021_email_change"
down_revision = "0020_user_settings"
branch_labels = None
depends_on = None

TABLE = "email_change_challenge"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("id_hmac", sa.String(64), nullable=False),
        sa.Column("old_email", sa.String(254), nullable=False),
        sa.Column("new_email", sa.String(254), nullable=False),
        sa.Column("password_proof", sa.String(64), nullable=False),
        sa.Column("old_code_hmac", sa.String(64), nullable=False),
        sa.Column("new_code_hmac", sa.String(64), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True)),
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute(f"ALTER TABLE {TABLE} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {TABLE} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY owner_scope ON {TABLE} "
            "USING (user_id = nullif(current_setting('trajectory.user_id', true), '')) "
            "WITH CHECK (user_id = nullif(current_setting('trajectory.user_id', true), ''))"
        )


def downgrade() -> None:
    op.drop_table(TABLE)
