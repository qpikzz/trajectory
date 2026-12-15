from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


async def owns_profile_asset(
    session: AsyncSession, user_id: str, item_type: str, profile_asset_id: str,
) -> bool:
    """Check cosmetic ownership through the coins-wallet module seam.

    Purchases and the wallet are a separate task. Without that module profile
    only grants plan entitlement, never invented ownership.
    """
    try:
        from ..wallet_models import OwnedItem, ShopItem
    except ImportError:
        return False

    return (
        await session.scalar(
            select(OwnedItem.id)
            .join(ShopItem, OwnedItem.item_id == ShopItem.id)
            .where(
                OwnedItem.user_id == user_id,
                ShopItem.item_type == item_type,
                ShopItem.profile_asset_id == profile_asset_id,
            )
            .limit(1)
        )
    ) is not None
