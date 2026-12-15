# API guide — состояние вводного гайда

## Общие конвенции

`/api/v1`, JSON, `Cache-Control: no-store`; для mutations требуются сессия и CSRF (`X-CSRF-Token`); `user_id` только из сессии, owner-scoped RLS. Все эндпоинты требуют завершённого онбординга, иначе `403 GUIDE_ONBOARDING_REQUIRED`. Лимиты: `RATE_GUIDE_READ` (`guide.read`, 60 сек) для `GET`, `RATE_GUIDE_WRITE` (`guide.write`, 60 сек) для POST. Изменяющие запросы блокируют владельца (`lock_owner`).

## GET /api/v1/guide/me

- Доступ: auth + завершённый онбординг; `RATE_GUIDE_READ`.
- Если прогресс существует и не skipped/dismissed, сервер синхронизирует доменные доказательства (mentor chat, первое сообщение пользователя, первая заметка) и возвращает актуальное состояние.
- Ответ `200`:

```json
{
  "guide_version": "tour-v1",
  "phase": "tour|actions",
  "status": "not_started|in_progress|completed|skipped",
  "dismissed": false,
  "last_step_id": null,
  "steps": [
    {
      "step_id": "mentor_chat",
      "kind": "tour|action",
      "status": "pending|confirmed",
      "confirmed_at": null,
      "reward_status": "not_eligible"
    }
  ]
}
```

- `steps` всегда содержит 12 шагов в порядке: 8 `tour` (`mentor_chat`, `first_message`, `plan`, `schedule`, `storage`, `notes`, `progress`, `settings`) и 4 `action` (`create_note`, `open_profile`, `open_settings`, `shop_purchase`).
- `phase=tour`, пока не подтверждены все 8 шагов тура; затем `actions`. `phase=actions` возможен и при `status=in_progress` (например, тур завершён, но действия ещё pending).
- `reward_status` всегда `not_eligible`: награды не начисляются, wallet-транзакций у guide нет.
- `dismissed` показывает, закрыл ли пользователь подсказку; `last_step_id` — шаг последнего впервые записанного события.
- Ошибки: `401 UNAUTHENTICATED`, `403 GUIDE_ONBOARDING_REQUIRED`, `429 RATE_LIMITED`.

## POST /api/v1/guide/start

- Доступ: auth + onboarding + CSRF; `RATE_GUIDE_WRITE`.
- Тело не требуется. Идемпотентно создаёт `guide_progress` для текущей версии (`ON CONFLICT DO NOTHING`) и возвращает текущее состояние, как `GET /guide/me`. Повторный вызов не сбрасывает события и флаги.

## POST /api/v1/guide/skip

- Доступ: auth + onboarding + CSRF; `RATE_GUIDE_WRITE`.
- Body: `{"guide_version":"tour-v1"}`; лишние поля запрещены (`extra=forbid`).
- При несовпадении версии — `409 GUIDE_VERSION_OUTDATED`.
- Создаёт/получает прогресс, идемпотентно вызывает `ensure_mentor_chat(session, user_id, locale)`, выставляет `skipped_at` (если ещё не установлен). Оставшиеся шаги не подтверждаются, события не создаются.
- Ответ `200`: `{"status":"skipped","mentor_chat_id":"uuid"}`.
- Ошибки: `403 GUIDE_ONBOARDING_REQUIRED`, `409 GUIDE_VERSION_OUTDATED`, `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## POST /api/v1/guide/dismiss

- Доступ: auth + onboarding + CSRF; `RATE_GUIDE_WRITE`.
- Тело не требуется. Создаёт прогресс при необходимости, выставляет `dismissed_at` (если ещё не установлен), сохраняет подтверждённые события.
- Ответ `200`: текущее состояние, как у `GET /guide/me`.

## POST /api/v1/guide/restart

- Доступ: auth + onboarding + CSRF; `RATE_GUIDE_WRITE`.
- Тело не требуется. Создаёт прогресс при необходимости, сбрасывает `dismissed_at` и `skipped_at`; `started_at`, `completed_at`, `last_step_id` и все `guide_step_event` сохраняются.
- Ответ `200`: текущее состояние. Если все шаги тура уже подтверждены, `status` остаётся `completed`; UI переходит в режим повторного прохождения.
- Ошибки: `401`, `403`, `429`.

## POST /api/v1/guide/route-open

- Доступ: auth + onboarding + CSRF; `RATE_GUIDE_WRITE`.
- Body: `{"path":"/plan"}`; допустимые значения: `/plan`, `/schedule`, `/storage`, `/notes`, `/progress`, `/settings`, `/profile`. Схема `extra=forbid`; неизвестный путь отклоняется валидацией.
- Проверка источника: заголовок `Referer` должен иметь схему `http/https`, непустой `netloc` и путь (без завершающего `/`), совпадающий с `path`. Если передан `Origin`, он должен совпадать с `scheme://netloc` из `Referer`. При нарушении — `422 GUIDE_EVENT_INVALID`.
- Сопоставление путей: `/plan → plan`, `/schedule → schedule`, `/storage → storage`, `/notes → notes`, `/progress → progress`, `/settings → settings + open_settings`, `/profile → open_profile`.
- События записываются только если у пользователя уже есть `guide_progress` и он не skipped/dismissed. При отсутствии прогресса ответ — состояние `not_started`, прогресс не создаётся. Повторный вызов не создаёт дублей.
- Ответ `200`: текущее состояние, как у `GET /guide/me`.
- Ошибки: `401`, `403`, `422 GUIDE_EVENT_INVALID` / `VALIDATION_ERROR`, `429`.

## Server-side domain events

- `mentor_chat`: наличие чата пользователя с `kind="mentor"`; `source_event_id` = ID чата.
- `first_message`: первое по `created_at, id` сообщение с `role="user"` в mentor-чате; `source_event_id` = ID сообщения. Приветствие ассистента шаг не подтверждает.
- `create_note`: первая неудалённая заметка пользователя; `source_event_id` = ID заметки.
- `open_profile` и `open_settings` подтверждаются только `route-open` (`/profile`, `/settings`). Синхронизация выполняется при `GET /me` и в snapshot после mutation.
- `shop_purchase` остаётся pending: отдельного API кошелька в guide нет.
- Клиентские поля подтверждения (`step_completed`, `evidence_id`, `reward`) не принимаются.

## Ошибки, лимиты и трассировка

- `401 UNAUTHENTICATED`.
- `403 GUIDE_ONBOARDING_REQUIRED`.
- `409 GUIDE_VERSION_OUTDATED`.
- `422 GUIDE_EVENT_INVALID` / `VALIDATION_ERROR`.
- `429 RATE_LIMITED`.
- `GUIDE_ACTION_FAILED` в текущей реализации не возвращается; необработанные ошибки идут через общий обработчик 500.

Лимиты: `RATE_GUIDE_READ`, `RATE_GUIDE_WRITE` (по 60 сек). Связанные документы: `modules/guide.md`, `pages/guide.md`, `coins-wallet.md`, `CRITERIA.md` MVP-01/05/08/10.
