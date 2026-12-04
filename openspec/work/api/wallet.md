# API wallet — виртуальный баланс и магазин

## Общие конвенции

`/api/v1`, JSON/error envelope, auth + CSRF mutations, `user_id` from session, RLS, foreign resources → `404 NOT_FOUND`, no-store. Нет endpoint передачи/обмена coins или cash purchase.

## GET /api/v1/wallet

- Rate `RATE_WALLET_READ`.
- Response `200`: `{balance,version,currency:"coin"}`; balance is signed ledger sum and never negative.

## GET /api/v1/wallet/transactions

- Query `cursor?`, `limit` ≤ `WALLET_PAGE_SIZE`.
- Response `{entries:[{id,amount,reason_code,source_type,created_at}],next_cursor}`; source_id/actor_id скрыты от пользователя.
- Rate `RATE_WALLET_READ`.

## GET /api/v1/wallet/catalog

- Query `type?=theme|background|frame`, cursor.
- Response `{items:[{id,item_type,name_key,description_key,asset_key,profile_asset_id|null,coin_price|null,plan_exclusive|null,availability,owned}],next_cursor,catalog_version}`. `profile_asset_id` is the opaque profile catalog ID to equip via `PATCH /api/v1/profile/me`; `plan_exclusive` contains the required plan when set. Entitlement and owned status are computed server-side.
- No price or availability is trusted from client.

## GET /api/v1/wallet/owned

- Response `{items:[{item_id,item_type,profile_asset_id|null,acquired_at,active}]}` for current user only.

## POST /api/v1/wallet/purchases

- Auth + CSRF; `Idempotency-Key` required and limited by `WALLET_IDEMPOTENCY_KEY_MAX_CHARS`; `RATE_WALLET_WRITE`.
- Body `{item_id:UUID}` only. Server checks catalog, current plan, ownership and ledger balance; single transaction appends debit and owned item.
- Response `201`: `{purchase_id,item_id,amount_debited,balance,owned:true}`; replay same key+payload returns original response.
- Purchase grants ownership only; it does not change `theme_id`, `background_id` or `frame_id`. The user equips the returned profile asset ID on `/profile`.
- Errors `404 NOT_FOUND`, `409 WALLET_INSUFFICIENT_FUNDS`, `409 ITEM_ALREADY_OWNED`, `409 ITEM_NOT_AVAILABLE`, `409 PURCHASE_IDEMPOTENCY_CONFLICT`, `409 WALLET_VERSION_CONFLICT`, `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## Admin adjustment

No user-facing wallet adjustment route. Admin-module capability appends a separately audited `admin_adjust` ledger entry; actor, target, amount and reason code are validated by RBAC/audit boundaries.

## Ошибки и лимиты

`NOT_FOUND(404)`, `WALLET_INSUFFICIENT_FUNDS(409)`, `WALLET_NEGATIVE_BALANCE(409)`, `ITEM_ALREADY_OWNED(409)`, `ITEM_NOT_AVAILABLE(409)`, `PURCHASE_IDEMPOTENCY_CONFLICT(409)`, `WALLET_VERSION_CONFLICT(409)`, `VALIDATION_ERROR(422)`, `RATE_LIMITED(429)`.

Config: `RATE_WALLET_READ`, `RATE_WALLET_WRITE`, `WALLET_PAGE_SIZE`, `WALLET_COIN_AMOUNT_MAX`, `WALLET_IDEMPOTENCY_KEY_MAX_CHARS`, `SHOP_CATALOG_PAGE_SIZE`, `SHOP_ITEM_PRICE_*`, `SHOP_CATALOG_VERSION`, `WALLET_RECONCILIATION_INTERVAL`.

## Трассировка

`work/modules/coins-wallet.md`, `achievements.md`, `profile.md`; `CRITERIA.md` MVP-08.
