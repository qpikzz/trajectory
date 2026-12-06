"""Create the mentor chat and message tables."""

from alembic import op
import sqlalchemy as sa

revision = "0004_mentor_chat"
down_revision = "0003_onboarding"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "chats",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(("user_id",), ("users.id",), ondelete="CASCADE"),
        sa.UniqueConstraint("user_id", name="uq_chats_user"),
        sa.UniqueConstraint("id", "user_id", name="uq_chats_id_user"),
    )
    op.create_table(
        "messages",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("chat_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ("chat_id", "user_id"), ("chats.id", "chats.user_id"), ondelete="CASCADE"
        ),
        sa.CheckConstraint("role IN ('user', 'assistant')", name="message_role"),
    )
    op.create_index(
        "ix_messages_chat_owner_history", "messages", ["chat_id", "user_id", "created_at", "id"]
    )


def downgrade() -> None:
    op.drop_table("messages")
    op.drop_table("chats")
