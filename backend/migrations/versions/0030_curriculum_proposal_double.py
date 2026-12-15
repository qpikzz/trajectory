"""Align curriculum_proposal float columns with the model types."""

from alembic import op
import sqlalchemy as sa

revision = "0030_curriculum_proposal_double"
down_revision = "0029_merge_curriculum_progress_stats"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("curriculum_proposal") as batch:
        batch.alter_column(
            "hours", existing_type=sa.Float(), type_=sa.Double(), existing_nullable=True,
        )
        batch.alter_column(
            "confidence", existing_type=sa.Float(), type_=sa.Double(), existing_nullable=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("curriculum_proposal") as batch:
        batch.alter_column(
            "hours", existing_type=sa.Double(), type_=sa.Float(), existing_nullable=True,
        )
        batch.alter_column(
            "confidence", existing_type=sa.Double(), type_=sa.Float(), existing_nullable=False,
        )
