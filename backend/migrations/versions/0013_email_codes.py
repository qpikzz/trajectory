"""Store one-time code state for email verification and create login challenges."""

import sqlalchemy as sa
from alembic import op

revision = "0013_email_codes"
down_revision = "0012_user_rls"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
LOOKUP = "id_hmac = nullif(current_setting('trajectory.challenge_hmac', true), '')"
CHALLENGE_TABLES = ("email_verification_challenge", "login_challenge")


def upgrade() -> None:
    # Constant defaults keep ADD COLUMN valid on SQLite. Rows created before this
    # revision have no code (code_hmac is empty), so they can never be verified.
    op.add_column(
        "email_verification_challenge",
        sa.Column("code_hmac", sa.String(length=64), nullable=False, server_default=""),
    )
    op.add_column(
        "email_verification_challenge",
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "email_verification_challenge",
        sa.Column(
            "sent_at", sa.DateTime(timezone=True), nullable=False,
            server_default=sa.text("'1970-01-01 00:00:00'"),
        ),
    )
    op.create_table(
        "login_challenge",
        sa.Column("id_hmac", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("code_hmac", sa.String(length=64), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id_hmac"),
    )
    op.create_index(op.f("ix_login_challenge_user_id"), "login_challenge", ["user_id"], unique=False)
    op.create_index(op.f("ix_login_challenge_expires_at"), "login_challenge", ["expires_at"], unique=False)

    if op.get_context().dialect.name != "postgresql":
        return
    op.execute("ALTER TABLE login_challenge ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE login_challenge FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY user_owner ON login_challenge USING ({OWNER}) WITH CHECK ({OWNER})")
    # Before authentication only the row whose HMAC the caller presents is reachable.
    for table in CHALLENGE_TABLES:
        op.execute(f"CREATE POLICY challenge_lookup ON {table} USING ({LOOKUP}) WITH CHECK ({LOOKUP})")


def downgrade() -> None:
    if op.get_context().dialect.name == "postgresql":
        for table in CHALLENGE_TABLES:
            op.execute(f"DROP POLICY challenge_lookup ON {table}")
        op.execute("DROP POLICY user_owner ON login_challenge")
        op.execute("ALTER TABLE login_challenge NO FORCE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE login_challenge DISABLE ROW LEVEL SECURITY")
    op.drop_index(op.f("ix_login_challenge_expires_at"), table_name="login_challenge")
    op.drop_index(op.f("ix_login_challenge_user_id"), table_name="login_challenge")
    op.drop_table("login_challenge")
    with op.batch_alter_table("email_verification_challenge") as batch:
        batch.drop_column("sent_at")
        batch.drop_column("attempts")
        batch.drop_column("code_hmac")
