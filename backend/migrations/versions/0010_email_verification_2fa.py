"""Add email codes and login challenges for email verification and 2FA."""

import sqlalchemy as sa
from alembic import op

revision = "0010_email_verification_2fa"
down_revision = "0009_mail"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "email_verification_challenge",
        sa.Column("purpose", sa.String(length=16), nullable=False, server_default="register"),
    )
    op.add_column(
        "email_verification_challenge",
        sa.Column("code_hmac", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "email_verification_challenge",
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "email_verification_challenge",
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "email_verification_challenge",
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "email_verification_challenge",
        sa.Column("ip_truncated", sa.String(length=48), nullable=False, server_default=""),
    )
    op.add_column(
        "email_verification_challenge",
        sa.Column("user_agent_hash", sa.String(length=64), nullable=True),
    )

    op.create_table(
        "login_challenge",
        sa.Column("id_hmac", sa.String(length=64), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("code_hmac", sa.String(length=64), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ip_truncated", sa.String(length=48), nullable=False, server_default=""),
    )
    op.create_index(
        "ix_login_challenge_user_id",
        "login_challenge",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_login_challenge_expires_at",
        "login_challenge",
        ["expires_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_login_challenge_expires_at", table_name="login_challenge")
    op.drop_index("ix_login_challenge_user_id", table_name="login_challenge")
    op.drop_table("login_challenge")
    op.drop_column("email_verification_challenge", "user_agent_hash")
    op.drop_column("email_verification_challenge", "ip_truncated")
    op.drop_column("email_verification_challenge", "created_at")
    op.drop_column("email_verification_challenge", "consumed_at")
    op.drop_column("email_verification_challenge", "attempts")
    op.drop_column("email_verification_challenge", "code_hmac")
    op.drop_column("email_verification_challenge", "purpose")
