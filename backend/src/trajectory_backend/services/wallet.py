from __future__ import annotations

from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..config import Settings
from ..db import insert_with_conflict_handling
from ..errors import ApiError, not_found, validation_error
from ..models import new_id, utcnow
from ..profile_catalog import (
    PLAN_RANK,
    PROFILE_BACKGROUNDS,
    PROFILE_FRAMES,
    PROFILE_THEMES,
)
from ..profile_models import UserProfile
from ..wallet_models import (
    OwnedItem,
    ShopItem,
    ShopPurchase,
    WalletAccount,
    WalletAdminAudit,
    WalletEntry,
)

PRICE_KEYS = {
    "theme_mint": "shop_item_price_mint",
    "theme_ocean": "shop_item_price_ocean",
    "theme_forest": "shop_item_price_forest",
    "theme_sunset": "shop_item_price_sunset",
}


def wallet_error(status: int, code: str, key: str) -> ApiError:
    return ApiError(status, code, key)


def shop_item_id(asset_id: str) -> str:
    return str(uuid5(NAMESPACE_URL, f"trajectory:shop:{asset_id}"))


def catalog_rows(settings: Settings) -> list[dict]:
    rows: list[dict] = []
    order = 0
    for theme in PROFILE_THEMES:
        asset_id = theme["id"]
        order += 10
        price_key = PRICE_KEYS.get(asset_id)
        short = asset_id.removeprefix("theme_")
        rows.append({
            "id": shop_item_id(asset_id), "item_type": "theme",
            "name_key": theme["name_key"] if "name_key" in theme else f"profile.theme.{short}",
            "description_key": f"shop.items.theme.{short}.description",
            "asset_key": theme["background_token"], "profile_asset_id": asset_id,
            "coin_price": getattr(settings, price_key) if price_key else (0 if asset_id == "theme_default" else None),
            "plan_exclusive": theme["required_plan"], "is_active": True,
            "catalog_version": settings.shop_catalog_version, "sort_order": order,
        })
    for background in PROFILE_BACKGROUNDS:
        asset_id = background["id"]
        order += 10
        short = asset_id.removeprefix("background_")
        rows.append({
            "id": shop_item_id(asset_id), "item_type": "background",
            "name_key": f"profile.background.{short}",
            "description_key": f"shop.items.background.{short}.description",
            "asset_key": background["asset_key"], "profile_asset_id": asset_id,
            "coin_price": 0 if asset_id == "background_default" else None,
            "plan_exclusive": background["required_plan"], "is_active": True,
            "catalog_version": settings.shop_catalog_version, "sort_order": order,
        })
    for frame in PROFILE_FRAMES:
        asset_id = frame["id"]
        order += 10
        short = asset_id.removeprefix("frame_")
        rows.append({
            "id": shop_item_id(asset_id), "item_type": "frame",
            "name_key": f"profile.frame.{short}",
            "description_key": f"shop.items.frame.{short}.description",
            "asset_key": frame["asset_key"], "profile_asset_id": asset_id,
            "coin_price": 0 if asset_id == "frame_default" else None,
            "plan_exclusive": frame["required_plan"], "is_active": True,
            "catalog_version": settings.shop_catalog_version, "sort_order": order,
        })
    return rows


async def seed_shop_catalog(session: AsyncSession, settings: Settings) -> None:
    existing = set(await session.scalars(select(ShopItem.id)))
    for row in catalog_rows(settings):
        if row["id"] in existing:
            stored = await session.get(ShopItem, row["id"])
            stored.coin_price = row["coin_price"]
            stored.plan_exclusive = row["plan_exclusive"]
            stored.catalog_version = row["catalog_version"]
            stored.is_active = True
            continue
        session.add(ShopItem(**row))


async def ensure_account(session: AsyncSession, owner: str) -> WalletAccount:
    statement = insert_with_conflict_handling(session, WalletAccount).values(
        user_id=owner, balance_cache=0, version=1, updated_at=utcnow(),
    ).on_conflict_do_nothing(index_elements=[WalletAccount.user_id])
    await session.execute(statement)
    account = await session.get(WalletAccount, owner)
    await session.flush()
    return account


async def credit_once(
    session: AsyncSession, settings: Settings, owner: str, *,
    source_type: str, source_id: str, amount: int, reason_code: str,
    actor_id: str | None = None,
) -> str | None:
    if amount <= 0 or amount > settings.wallet_coin_amount_max:
        raise validation_error("common.error.validation")
    account = await ensure_account(session, owner)
    statement = insert_with_conflict_handling(session, WalletEntry).values(
        user_id=owner, amount=amount, reason_code=reason_code, source_type=source_type,
        source_id=source_id, actor_id=actor_id, created_at=utcnow(),
    ).on_conflict_do_nothing(
        index_elements=[WalletEntry.user_id, WalletEntry.source_type, WalletEntry.source_id],
    ).returning(WalletEntry.id)
    entry_id = (await session.execute(statement)).scalar_one_or_none()
    if entry_id is None:
        return None
    await session.execute(update(WalletAccount).where(WalletAccount.user_id == owner).values(
        balance_cache=WalletAccount.balance_cache + amount,
        version=WalletAccount.version + 1, updated_at=utcnow(),
    ))
    await session.flush()
    return entry_id


async def debit(
    session: AsyncSession, settings: Settings, owner: str, *,
    source_id: str, amount: int, reason_code: str,
) -> tuple[str, int]:
    if amount < 0 or amount > settings.wallet_coin_amount_max:
        raise validation_error("common.error.validation")
    await ensure_account(session, owner)
    await session.execute(
        select(WalletAccount.user_id).where(WalletAccount.user_id == owner).with_for_update()
    )
    if amount == 0:
        balance = await session.scalar(select(WalletAccount.balance_cache).where(WalletAccount.user_id == owner))
        return "", int(balance or 0)
    now = utcnow()
    updated = await session.execute(
        update(WalletAccount)
        .where(WalletAccount.user_id == owner, WalletAccount.balance_cache >= amount)
        .values(balance_cache=WalletAccount.balance_cache - amount,
                version=WalletAccount.version + 1, updated_at=now)
        .returning(WalletAccount.balance_cache)
    )
    balance = updated.scalar_one_or_none()
    if balance is None:
        raise wallet_error(409, "WALLET_INSUFFICIENT_FUNDS", "wallet.insufficient_funds")
    entry = WalletEntry(
        user_id=owner, amount=-amount, reason_code=reason_code, source_type="shop_purchase",
        source_id=source_id, created_at=now,
    )
    session.add(entry)
    await session.flush()
    return entry.id, int(balance)


async def balance_payload(session: AsyncSession, owner: str) -> dict:
    account = await ensure_account(session, owner)
    return {"balance": account.balance_cache, "version": account.version, "currency": "coin"}


async def _anchor_entry(session: AsyncSession, owner: str, cursor: str) -> WalletEntry:
    anchor = await session.scalar(select(WalletEntry).where(
        WalletEntry.id == cursor, WalletEntry.user_id == owner,
    ))
    if anchor is None:
        raise validation_error("common.error.validation")
    return anchor


async def transactions(
    session: AsyncSession, settings: Settings, owner: str, cursor: str | None, limit: int | None,
) -> dict:
    if limit is not None and limit > settings.wallet_page_size:
        raise validation_error("common.error.validation")
    size = limit or settings.wallet_page_size
    query = select(WalletEntry).where(WalletEntry.user_id == owner).order_by(
        WalletEntry.created_at.desc(), WalletEntry.id.desc(),
    )
    if cursor:
        anchor = await _anchor_entry(session, owner, cursor)
        query = query.where(
            (WalletEntry.created_at < anchor.created_at)
            | ((WalletEntry.created_at == anchor.created_at) & (WalletEntry.id < anchor.id))
        )
    rows = list(await session.scalars(query.limit(size + 1)))
    items = [
        {
            "id": row.id, "amount": row.amount, "reason_code": row.reason_code,
            "source_type": row.source_type, "created_at": row.created_at.isoformat(),
        }
        for row in rows[:size]
    ]
    return {"entries": items, "next_cursor": rows[size - 1].id if len(rows) > size else None}


def _plan_allows(user_plan: str, required: str | None) -> bool:
    return not required or PLAN_RANK.get(user_plan, 0) >= PLAN_RANK.get(required, 0)


def _availability(item: ShopItem, user_plan: str, balance: int, owned: bool) -> str:
    if owned:
        return "owned"
    if item.plan_exclusive and not _plan_allows(user_plan, item.plan_exclusive):
        return "locked_plan"
    if item.coin_price is None:
        return "locked_plan"
    if item.coin_price > balance:
        return "insufficient_funds"
    return "available"


async def catalog(
    session: AsyncSession, settings: Settings, user: User, item_type: str | None,
    cursor: str | None, limit: int | None,
) -> dict:
    if limit is not None and limit > settings.shop_catalog_page_size:
        raise validation_error("common.error.validation")
    if item_type is not None and item_type not in {"theme", "background", "frame"}:
        raise validation_error("common.error.validation")
    size = limit or settings.shop_catalog_page_size
    query = select(ShopItem).where(ShopItem.is_active.is_(True))
    if item_type:
        query = query.where(ShopItem.item_type == item_type)
    if cursor:
        anchor = await session.get(ShopItem, cursor)
        if anchor is None:
            raise validation_error("common.error.validation")
        query = query.where(
            (ShopItem.sort_order > anchor.sort_order)
            | ((ShopItem.sort_order == anchor.sort_order) & (ShopItem.id > anchor.id))
        )
    query = query.order_by(ShopItem.sort_order, ShopItem.id)
    rows = list(await session.scalars(query.limit(size + 1)))
    owned_ids = set(await session.scalars(select(OwnedItem.item_id).where(OwnedItem.user_id == user.id)))
    account = await ensure_account(session, user.id)
    items = []
    for item in rows[:size]:
        owned = item.id in owned_ids
        items.append({
            "id": item.id, "item_type": item.item_type, "name_key": item.name_key,
            "description_key": item.description_key, "asset_key": item.asset_key,
            "profile_asset_id": item.profile_asset_id, "coin_price": item.coin_price,
            "plan_exclusive": item.plan_exclusive,
            "availability": _availability(item, user.plan, account.balance_cache, owned),
            "owned": owned,
        })
    return {
        "items": items, "next_cursor": rows[size - 1].id if len(rows) > size else None,
        "catalog_version": settings.shop_catalog_version,
    }


async def owned_items(session: AsyncSession, owner: str) -> dict:
    rows = (await session.execute(
        select(OwnedItem, ShopItem)
        .join(ShopItem, OwnedItem.item_id == ShopItem.id)
        .where(OwnedItem.user_id == owner)
        .order_by(OwnedItem.acquired_at, OwnedItem.id)
    )).all()
    profile = await session.get(UserProfile, owner)
    equipped = {
        "theme": profile.theme_id if profile else None,
        "background": profile.background_id if profile else None,
        "frame": profile.frame_id if profile else None,
    }
    return {"items": [
        {
            "item_id": owned.item_id,
            "item_type": item.item_type,
            "profile_asset_id": item.profile_asset_id,
            "acquired_at": owned.acquired_at.isoformat(),
            "active": bool(item.profile_asset_id and equipped.get(item.item_type) == item.profile_asset_id),
        }
        for owned, item in rows
    ]}


def _purchase_response(purchase: ShopPurchase, amount_debited: int, balance: int) -> dict:
    return {
        "purchase_id": purchase.id, "item_id": purchase.item_id,
        "amount_debited": amount_debited, "balance": balance, "owned": True,
    }


async def purchase(
    session: AsyncSession, settings: Settings, user: User, item_id: str, idempotency_key: str | None,
) -> dict:
    if not idempotency_key or len(idempotency_key) > settings.wallet_idempotency_key_max_chars:
        raise validation_error("common.error.validation")
    existing = await session.scalar(select(ShopPurchase).where(
        ShopPurchase.user_id == user.id, ShopPurchase.idempotency_key == idempotency_key,
    ))
    if existing is not None:
        if existing.item_id != item_id:
            raise wallet_error(409, "PURCHASE_IDEMPOTENCY_CONFLICT", "wallet.idempotency_conflict")
        account = await ensure_account(session, user.id)
        debited = 0
        if existing.debit_entry_id:
            entry = await session.get(WalletEntry, existing.debit_entry_id)
            debited = -entry.amount if entry else 0
        return _purchase_response(existing, debited, account.balance_cache)

    item = await session.get(ShopItem, item_id)
    if item is None:
        raise not_found("common.not_found")
    if not item.is_active or item.coin_price is None:
        raise wallet_error(409, "ITEM_NOT_AVAILABLE", "shop.item_unavailable")
    if item.plan_exclusive and not _plan_allows(user.plan, item.plan_exclusive):
        raise wallet_error(409, "ITEM_NOT_AVAILABLE", "shop.item_unavailable")
    already = await session.scalar(select(OwnedItem.id).where(
        OwnedItem.user_id == user.id, OwnedItem.item_id == item_id,
    ))
    if already is not None:
        raise wallet_error(409, "ITEM_ALREADY_OWNED", "shop.item_owned")
    price = int(item.coin_price)
    await ensure_account(session, user.id)
    await session.execute(
        select(WalletAccount.user_id).where(WalletAccount.user_id == user.id).with_for_update()
    )
    current = int(await session.scalar(select(WalletAccount.balance_cache).where(
        WalletAccount.user_id == user.id,
    )) or 0)
    if price > current:
        raise wallet_error(409, "WALLET_INSUFFICIENT_FUNDS", "wallet.insufficient_funds")
    purchase_id = new_id()
    debit_entry_id, balance = await debit(
        session, settings, user.id, source_id=purchase_id, amount=price,
        reason_code="shop_purchase",
    )
    record = ShopPurchase(
        id=purchase_id, user_id=user.id, item_id=item.id, idempotency_key=idempotency_key,
        debit_entry_id=debit_entry_id or None, status="committed", created_at=utcnow(),
    )
    session.add(record)
    session.add(OwnedItem(
        user_id=user.id, item_id=item.id, purchase_entry_id=debit_entry_id or None,
        acquired_at=utcnow(),
    ))
    await session.flush()
    return _purchase_response(record, price, balance)


async def admin_adjust(
    session: AsyncSession, settings: Settings, *, admin_id: str, target_user_id: str,
    source_entry_id: str, amount: int, reason_code: str,
) -> dict:
    admin = await session.get(User, admin_id)
    if admin is None or admin.role != "admin" or admin.status != "active":
        raise wallet_error(403, "FORBIDDEN", "common.error.forbidden")
    if amount == 0 or abs(amount) > settings.wallet_coin_amount_max:
        raise validation_error("common.error.validation")
    original = await session.get(WalletEntry, source_entry_id)
    if original is None or original.user_id != target_user_id:
        raise not_found("common.not_found")
    if original.source_type not in {"achievement", "guide_step"} or original.amount <= 0:
        raise validation_error("common.error.validation")
    if abs(amount) > original.amount:
        raise validation_error("common.error.validation")
    audit_id = new_id()
    account = await ensure_account(session, target_user_id)
    if account.balance_cache + amount < 0:
        raise wallet_error(409, "WALLET_NEGATIVE_BALANCE", "wallet.operation_rejected")
    entry = WalletEntry(
        user_id=target_user_id, amount=amount, reason_code=reason_code, source_type="admin_adjust",
        source_id=audit_id, actor_id=admin_id, created_at=utcnow(),
    )
    session.add(entry)
    await session.execute(update(WalletAccount).where(WalletAccount.user_id == target_user_id).values(
        balance_cache=WalletAccount.balance_cache + amount,
        version=WalletAccount.version + 1, updated_at=utcnow(),
    ))
    session.add(WalletAdminAudit(
        id=audit_id, target_user_id=target_user_id, admin_id=admin_id, amount=amount,
        reason_code=reason_code, wallet_entry_id=entry.id, created_at=utcnow(),
    ))
    await session.flush()
    return {
        "wallet_entry_id": entry.id, "target_user_id": target_user_id, "amount": amount,
        "reason_code": reason_code, "audit_id": audit_id,
    }


async def reconcile(session: AsyncSession, owner: str) -> int:
    total = await session.scalar(select(func.coalesce(func.sum(WalletEntry.amount), 0)).where(
        WalletEntry.user_id == owner,
    ))
    account = await ensure_account(session, owner)
    if account.balance_cache != int(total or 0):
        account.balance_cache = int(total or 0)
        account.version += 1
        account.updated_at = utcnow()
        await session.flush()
    return account.balance_cache
