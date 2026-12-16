"""achievements, experience, coins wallet and shop

Revision ID: 0031_achievements_wallet
Revises: 0030_curriculum_proposal_double
Create Date: 2026-12-16 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0031_achievements_wallet"
down_revision: Union[str, Sequence[str], None] = "0030_curriculum_proposal_double"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
ADMIN = "EXISTS (SELECT 1 FROM users WHERE id = nullif(current_setting('trajectory.user_id', true), '') AND role = 'admin' AND status = 'active')"

OWNER_TABLES = (
    "experience_ledger", "achievement_profile",
    "wallet_entry", "wallet_account", "owned_item", "shop_purchase",
)


def upgrade() -> None:
    op.create_table(
        "achievement_definition",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("key", sa.String(64), nullable=False, unique=True),
        sa.Column("title_key", sa.String(120), nullable=False),
        sa.Column("description_key", sa.String(120), nullable=False),
        sa.Column("progress_hint_key", sa.String(120), nullable=False),
        sa.Column("icon_key", sa.String(48), nullable=False),
        sa.Column("criteria_version", sa.String(24), nullable=False),
        sa.Column("reward_coins", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table(
        "achievement_award",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("achievement_id", sa.String(36), sa.ForeignKey("achievement_definition.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("evidence_type", sa.String(32), nullable=False),
        sa.Column("evidence_id", sa.String(64), nullable=False),
        sa.Column("criteria_version", sa.String(24), nullable=False),
        sa.Column("awarded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "achievement_id", name="uq_achievement_award_owner"),
    )
    op.create_index("ix_achievement_award_user_id", "achievement_award", ["user_id"])
    op.create_index("ix_achievement_award_achievement_id", "achievement_award", ["achievement_id"])
    op.create_table(
        "experience_ledger",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(64), nullable=False),
        sa.Column("source_type", sa.String(24), nullable=False),
        sa.Column("source_id", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("amount > 0", name="experience_ledger_amount_positive"),
        sa.UniqueConstraint("user_id", "source_type", "source_id", name="uq_experience_ledger_source"),
    )
    op.create_index("ix_experience_ledger_user_id", "experience_ledger", ["user_id"])
    op.create_table(
        "achievement_revoke_audit",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("achievement_id", sa.String(36), nullable=False),
        sa.Column("admin_id", sa.String(36), nullable=False),
        sa.Column("reason_code", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_achievement_revoke_audit_user_id", "achievement_revoke_audit", ["user_id"])
    op.create_table(
        "achievement_profile",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("total_xp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("level", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("status_key", sa.String(64), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
    )
    op.create_table(
        "wallet_entry",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("reason_code", sa.String(64), nullable=False),
        sa.Column("source_type", sa.String(24), nullable=False),
        sa.Column("source_id", sa.String(64), nullable=False),
        sa.Column("actor_id", sa.String(36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("amount != 0", name="wallet_entry_amount_nonzero"),
        sa.UniqueConstraint("user_id", "source_type", "source_id", name="uq_wallet_entry_source"),
    )
    op.create_index("ix_wallet_entry_user_id", "wallet_entry", ["user_id"])
    op.create_table(
        "wallet_account",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("balance_cache", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("balance_cache >= 0", name="wallet_account_balance_nonnegative"),
    )
    op.create_table(
        "shop_item",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("item_type", sa.String(16), nullable=False),
        sa.Column("name_key", sa.String(120), nullable=False),
        sa.Column("description_key", sa.String(120), nullable=False),
        sa.Column("asset_key", sa.String(120), nullable=False),
        sa.Column("profile_asset_id", sa.String(64), nullable=True),
        sa.Column("coin_price", sa.Integer(), nullable=True),
        sa.Column("plan_exclusive", sa.String(16), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("catalog_version", sa.String(24), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.CheckConstraint("item_type IN ('theme','background','frame')", name="shop_item_type_valid"),
        sa.CheckConstraint("coin_price IS NULL OR coin_price >= 0", name="shop_item_price_valid"),
    )
    op.create_index("ix_shop_item_type_active", "shop_item", ["item_type", "is_active"])
    op.create_table(
        "owned_item",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("item_id", sa.String(36), sa.ForeignKey("shop_item.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("purchase_entry_id", sa.String(36), nullable=True),
        sa.Column("acquired_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "item_id", name="uq_owned_item_owner_item"),
    )
    op.create_index("ix_owned_item_user_id", "owned_item", ["user_id"])
    op.create_index("ix_owned_item_item_id", "owned_item", ["item_id"])
    op.create_table(
        "wallet_admin_audit",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("target_user_id", sa.String(36), nullable=False),
        sa.Column("admin_id", sa.String(36), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("reason_code", sa.String(64), nullable=False),
        sa.Column("wallet_entry_id", sa.String(36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_wallet_admin_audit_target_user_id", "wallet_admin_audit", ["target_user_id"])
    op.create_table(
        "shop_purchase",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("item_id", sa.String(36), sa.ForeignKey("shop_item.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("idempotency_key", sa.String(128), nullable=False),
        sa.Column("debit_entry_id", sa.String(36), nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('committed')", name="shop_purchase_status_valid"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_shop_purchase_idempotency"),
    )
    op.create_index("ix_shop_purchase_user_id", "shop_purchase", ["user_id"])
    if op.get_context().dialect.name == "postgresql":
        for table in (*OWNER_TABLES, "achievement_award", "achievement_revoke_audit", "wallet_admin_audit"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        for table in OWNER_TABLES:
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")
        op.execute(f"CREATE POLICY user_or_admin ON achievement_award USING ({OWNER} OR {ADMIN}) WITH CHECK ({OWNER} OR {ADMIN})")
        op.execute(f"CREATE POLICY admin_audit ON achievement_revoke_audit USING ({ADMIN}) WITH CHECK ({ADMIN})")
        op.execute(f"CREATE POLICY admin_audit ON wallet_admin_audit USING ({ADMIN}) WITH CHECK ({ADMIN})")
        op.execute("REVOKE UPDATE, DELETE ON achievement_revoke_audit FROM trajectory_app")
        op.execute("REVOKE UPDATE, DELETE ON wallet_admin_audit FROM trajectory_app")


def downgrade() -> None:
    for table in (
        "shop_purchase", "wallet_admin_audit", "owned_item", "shop_item", "wallet_account",
        "wallet_entry", "achievement_profile", "achievement_revoke_audit", "experience_ledger",
        "achievement_award", "achievement_definition",
    ):
        op.drop_table(table)
