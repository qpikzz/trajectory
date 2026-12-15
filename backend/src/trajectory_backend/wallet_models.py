from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import new_id, utcnow


class WalletEntry(Base):
    __tablename__ = "wallet_entry"
    __table_args__ = (
        UniqueConstraint("user_id", "source_type", "source_id", name="uq_wallet_entry_source"),
        CheckConstraint("amount != 0", name="wallet_entry_amount_nonzero"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True,
    )
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    reason_code: Mapped[str] = mapped_column(String(64), nullable=False)
    source_type: Mapped[str] = mapped_column(String(24), nullable=False)
    source_id: Mapped[str] = mapped_column(String(64), nullable=False)
    actor_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class WalletAccount(Base):
    __tablename__ = "wallet_account"
    __table_args__ = (
        CheckConstraint("balance_cache >= 0", name="wallet_account_balance_nonnegative"),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True,
    )
    balance_cache: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ShopItem(Base):
    __tablename__ = "shop_item"
    __table_args__ = (
        CheckConstraint("item_type IN ('theme','background','frame')", name="shop_item_type_valid"),
        CheckConstraint("coin_price IS NULL OR coin_price >= 0", name="shop_item_price_valid"),
        Index("ix_shop_item_type_active", "item_type", "is_active"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    item_type: Mapped[str] = mapped_column(String(16), nullable=False)
    name_key: Mapped[str] = mapped_column(String(120), nullable=False)
    description_key: Mapped[str] = mapped_column(String(120), nullable=False)
    asset_key: Mapped[str] = mapped_column(String(120), nullable=False)
    profile_asset_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    coin_price: Mapped[int | None] = mapped_column(Integer, nullable=True)
    plan_exclusive: Mapped[str | None] = mapped_column(String(16), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    catalog_version: Mapped[str] = mapped_column(String(24), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class OwnedItem(Base):
    __tablename__ = "owned_item"
    __table_args__ = (
        UniqueConstraint("user_id", "item_id", name="uq_owned_item_owner_item"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True,
    )
    item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("shop_item.id", ondelete="RESTRICT"), index=True,
    )
    purchase_entry_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    acquired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class WalletAdminAudit(Base):
    __tablename__ = "wallet_admin_audit"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    target_user_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    admin_id: Mapped[str] = mapped_column(String(36), nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    reason_code: Mapped[str] = mapped_column(String(64), nullable=False)
    wallet_entry_id: Mapped[str] = mapped_column(String(36), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ShopPurchase(Base):
    __tablename__ = "shop_purchase"
    __table_args__ = (
        UniqueConstraint("user_id", "idempotency_key", name="uq_shop_purchase_idempotency"),
        CheckConstraint("status IN ('committed')", name="shop_purchase_status_valid"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True,
    )
    item_id: Mapped[str] = mapped_column(String(36), ForeignKey("shop_item.id", ondelete="RESTRICT"))
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    debit_entry_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="committed")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


WALLET_TABLES = (WalletEntry, WalletAccount, ShopItem, OwnedItem, WalletAdminAudit, ShopPurchase)
