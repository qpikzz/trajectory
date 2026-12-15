# API plan — планы и задачи

## Общие конвенции

`/api/v1`, JSON/error envelope, auth + CSRF mutations, user_id from session, RLS, чужие IDs → `404 NOT_FOUND`; private response no-store. ETag/version обязателен для изменяющих плановых сущностей.

В DEV-08-11-002 реализован недельный минимум: чтение недели, генерация, чтение предпросмотра, подтверждение и отклонение. Диапазон задаётся включительно с понедельника по воскресенье. `GET` возвращает сохранённые задачи и `proposal_id` текущего черновика, если он есть. В предпросмотре `diff` содержит `add`, `update` и `remove`. Для подтверждения и отклонения используется ETag черновика. Подтверждение заново вычисляет и валидирует вариант с актуальными входами. Если результат изменился, сервер возвращает `409 PLAN_VERSION_CONFLICT`.

Для генерации нужны доступное время в текущей анкете, минимум один предмет и семестр с датами в запрошенной неделе. Отсутствие входа возвращает соответственно `422 PLAN_STUDY_TIME_REQUIRED`, `422 PLAN_SUBJECT_REQUIRED` или `422 PLAN_SEMESTER_REQUIRED`.

## GET /api/v1/plan

- Query: `view=month|week`, `from`, `to`; range ≤ `PLAN_MAX_HORIZON_DAYS`.
- Response `200`: `{plan_id, version, timezone, horizon, tasks:[{id,subject_id,topic_id,kind,starts_at,ends_at,estimated_minutes,actual_minutes,priority_score,is_pinned,status,source,version,evidence_attempt_id}], week_budgets, milestones, rest_windows, warnings[]}`.
- Rate `RATE_PLAN_READ`.

## POST /api/v1/plan/generate

- Auth + CSRF; `RATE_PLAN_GENERATE`; body `{horizon=month|week, from, to, base_version?}`.
- Server reads goal, curriculum, schedule, settings, mastery and plan capacity; client cannot submit priority score or user_id.
- Response `202`: `{proposal_id,status:"proposed",base_plan_version,diff,rule_results,unscheduled_tasks,warnings}`. Overcapacity is explicit in warnings/backlog; it never places work beyond capacity.
- Errors: `422 VALIDATION_ERROR`, `409 PLAN_CONSTRAINT_VIOLATION` with `rule_id`, `409 PLAN_VERSION_CONFLICT`, `429 RATE_LIMITED`, `503 PLAN_GENERATION_FAILED` when neither structured decomposition nor deterministic fallback can produce a valid candidate. LLM unavailability with valid code fallback is a warning in the response.

## Proposal

- `GET /api/v1/plan/proposals/{proposal_id}` owner read; returns proposal snapshot and ETag.
- `POST /api/v1/plan/proposals/{proposal_id}/confirm`: CSRF, `If-Match`, body `{}`; revalidates H01–H07 atomically; `200` plan/version.
- `POST /api/v1/plan/proposals/{proposal_id}/reject`: CSRF, `If-Match`; `204`.
- Errors: `404 NOT_FOUND`, `409 PLAN_VERSION_CONFLICT`, `409 PLAN_CONFIRMATION_REQUIRED`, `409 PLAN_CONSTRAINT_VIOLATION`, `429 RATE_LIMITED`.

## Tasks

- `PATCH /api/v1/plan/tasks/{task_id}`: owner/CSRF, `If-Match`; fields `starts_at?`, `ends_at?`, `is_pinned?`, `status?:skipped|moved`, `actual_minutes?`; user action only; returns updated task/ETag. `confirmed` is never client-settable. Pinned tasks cannot be moved by system/agent.
- `POST /api/v1/plan/tasks/{task_id}/complete`: owner/CSRF, `If-Match`; body `{actual_minutes?:integer}`; marks self-report `done`; for kind `study` returns `{status:"done",mini_check_required:true,check_session_id}`. Does not set `confirmed`.
- `POST /api/v1/plan/tasks/{task_id}/mini-check`: owner/CSRF; creates/reopens a 2–3 question source-grounded session with deterministic/cached question bank and no LLM call; returns `check_session_id`; answer submission uses knowledge-check API.
- `POST /api/v1/plan/tasks/{task_id}/rollback`: owner/CSRF; rollback only to an available prior agent edit; response creates a new task/plan version.
- `POST /api/v1/plan/review`: owner/CSRF, body `{week_start}`; returns diff proposal only, not applied.
- Errors: `404 NOT_FOUND`, `409 PLAN_TASK_PINNED`, `409 PLAN_MASTERY_CHECK_REQUIRED`, `409 PLAN_VERSION_CONFLICT`, `409 PLAN_CONSTRAINT_VIOLATION`, `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## Ошибки и лимиты

`NOT_FOUND(404)`, `VALIDATION_ERROR(422)`, `PLAN_CONSTRAINT_VIOLATION(409)`, `PLAN_VERSION_CONFLICT(409)`, `PLAN_CONFIRMATION_REQUIRED(409)`, `PLAN_TASK_PINNED(409)`, `PLAN_MASTERY_CHECK_REQUIRED(409)`, `PLAN_GENERATION_FAILED(503)`, `RATE_LIMITED(429)`. `PLAN_LLM_UNAVAILABLE` is a fallback warning, not an API error; `PLAN_OVER_CAPACITY` is a proposal warning with explicit backlog, not a successful over-capacity plan.

Config: `RATE_PLAN_READ`, `RATE_PLAN_GENERATE`, `RATE_PLAN_WRITE`, `PLAN_MAX_HORIZON_DAYS`, `PLAN_DAILY_MAX_MINUTES`, `PLAN_NIGHT_START/END`, `PLAN_FOCUS_BLOCK_MINUTES`, `PLAN_BREAK_MINUTES`, `PLAN_LIGHT_DAY_MAX_MINUTES`, `PLAN_SLOT_GRANULARITY_MINUTES`, `PLAN_URGENCY_HORIZON_HOURS`, `PLAN_PRIORITY_W1..W4`, `PLAN_DURATION_TOLERANCE_MINUTES`, `PLAN_ACTUAL_MINUTES_MAX`, `PLAN_TASKS_MAX`, `PLAN_LLM_MAX_TOKENS`, `PLAN_CACHE_TTL`, `PLAN_AGENT_IMMEDIATE_EDIT_LIMIT`.

## Трассировка

`work/modules/study-plan.md`, `knowledge-check.md`, `schedule.md`, `agent-tools.md`; `CRITERIA.md` MVP-02, MVP-03, MVP-05, MVP-06, MVP-11.

### Реализация BE-12-11-003

- `study_plan`, `plan_week_budget`, `plan_task`, `plan_task_version`; задачи материализуются
  при подтверждении недельного proposal.
- `GET /plan?view=month` агрегирует задачи и недельные бюджеты за диапазон.
- `PATCH /tasks/{id}`, `POST /tasks/{id}/complete`, `POST /tasks/{id}/rollback`,
  `POST /plan/review`; ETag `"<task_id>:<version>"`.
- Ручные правки проверяют H01–H04; `done` не ставит `confirmed`.
- Мини-проверка подтверждает выполненную задачу после сохранения попытки knowledge-check с проходным баллом. При отсутствии материала или достаточного числа вопросов задача остаётся выполненной. API возвращает `409 KNOWLEDGE_SOURCE_REQUIRED` или `409 KNOWLEDGE_SESSION_UNAVAILABLE`.
