"""Merge curriculum and progress-stats migration heads."""

from alembic import op
import sqlalchemy as sa

revision = "0029_merge_curriculum_progress_stats"
down_revision = ("0023_curriculum_subject_motivation", "0028_progress_stats")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
