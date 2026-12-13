"""Store user interface preferences."""

import sqlalchemy as sa
from alembic import op

revision = "0020_user_settings"
down_revision = "0019_study_plan"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_settings",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("theme", sa.String(8), nullable=False),
        sa.Column("locale", sa.String(8), nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE user_settings FORCE ROW LEVEL SECURITY")
        op.execute(
            "CREATE POLICY owner_scope ON user_settings "
            "USING (user_id = nullif(current_setting('trajectory.user_id', true), '')) "
            "WITH CHECK (user_id = nullif(current_setting('trajectory.user_id', true), ''))"
        )


def downgrade() -> None:
    op.drop_table("user_settings")
