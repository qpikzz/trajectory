# API guide — состояние вводного гайда

## Общие конвенции

`/api/v1`, JSON, auth + CSRF для mutations, `user_id` только из сессии, owner-scoped RLS; responses no-store.

## GET /api/v1/guide/me

- Доступ: auth; `RATE_GUIDE_READ`.
- Ответ `200`: `{"guide_version":"...","phase":"tour|actions","status":"not_started|in_progress|completed|skipped","steps":[{"step_id":"...","kind":"tour|action","status":"pending|confirmed","confirmed_at":null,"reward_status":"not_eligible|eligible|credited"}],"last_step_id":null}`.
- `phase=tour` — тур «С чего начать» после онбординга; `phase=actions` — шаги реальных действий. Тур и действия используют один owner-scoped progress.
- Шаг тура подтверждается серверным событием: mentor chat создан, первое сообщение сохранено, раздел открыт аутентифицированным route-open событием. `step_completed` от клиента не принимается.
- `reward_status=credited` возвращается только при существующем wallet transaction ID; сумма не выводится до начисления; шаги тура не дают наград.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.
- `dismissed` сообщает, что пользователь закрыл подсказку. Незавершённый онбординг возвращает `403 GUIDE_ONBOARDING_REQUIRED`.

## POST /api/v1/guide/start, /dismiss и /route-open

- Все три операции требуют сессию и CSRF. `start` начинает прохождение, `dismiss` скрывает его, сохраняя события.
- `route-open` принимает только `{"path":"/plan"}` с путём из списка `/plan`, `/schedule`, `/storage`, `/notes`, `/progress`, `/profile`, `/settings`. AppShell отправляет его после рендера аутентифицированного маршрута. Сервер сопоставляет путь с собственным списком шагов и создаёт одну запись на шаг и версию. Пользователь, прогресс и данные доказательства вычисляются на сервере.
- Браузер передаёт URL открытой страницы в `Referer`. Если путь не совпадает с заявленным разделом, шаг остаётся без подтверждения, ответ `422 GUIDE_EVENT_INVALID`.
- Ответ каждой операции — текущее состояние, как у `GET /guide/me`. Поля клиентского подтверждения не принимаются.

## POST /api/v1/guide/skip

- Доступ: auth + CSRF; `RATE_GUIDE_WRITE`.
- Body: `guide_version` current; никаких `step_completed`, `evidence_id` или reward amount.
- Ответ `200`: `{"status":"skipped","mentor_chat_id":"uuid"}`; `ensure_mentor_chat` идемпотентен. Пропуск тура не подтверждает оставшиеся шаги и не создаёт события.
- Ошибки: `409 GUIDE_VERSION_OUTDATED`, `429 RATE_LIMITED`, `500 GUIDE_ACTION_FAILED`.

## POST /api/v1/guide/restart

- Доступ: auth + CSRF; `RATE_GUIDE_WRITE`.
- Body: empty object.
- Ответ `200`: current guide state; предыдущие step events и wallet transactions сохраняются, reward не повторяется.
- Ошибки: `429 RATE_LIMITED`.

## Server-side domain events

Для чата, сообщения и заметки сервер сверяет сохранённые записи владельца при чтении или обновлении состояния гайда. Приветствие ассистента не подтверждает отправку сообщения. Покупка останется ожидающей до интеграции с wallet. Шаги тура и действия без подтверждённого учебного события не начисляют монеты.

## Ошибки, лимиты и трассировка

`GUIDE_EVENT_INVALID(422)`, `GUIDE_VERSION_OUTDATED(409)`, `GUIDE_ACTION_FAILED(500)`, `RATE_LIMITED(429)`. Лимиты `RATE_GUIDE_READ`, `RATE_GUIDE_WRITE`; `guide.md`, `coins-wallet.md`, `CRITERIA.md` MVP-01/05/08/10.
