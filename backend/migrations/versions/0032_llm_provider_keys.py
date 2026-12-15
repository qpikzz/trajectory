"""user LLM provider keys with envelope encryption

Revision ID: 0032_llm_provider_keys
Revises: 0030_curriculum_proposal_double
Create Date: 2026-12-16 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0032_llm_provider_keys"
down_revision: Union[str, Sequence[str], None] = "0030_curriculum_proposal_double"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"


def upgrade() -> None:
    op.create_table(
        "llm_provider_key",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("ciphertext", sa.LargeBinary(), nullable=False),
        sa.Column("nonce", sa.LargeBinary(), nullable=False),
        sa.Column("key_version", sa.String(16), nullable=False),
        sa.Column("last4", sa.String(4), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="testing"),
        sa.Column("failure_code", sa.String(48), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('testing','verified','failed')", name="llm_provider_key_status"),
        sa.PrimaryKeyConstraint("user_id", "provider"),
    )
    op.create_table(
        "llm_provider_dek",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("wrapped_dek", sa.LargeBinary(), nullable=False),
        sa.Column("nonce", sa.LargeBinary(), nullable=False),
        sa.Column("key_version", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "provider"),
    )
    if op.get_context().dialect.name == "postgresql":
        for table in ("llm_provider_key", "llm_provider_dek"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")


def downgrade() -> None:
    op.drop_table("llm_provider_dek")
    op.drop_table("llm_provider_key")
