"""Add the private user profile with a preset avatar."""

from alembic import op
import sqlalchemy as sa

revision = "0005_user_profile"
down_revision = "0004_mentor_chat"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_profiles",
        sa.Column("user_id", sa.String(36), primary_key=True),
        sa.Column("avatar_id", sa.String(8), nullable=False, server_default="avatar_1"),
        sa.Column("privacy_mode", sa.String(8), nullable=False, server_default="private"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(("user_id",), ("users.id",), ondelete="CASCADE"),
        sa.CheckConstraint(
            "avatar_id IN ('avatar_1', 'avatar_2', 'avatar_3', 'avatar_4')",
            name="user_profile_avatar",
        ),
        sa.CheckConstraint("privacy_mode = 'private'", name="user_profile_privacy"),
    )


def downgrade() -> None:
    op.drop_table("user_profiles")
