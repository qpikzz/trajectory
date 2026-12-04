# Страница shop — каталог кастомизации

## Маршрут

`/shop`.

## Доступ

`auth`; catálogo and owned items are user-scoped. Purchases affect only the current user's wallet.

## Компоненты

- `ShopCatalogFilters` — theme/background/frame, coin-priced, plan-exclusive.
- `ShopItemCard` — price, ownership, active/entitlement status.
- `WalletBalance` and `PurchaseConfirmDialog`.
- `OwnedItemsPanel` — owned inventory with a link to the matching profile slot; equipping remains a separate profile action.

## Поля и валидация

- Client sends only `item_id` and `Idempotency-Key`; price/plan/source are server-owned.
- Disabled items cannot be purchased. Plan-only items have no coin price and use existing plan entitlement.
- `profile_asset_id` from the catalog identifies the profile theme/background/frame slot item; purchase does not equip it automatically.
- Confirm dialog states exact item and coin amount using i18n; no real-money checkout or refund flow in this scope.

## Состояния

- `loading`, `empty`, `success`, `error`, `limit`.
- `owned`, `insufficient_funds`, `plan_required`, `purchase_pending`, `purchase_complete`, `item_unavailable`, `rate_limited`.
- Retry after network error reuses the same idempotency key.

## Вызываемые эндпоинты

1. `GET /api/v1/wallet`
2. `GET /api/v1/wallet/catalog?type=&cursor=`
3. `GET /api/v1/wallet/owned`
4. `POST /api/v1/wallet/purchases` — body `item_id`, header `Idempotency-Key`
5. `GET /api/v1/wallet/transactions?cursor=`

## Адаптивность

Mobile-first, PWA; filters become a compact accessible selector. No wallet/catalog private responses cached by Service Worker.

## Доступность

Item cards have semantic titles, prices, ownership and availability text; purchase confirmation is keyboard accessible and announces success/failure; low-balance state never relies on color.

## Визуал

Use `specs/DESIGN.md` tokens only; stable design file is empty and no new palette is defined.
