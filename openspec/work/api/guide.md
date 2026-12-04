# API guide — состояние вводного гайда

## Общие конвенции

`/api/v1`, JSON, auth + CSRF для mutations, `user_id` только из сессии, owner-scoped RLS; responses no-store.

## GET /api/v1/guide/me

- Доступ: auth; `RATE_GUIDE_READ`.
- Ответ `200`: `{"guide_version":"...","status":"not_started|in_progress|completed|skipped","steps":[{"step_id":"...","status":"pending|confirmed","confirmed_at":null,"reward_status":"not_eligible|eligible|credited"}],"last_step_id":null}`.
- `reward_status=credited` возвращается только при существующем wallet transaction ID; сумма не выводится до начисления.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## POST /api/v1/guide/skip

- Доступ: auth + CSRF; `RATE_GUIDE_WRITE`.
- Body: `guide_version` current; никаких `step_completed`, `evidence_id` или reward amount.
- Ответ `200`: `{"status":"skipped","mentor_chat_id":"uuid"}`; `ensure_mentor_chat` идемпотентен.
- Ошибки: `409 GUIDE_VERSION_OUTDATED`, `429 RATE_LIMITED`, `500 GUIDE_ACTION_FAILED`.

## POST /api/v1/guide/restart

- Доступ: auth + CSRF; `RATE_GUIDE_WRITE`.
- Body: empty object.
- Ответ `200`: current guide state; предыдущие step events и wallet transactions сохраняются, reward не повторяется.
- Ошибки: `429 RATE_LIMITED`.

## Server-side domain events

Клиентского endpoint для подтверждения шага нет. `notes`, `mentor-chat`, `profile`, `settings`, `wallet` публикуют server events после успешного domain transaction; handler дедуплицирует `source_event_id`. В MVP guide UI actions без confirmed learning evidence не начисляют coins.

## Ошибки, лимиты и трассировка

`GUIDE_EVENT_INVALID(422)`, `GUIDE_VERSION_OUTDATED(409)`, `GUIDE_ACTION_FAILED(500)`, `RATE_LIMITED(429)`. Лимиты `RATE_GUIDE_READ`, `RATE_GUIDE_WRITE`; `guide.md`, `coins-wallet.md`, `CRITERIA.md` MVP-01/05/08/10.
