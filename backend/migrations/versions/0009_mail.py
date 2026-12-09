"""Store masked email delivery events for the daily quota."""

import sqlalchemy as sa
from alembic import op

revision = "0009_mail"
down_revision = "0008_onboarding_llm"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "email_delivery_log",
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer(), "sqlite"),
            primary_key=True,
            autoincrement=True,
        ),
        sa.Column("recipient_masked", sa.String(length=254), nullable=False),
        sa.Column("template", sa.String(length=64), nullable=False),
        sa.Column("priority", sa.String(length=16), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "priority IN ('transactional', 'security')",
            name="email_delivery_priority",
        ),
    )
    op.create_index(
        "ix_email_delivery_log_day",
        "email_delivery_log",
        ["day"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_email_delivery_log_day", table_name="email_delivery_log")
    op.drop_table("email_delivery_log")
