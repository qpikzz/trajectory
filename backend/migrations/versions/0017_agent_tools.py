"""Agent tool journal, confirmations and L3 personalization."""

import sqlalchemy as sa
from alembic import op

revision = "0017_agent_tools"
down_revision = "0017_merge_heads"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
TABLES = ("agent_action", "agent_action_confirmation", "agent_personalization")


def upgrade() -> None:
    op.create_table(
        "agent_action",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("chat_id", sa.String(36), sa.ForeignKey("chats.id", ondelete="CASCADE"), nullable=False),
        sa.Column("message_id", sa.String(36)),
        sa.Column("tool", sa.String(32), nullable=False),
        sa.Column("arguments", sa.JSON()),
        sa.Column("before", sa.JSON()),
        sa.Column("after", sa.JSON()),
        sa.Column("tainted", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("actor", sa.String(16), nullable=False, server_default="agent"),
        sa.Column("status", sa.String(24), nullable=False, server_default="applied"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("applied_at", sa.DateTime(timezone=True)),
        sa.Column("rolled_back_at", sa.DateTime(timezone=True)),
        sa.Column("rollback_action_id", sa.String(36)),
    )
    op.create_index("ix_agent_action_owner_chat", "agent_action", ["user_id", "chat_id", "created_at"])

    op.create_table(
        "agent_action_confirmation",
        sa.Column("action_id", sa.String(36), sa.ForeignKey("agent_action.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
    )

    op.create_table(
        "agent_personalization",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("description", sa.Text()),
        sa.Column("preferences", sa.Text()),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("token_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    if op.get_context().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")


def downgrade() -> None:
    if op.get_context().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f"DROP POLICY user_owner ON {table}")
    op.drop_table("agent_personalization")
    op.drop_table("agent_action_confirmation")
    op.drop_index("ix_agent_action_owner_chat", table_name="agent_action")
    op.drop_table("agent_action")
