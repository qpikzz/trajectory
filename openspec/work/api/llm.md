# API llm — ключи, usage и лимиты

## Общие конвенции

- Префикс `/api/v1`; JSON для управляющих вызовов; формат ошибки `{"error":{"code","message","fields"}}`; `message` содержит i18n key, перевод выполняется по locale catalog.
- Защищённые маршруты используют сессию и CSRF.
- `user_id` берётся только из сессии.
- Ключ никогда не возвращается в ответе.

## POST /api/v1/settings/llm-keys

- Доступ: auth.
- CSRF обязателен.
- Лимит попыток: `LLM_KEY_ADD_ATTEMPTS`, задаётся конфигом.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `provider` | enum | `gigachat|openrouter|claude` |
| `api_key` | string | non-empty, без plaintext в логах |

- Действие: для любого провайдера сервер проверяет активное согласие `ai_provider_processing`. Для OpenRouter/Claude сервер дополнительно проверяет актуальное согласие `cross_border_transfer`, привязанное к этому провайдеру. Проверка выполняется по версии в `privacy-consent`; клиент не может заменить её boolean-полем. Затем выполняется тестовый минимальный вызов и успешный ключ шифруется AES-256-GCM.
- Ответ `201`: `{ "provider", "last4", "created_at", "key_version", "status": "verified" }`.
- Ошибки: `422 VALIDATION_ERROR`, `403 AI_PROVIDER_CONSENT_REQUIRED`, `422 CROSS_BORDER_CONSENT_REQUIRED`, `409 CONSENT_VERSION_OUTDATED`, `422 PROVIDER_KEY_INVALID`, `429 RATE_LIMITED`, `502 LLM_PROVIDER_UNAVAILABLE`.

## POST /api/v1/settings/llm-keys/{provider}/verify

- Доступ: auth.
- Проверяет сохранённый ключ минимальным вызовом.
- Ответ `200`: `{ "provider", "last4", "status": "verified", "verified_at" }`.
- Ошибки: `404 NOT_FOUND`, `422 PROVIDER_KEY_INVALID`, `429 RATE_LIMITED`, `502 LLM_PROVIDER_UNAVAILABLE`.

## DELETE /api/v1/settings/llm-keys/{provider}

- Доступ: auth.
- Удаляет ciphertext и DEK записи пользователя.
- Ответ `204`.
- Ошибки: `404 NOT_FOUND`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## GET /api/v1/settings/llm-keys

- Доступ: auth.
- Ответ `200`:

```json
{"keys":[{"provider":"gigachat","last4":"ab12","key_version":"1","created_at":"2026-12-04T10:00:00Z","status":"verified"}]}
```

- Plaintext отсутствует.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## GET /api/v1/llm/usage

- Доступ: auth.
- Ответ:

| Поле | Тип |
|---|---|
| `plan` | enum free/plus/pro |
| `period_start` | ISO-8601 |
| `reset_at` | ISO-8601 |
| `timezone` | string |
| `tokens_used` | integer |
| `tokens_limit` | integer |
| `tokens_remaining` | integer |
| `penalty_factor` | number |
| `cooldown_until` | ISO-8601/null |
| `key_source` | enum system/own/null |

- При собственном ключе `tokens_limit` и `tokens_remaining` — `null`, platform limit неприменим.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## GET /api/v1/admin/llm/penalties

- Доступ: admin.
- Ответ содержит пользовательские агрегаты без текста промптов.
- Ошибки: `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`.

## POST /api/v1/admin/llm/penalties

- Доступ: admin.
- CSRF обязателен.
- Запрос: `factor` number >0, `reason` enum или i18n token, `expires_at` ISO-8601, `user_id` UUID.
- Действие вызывает gateway.apply_penalty.
- Ответ `200`: `{ "penalty_id", "factor", "remaining", "expires_at" }`.
- Ошибки: `422 VALIDATION_ERROR`, `404 NOT_FOUND`, `403 FORBIDDEN`.

## DELETE /api/v1/admin/llm/penalties/{penalty_id}

- Доступ: admin.
- Снимает штраф.
- Ответ `204`.

## Сводная таблица ошибок

| Код | HTTP | Условие |
|---|---:|---|
| `AI_PROVIDER_CONSENT_REQUIRED` | 403 | нет актуального согласия на обработку данных ИИ-провайдером |
| `CROSS_BORDER_CONSENT_REQUIRED` | 422 | OpenRouter/Claude без актуального согласия для этого провайдера |
| `PROVIDER_KEY_INVALID` | 422 | тестовый вызов отклонён |
| `LLM_PROVIDER_UNAVAILABLE` | 502 | провайдер недоступен |
| `LLM_LIMIT_EXCEEDED` | 429 | суточный лимит |
| `SAFETY_COOLDOWN` | 429 | активный кулдаун |
| `RATE_LIMITED` | 429 | лимит попыток/RPM |
| `NOT_FOUND` | 404 | чужой или отсутствующий ключ/штраф |

## Трассировка

- `work/modules/llm-gateway.md`
- `work/modules/ai-safety.md`
- `work/modules/privacy-consent.md`

### Суточное и месячное окна в BE-07-08-002

Основные поля относятся к суткам. Поле `monthly` возвращает `period_start`, `reset_at`,
`tokens_used`, `tokens_limit`, `tokens_remaining` за локальный календарный месяц.
`tokens_used` в обоих окнах включает активные резервы, пока вызовы выполняются.
При `LLM_LIMIT_EXCEEDED` сервер передаёт `error.fields.reset_at` и `Retry-After`.
Если оба окна блокируют запрос, возвращается более поздний момент сброса.
