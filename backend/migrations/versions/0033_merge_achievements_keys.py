"""Merge achievements/wallet and provider-key migration heads."""

from alembic import op
import sqlalchemy as sa

revision = "0033_merge_achievements_keys"
down_revision = ("0031_achievements_wallet", "0032_llm_provider_keys")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
