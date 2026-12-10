"""Merge the mail and LLM usage migration branches."""

revision = "0010_merge_mail_llm_usage"
down_revision = ("0009_mail", "0009_llm_usage")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
