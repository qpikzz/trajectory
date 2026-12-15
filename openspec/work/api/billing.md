# API billing — планы и usage summary

## Общие конвенции

`/api/v1`, JSON; планы из `plan_config`; все пользовательские данные — из сессии; responses no-store для персонального summary.

## GET /api/v1/billing/plans

- Доступ: anonymous.
- Лимит: `RATE_BILLING_READ`.
- Ответ `200`: `plans[]` содержит `id`, `model_class`, `daily_tokens`, `monthly_tokens`, `extra_chats`, `storage_bytes`, `max_file_bytes`, `indexing_budget`, `exports_per_hour`, `export_max_bytes`; корневые поля `payment_status` и `version`.
- Значения всех plan fields приходят из deployment config; неизвестные конфигурационные значения приводят к `PLAN_CONFIG_INVALID`, не заменяются фиктивными нулями.
- Ошибки: `429 RATE_LIMITED`, `500 PLAN_CONFIG_INVALID`.

## GET /api/v1/billing/me

- Доступ: auth; `RATE_BILLING_READ`.
- Ответ `200`: `{"plan":"free|plus|pro","limits":{...},"usage":{"tokens_used":0,"tokens_limit":0,"storage_used_bytes":0,"storage_limit_bytes":0,"extra_chats_used":0,"extra_chats_limit":0},"effective_at":"..."}`.
- При own API key platform token usage/limit представлены `null`; other limits остаются.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## Изменение тарифа

- User endpoint для выбора/покупки тарифа не существует в MVP.
- Админский `PATCH /api/v1/admin/users/{target_id}/plan` описан в `api/admin.md`; только там меняется plan.

## Ошибки

`PLAN_CONFIG_INVALID(500)`, `RATE_LIMITED(429)`, `UNAUTHENTICATED(401)`. Error message — i18n key, не literal текста.

## Лимиты и трассировка

`RATE_BILLING_READ`, `PLAN_*` config из `billing.md`. Критерии: `CRITERIA.md` MVP-10, MVP-11; платёжные условия и интеграция не входят в контракт.

## Реализация BE-14-14-001

`version` отражает `PLAN_CONFIG_VERSION`, `payment_status` равен `payment_in_development`. Класс модели принимает значения `basic|standard|advanced`. Идентификаторы моделей и цена в ответ не входят. Сервер применяет меньший из общего и тарифного ограничения на размер файла или архива. В `/billing/me` поле `effective_at` равно времени последнего фактического изменения плана или создания аккаунта, если история ещё не велась.
