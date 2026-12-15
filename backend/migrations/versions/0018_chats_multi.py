"""Multiple chats: mentor uniqueness, custom chats and archive status."""

import sqlalchemy as sa
from alembic import op

revision = "0018_chats_multi"
down_revision = "0017_agent_tools"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("chats") as batch:
        batch.drop_constraint("uq_chats_user", type_="unique")
        batch.add_column(sa.Column("name", sa.String(80)))
        batch.add_column(sa.Column("template_id", sa.String(24), nullable=False, server_default="general"))
        batch.add_column(sa.Column("kind", sa.String(16), nullable=False, server_default="mentor"))
        batch.add_column(sa.Column("status", sa.String(16), nullable=False, server_default="active"))
        batch.add_column(sa.Column("archived_at", sa.DateTime(timezone=True)))
    op.create_index("ix_chats_owner_status", "chats", ["user_id", "status"])
    op.create_index(
        "uq_chats_mentor", "chats", ["user_id"], unique=True,
        postgresql_where=sa.text("kind = 'mentor'"),
        sqlite_where=sa.text("kind = 'mentor'"),
    )


def downgrade() -> None:
    op.drop_index("uq_chats_mentor", table_name="chats")
    op.drop_index("ix_chats_owner_status", table_name="chats")
    with op.batch_alter_table("chats") as batch:
        batch.drop_column("archived_at")
        batch.drop_column("status")
        batch.drop_column("kind")
        batch.drop_column("template_id")
        batch.drop_column("name")
        batch.create_unique_constraint("uq_chats_user", ["user_id"])
