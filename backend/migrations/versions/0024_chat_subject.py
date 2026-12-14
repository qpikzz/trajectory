"""Link custom chats to an owned curriculum subject."""

import sqlalchemy as sa
from alembic import op

revision = "0024_chat_subject"
down_revision = "0023_profile_visuals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("chats") as batch:
        batch.add_column(sa.Column("subject_id", sa.String(36)))


def downgrade() -> None:
    with op.batch_alter_table("chats") as batch:
        batch.drop_column("subject_id")
