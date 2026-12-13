"""Add trusted devices and password reset challenges."""

import sqlalchemy as sa
from alembic import op

revision = "0014_trusted_devices_reset"
down_revision = "0013_email_codes"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
LOOKUP = "token_hash = nullif(current_setting('trajectory.trusted_device_token_hash', true), '')"
RESET_LOOKUP = "id_hmac = nullif(current_setting('trajectory.challenge_hmac', true), '')"
RESET_TOKEN_LOOKUP = "reset_token_hmac = nullif(current_setting('trajectory.reset_token_hmac', true), '')"


def upgrade() -> None:
    # Older Alembic bootstrap schemas used varchar(32), while this descriptive
    # revision id is longer. Expand it before Alembic writes the new head.
    if op.get_context().dialect.name == "postgresql":
        op.execute("ALTER TABLE alembic_version ALTER COLUMN version_num TYPE VARCHAR(64)")
    op.create_table(
        "trusted_devices",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_agent_hash", sa.String(64), nullable=False),
        sa.Column("user_agent_raw", sa.String(512), nullable=False, server_default=""),
        sa.Column("ip_truncated", sa.String(48), nullable=False, server_default=""),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_trusted_devices_user_id", "trusted_devices", ["user_id"])
    op.create_index("ix_trusted_devices_expires_at", "trusted_devices", ["expires_at"])
    op.create_index("ix_trusted_devices_user_revoked", "trusted_devices", ["user_id", "revoked_at"])
    op.create_table(
        "password_reset_challenge",
        sa.Column("id_hmac", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code_hmac", sa.String(64), nullable=False),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reset_token_hmac", sa.String(64), unique=True),
        sa.Column("reset_token_expires_at", sa.DateTime(timezone=True)),
        sa.Column("reset_token_consumed_at", sa.DateTime(timezone=True)),
        sa.Column("consumed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_password_reset_challenge_user_id", "password_reset_challenge", ["user_id"])
    op.create_index("ix_password_reset_challenge_expires_at", "password_reset_challenge", ["expires_at"])
    if op.get_context().dialect.name == "postgresql":
        for table in ("trusted_devices", "password_reset_challenge"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY user_owner ON trusted_devices USING ({OWNER}) WITH CHECK ({OWNER})")
        op.execute(f"CREATE POLICY trusted_device_lookup ON trusted_devices FOR SELECT USING ({LOOKUP})")
        op.execute(f"CREATE POLICY user_owner ON password_reset_challenge USING ({OWNER}) WITH CHECK ({OWNER})")
        op.execute(f"CREATE POLICY challenge_lookup ON password_reset_challenge USING ({RESET_LOOKUP}) WITH CHECK ({RESET_LOOKUP})")
        op.execute(f"CREATE POLICY reset_token_lookup ON password_reset_challenge FOR SELECT USING ({RESET_TOKEN_LOOKUP})")


def downgrade() -> None:
    if op.get_context().dialect.name == "postgresql":
        op.execute("DROP POLICY trusted_device_lookup ON trusted_devices")
        op.execute("DROP POLICY user_owner ON trusted_devices")
        op.execute("DROP POLICY challenge_lookup ON password_reset_challenge")
        op.execute("DROP POLICY reset_token_lookup ON password_reset_challenge")
        op.execute("DROP POLICY user_owner ON password_reset_challenge")
    op.drop_index("ix_password_reset_challenge_expires_at", table_name="password_reset_challenge")
    op.drop_index("ix_password_reset_challenge_user_id", table_name="password_reset_challenge")
    op.drop_table("password_reset_challenge")
    op.drop_index("ix_trusted_devices_user_revoked", table_name="trusted_devices")
    op.drop_index("ix_trusted_devices_expires_at", table_name="trusted_devices")
    op.drop_index("ix_trusted_devices_user_id", table_name="trusted_devices")
    op.drop_table("trusted_devices")
