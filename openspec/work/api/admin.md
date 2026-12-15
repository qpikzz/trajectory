# API admin — управление, модерация и агрегаты

## Общие конвенции

Prefix `/api/v1/admin`; role `admin` checked server-side on every call; actor `user_id` from session; target ID is explicit route resource. Mutations require CSRF/Origin, one-time action-bound `reauth_token` (password + second factor, TTL ≤10 min), `reason_code`, and append-only audit. No endpoint returns user content.

## POST /api/v1/admin/reauth

- Доступ: admin; `RATE_ADMIN_REAUTH`.
- Для смены тарифа указан `action=change_plan`. Сначала передаются `current_password` и `action`. Сервер выдаёт `202` с полями `status=code_sent`, `expires_in=600` и отправляет одноразовый код на подтверждённую почту администратора.
- Повторить запрос с `current_password`, `action` и `second_factor_code` из письма. Повторный запрос кода аннулирует предыдущий код и доказательство той же сессии для этого действия.
- Ответ `200`: `{"reauth_token":"opaque","expires_in":600}`; token bound to admin session/action, one-use, stored hash-only.
- Ошибки: `400 ADMIN_REAUTH_REQUIRED`, `429 RATE_LIMITED`.

## GET /api/v1/admin/metrics

- Доступ: admin; `RATE_ADMIN_READ`.
- Query: `period` allowlist, `grain` enum, optional `plan`.
- Ответ `200`: aggregate registrations/activity/LLM usage by plan/errors; groups below `ADMIN_METRIC_MIN_COHORT` suppressed. No row per user.
- Ошибки: `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## GET /api/v1/admin/users

- Доступ: admin; `RATE_ADMIN_READ`.
- Query: `q` (username or normalized email search), `cursor`, `limit` ≤ `ADMIN_PAGE_SIZE_MAX`.
- Ответ: bounded result list `{id,username,email_masked,status,plan,created_at,last_active_at,usage_summary}`.
- Ошибки: `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## POST /api/v1/admin/users/{target_id}/block and /unblock

- Доступ: admin; CSRF, action-bound `reauth_token`, reason enum; `RATE_ADMIN_MUTATION`.
- Body: `reason_code`.
- Ответ `200`: `{id,status,updated_at}`; block revokes sessions and trusted devices transactionally.
- Ошибки: `404 NOT_FOUND`, `409 LAST_ADMIN`, `403 ADMIN_REAUTH_REQUIRED`, `422 ADMIN_REASON_REQUIRED`.

## PATCH /api/v1/admin/users/{target_id}/plan

- Доступ: admin; CSRF, reauth, reason; `RATE_ADMIN_MUTATION`.
- Передать одноразовый `reauth_token` в заголовке `X-Reauth-Token`.
- Body — `plan=free|plus|pro`, `reason_code=pilot|support|correction`. При повторном назначении текущего плана подтверждение расходуется, даты и журнал остаются прежними.
- Ответ `200`: `{id,old_plan,new_plan,effective_at}`; immediate effect, no resource deletion.
- Ошибки: `404 NOT_FOUND`, `422 PLAN_INVALID`, `403 ADMIN_REAUTH_REQUIRED`.

## POST /api/v1/admin/users/{target_id}/coin-corrections

- Доступ: admin; CSRF, reauth, reason; `RATE_ADMIN_MUTATION`.
- Body: `source_transaction_id`, `amount`, `reason_code`; amount bounded by eligible confirmed reward.
- Ответ `201`: `{transaction_id,balance,source_transaction_id}`.
- Ошибки: `404 NOT_FOUND`, `409 COIN_CORRECTION_NOT_ALLOWED`, `403 ADMIN_REAUTH_REQUIRED`.

## GET /api/v1/admin/moderation

- Доступ: admin; `RATE_ADMIN_READ`.
- Query: `kind=safety|quarantine`, `status`, cursor, limit.
- Ответ: metadata only; safety fragment ≤ `SAFETY_MODERATION_FRAGMENT_CHARS`, document is metadata only.
- Ошибки: `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## POST /api/v1/admin/moderation/{event_id}/review

- Доступ: admin; CSRF, reauth, `reason_code`; `RATE_ADMIN_MUTATION`.
- Body: `decision=reviewed|escalated|closed`, reason enum.
- Ответ `200`: `{event_id,status,reviewed_at}`; no source content returned.
- Ошибки: `404 NOT_FOUND`, `409 MODERATION_STATE_CONFLICT`, `403 ADMIN_REAUTH_REQUIRED`.

## DELETE /api/v1/admin/llm/penalties/{penalty_id}

- Доступ: admin; CSRF, reauth, reason; delegates existing `llm-gateway`; `RATE_ADMIN_MUTATION`.
- Ответ `204`; existing penalty remains auditable.
- Ошибки: `404 NOT_FOUND`, `403 ADMIN_REAUTH_REQUIRED`.

## DELETE /api/v1/admin/users/{target_id}/safety-cooldown

- Доступ: admin; CSRF, reauth, reason; `RATE_ADMIN_MUTATION`.
- Ответ `204`; only active cooldown may be cleared, event and audit are recorded.
- Ошибки: `404 NOT_FOUND`, `409 COOLDOWN_NOT_ACTIVE`, `403 ADMIN_REAUTH_REQUIRED`.

## GET /api/v1/admin/audit

- Доступ: admin read-only; `RATE_ADMIN_READ`.
- Query: bounded `from`, `to`, `action`, `actor_ref`, cursor.
- Ответ: append-only audit rows; no content, no export.
- Ошибки: `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## Ошибки, лимиты и трассировка

Коды: `FORBIDDEN(403)`, `ADMIN_REAUTH_REQUIRED(403)`, `ADMIN_REASON_REQUIRED(422)`, `NOT_FOUND(404)`, `LAST_ADMIN(409)`, `RATE_LIMITED(429)`. Тексты только через i18n keys. Лимиты: `RATE_ADMIN_READ`, `RATE_ADMIN_MUTATION`, `RATE_ADMIN_REAUTH`, `ADMIN_PAGE_SIZE_MAX`. Источники: `admin.md`, `auth.md`, `billing.md`, `coins-wallet.md`, `ai-safety.md`.
