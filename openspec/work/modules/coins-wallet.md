# Модуль coins-wallet — кошелёк и магазин кастомизации

## Назначение

Ведёт проверяемый журнал виртуальных coins и продаёт за них косметические предметы профиля. Кошелёк не является денежным счётом, платежом или способом перевода ценности между пользователями.

## Границы

Не входит: реальные платежи, конвертация/вывод coins, переводы между пользователями, тарифный биллинг и админ-панель. Доступ к тарифным эксклюзивам определяется только server-side plan.

## Роли и доступ

- `user`: читает свой баланс/ledger, каталог, покупки и owned items; может покупать предметы за coins только для себя.
- `admin`: корректирует начисления только отдельной разрешённой операцией с actor ID, причиной и append-only аудитом.
- `user_id` только из сессии; чужой wallet/item/purchase → `404 NOT_FOUND`; RLS обязательна.

## Сценарии

1. Wallet получает идемпотентный credit от `guide_step`, `achievement` или проверенного `admin_adjust`; источники начислений допустимы только при ссылке на подтверждённое учебное действие.
2. Пользователь выбирает доступный предмет каталога; сервер в одной транзакции проверяет цену, plan entitlement, владение и достаточный баланс, затем списывает coins и выдаёт item.
3. Каталог показывает бесплатные, coin-priced и plan-exclusive предметы отдельно.
4. Повтор покупки/повтор source event не списывает/не начисляет coins повторно; возвратов и передачи предмета другому пользователю нет.

## Правила и валидация

- `wallet_entry` — append-only ledger. `amount` — signed integer: positive credit, negative debit; source `guide_step|achievement|shop_purchase|admin_adjust`; причины — i18n reason code без свободного PII текста.
- `guide_step` начисляет только за уникальный approved step, уже подтверждённый мини-проверкой/knowledge-check; просмотры экранов и обычное завершение анкеты не награждаются. `admin_adjust` только корректирует/реверсирует сумму существующего reward с исходным confirmed evidence, не является discretionary coins grant.
- Уникальность `(user_id, source_type, source_id)` запрещает двойное начисление/списание. Нельзя UPDATE/DELETE ledger rows через пользовательский API.
- Баланс отображается как `SUM(amount)` из ledger. Для атомарного enforcement допускается транзакционная projection `wallet_account.balance_cache` с `CHECK balance_cache >= 0`; ledger и projection обновляются одной транзакцией с блокировкой account. Reconciliation сверяет cache с ledger.
- Покупка: integer price ≥0 из серверного каталога; `Idempotency-Key` обязателен. Уникально `(user_id, idempotency_key)` и `(user_id,item_id)` у owned items. Повтор ключа возвращает исходный результат, повтор другого ключа для owned item — `409 ITEM_ALREADY_OWNED` без повторного списания.
- Магазин содержит косметические `theme|background|frame`; item fields и price задаёт catalog/config. Цена и coin rewards — заглушки, задаёт аналитик.
- Для plan-exclusive предметов `coin_price=null`, покупка за coins недоступна; entitlement проверяется по текущему `free|plus|pro` из серверной сессии, не из request body. Названия тарифов/цены/платные обещания эта спека не вводит.
- Coins не покупаются за реальные деньги, не имеют обмена/вывода/передачи и не создают переводимого пользовательского долга. Если планируется real-money purchase или монетизация — отдельное решение и legal review до реализации.
- Возвратов нет; ошибка покупки до commit не должна создавать debit или owned item. Админская корректировка — отдельное ledger row `admin_adjust` + immutable audit entry, обязательно с ссылкой на исходную награду/подтверждённое evidence; обычный пользователь endpoint отсутствует.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `wallet_entry` | id, user_id, amount, reason_code, source_type, source_id, actor_id, created_at | append-only; unique(user_id, source_type, source_id) |
| `wallet_account` | user_id, balance_cache, version, updated_at | projection; balance_cache ≥0; RLS |
| `shop_item` | id, item_type, name_key, description_key, asset_key, profile_asset_id nullable, coin_price, plan_exclusive, is_active, catalog_version | `item_type=theme|background|frame`; `profile_asset_id` maps an item to the matching profile catalog ID; no user-provided asset path |
| `owned_item` | id, user_id, item_id, purchase_entry_id, acquired_at | unique(user_id,item_id), owner-only |
| `wallet_admin_audit` | id, target_user_id, admin_id, amount, reason_code, wallet_entry_id, created_at | append-only, admin-only |
| `shop_purchase` | id, user_id, item_id, idempotency_key, debit_entry_id, status, created_at | unique idempotency key and user/item |

## Состояния и переходы

Purchase: `requested → committed`; отказ до commit не изменяет wallet. Catalog item: `active → inactive`; owned item сохраняет entitlement согласно отдельной profile policy. Админская корректировка добавляет новую ledger запись, не переписывает прежнюю. Wallet projection: `consistent|reconciliation_required`.

## Безопасность

Транзакционная блокировка account и уникальные ключи предотвращают race/double spend. RLS защищает wallet и owned items. Клиент не задаёт сумму, plan, reason, actor или source of reward. Никаких логов полного кошелька/учебного контекста; audit содержит только идентификаторы, код причины и сумму. Публичный профиль не раскрывает баланс или ledger.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Двойная трата при гонке | transaction lock + conditional balance update + unique purchase | конкурентные покупки суммой выше баланса: неотрицательный итог, один commit | wallet-concurrency |
| Двойная награда | unique source tuple + idempotent credit | replay guide/achievement event добавляет одну запись | wallet-idempotency |
| Отрицательный баланс | projection check + ledger reconciliation | дебет больше остатка отклонён атомарно | wallet-invariants |
| Подмена цены/плана | только server catalog/session entitlement | поддельные price/plan поля extra-forbid | wallet-api-security |
| IDOR в магазине/ledger | session scope + RLS | user B wallet/purchase A → 404 | wallet-security |
| Неаудируемая/неподтверждённая корректировка | admin-only audit и ссылка на исходное confirmed evidence | без исходной награды/evidence корректировка запрещена | wallet-audit |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | чужой/отсутствующий resource | `common.not_found` |
| `WALLET_INSUFFICIENT_FUNDS` | coins недостаточно | `wallet.insufficient_funds` |
| `WALLET_NEGATIVE_BALANCE` | операция нарушает инвариант | `wallet.operation_rejected` |
| `ITEM_ALREADY_OWNED` | повторная покупка owned item | `shop.item_owned` |
| `ITEM_NOT_AVAILABLE` | предмет выключен/недоступен по plan | `shop.item_unavailable` |
| `PURCHASE_IDEMPOTENCY_CONFLICT` | один ключ с другим payload | `wallet.idempotency_conflict` |
| `WALLET_VERSION_CONFLICT` | stale wallet version | `wallet.version_conflict` |
| `RATE_LIMITED` | частота запросов превышена | `common.rate_limited` |
| `VALIDATION_ERROR` | некорректный item/key | `common.validation_error` |

## Нефункциональные требования

- Config: `RATE_WALLET_READ`, `RATE_WALLET_WRITE`, `WALLET_PAGE_SIZE`, `WALLET_COIN_AMOUNT_MAX`, `SHOP_CATALOG_PAGE_SIZE`, `SHOP_ITEM_PRICE_*`, `SHOP_CATALOG_VERSION`, `WALLET_RECONCILIATION_INTERVAL`; стартовые цены/награды — заглушки, задаёт аналитик.
- Изменения баланса и ledger выполняются транзакционно; ledger не удаляется при покупке/отзыве права.
- LLM не используется. User-facing keys `wallet.*`, `shop.*`, `common.*`, локали `ru`, `en`, `zh`.

## Реализация (BE-13-12-002)

- Каталог магазина строится из существующих профильных ассетов (`PROFILE_THEMES`, `PROFILE_BACKGROUNDS`, `PROFILE_FRAMES`) через `shop_item.profile_asset_id`; новые ассеты не вводятся. `id` предмета — детерминированный UUID от id ассета.
- Coin-priced — темы без плана (`theme_mint/ocean/forest/sunset`, цены `SHOP_ITEM_PRICE_*`); plan-exclusive — ассеты с `required_plan`; default-ассеты бесплатные (`coin_price=0`).
- `admin_adjust` — сервисная admin-операция `services.wallet.admin_adjust` с `wallet_admin_audit`; HTTP-маршрут добавит admin-модуль (`BE-14-14-003`).
- `debit` использует условный `UPDATE ... WHERE balance_cache >= amount`; на PostgreSQL дополнительно `SELECT ... FOR UPDATE`.

## Зависимости

- `achievements`: атомарное `credit_once(user_id, source_type, source_id, amount)`.
- Guide: внутреннее идемпотентное начисление только за guide step, прошедший подтверждение knowledge-check; user не может назначить сумму/source.
- `auth`: session user_id/current plan; admin capability для отдельной корректировки.
- `profile`: wallet catalog links `shop_item.profile_asset_id` to the corresponding profile catalog ID; this is a catalog mapping, not a runtime dependency. Profile calls `owns_profile_asset` to validate equipment. Purchases never equip items automatically.
- `security-baseline`: idempotency, rate limits, audit.

## Критерии приёмки

- Дано два параллельных debit, Когда сумма больше баланса, Тогда не более допустимых покупок завершено и баланс никогда не ниже нуля.
- Дано повторный `achievement`/`guide_step` source event, Когда начисление повторено, Тогда второй ledger row не добавлен.
- Дано повтор покупки с тем же idempotency key, Тогда исходный результат возвращён без нового debit.
- Дано coin-priced item недоступен по plan, Тогда его нельзя купить даже при подмене клиентского запроса.

## Трассировка

- `CRITERIA.md`: MVP-08, MVP-11.
- `QUALITY-RUBRIC.md`: не применимо — ledger/shop не формируют учебные рекомендации.
- `LEGAL.md`: §§3.1, 3.4, 6, 9.
