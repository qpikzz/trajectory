"""Merge account deletion and billing migration heads."""

revision = "0027_merge_deletion_billing"
down_revision = ("0025_account_deletion", "0026_billing")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
