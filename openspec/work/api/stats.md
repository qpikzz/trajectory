# API stats — приватная аналитика обучения

## Общие конвенции

`/api/v1`, JSON/error envelope, auth, user_id from session, RLS, no-store. Все агрегаты вычисляются на сервере; без API для чужого user_id.

## GET /api/v1/stats/summary

- Query `period=week|month|all_time`.
- Response `200`: `{period,timezone,mastery_average|null,assessed_topics,total_topics,weekly_completion,reported_rest_adherence|null,learning_streak_days}`.
- Rate `RATE_STATS_READ`.

## GET /api/v1/stats/mastery

- Query `period?`, `subject_id?`, `cursor?`, `limit` ≤ `STATS_PAGE_SIZE`.
- Response subjects/topics mastery, coverage and trend; unknown values remain null.

## GET /api/v1/stats/plan-actual

- Query `from`, `to`; range ≤ `STATS_MAX_RANGE_DAYS`.
- Response `{days:[{date,planned_minutes,reported_actual_minutes|null,completed_tasks,confirmed_tasks}]}`. Actual values only user-entered; no passive tracking.

## GET /api/v1/stats/activity

- Query `weeks` ≤ `STATS_HEATMAP_WEEKS`.
- Response `{days:[{date,count}],timezone}` from confirmed actions only; MVP default coverage 52 weeks (config placeholder).

## GET /api/v1/stats/check-trend

- Query `period=week|month|all_time`, optional `subject_id`.
- Response `{points:[{date,score,mastery,attempt_count}]}`; no raw answers.

## GET /api/v1/stats/note-graph

- Query `root_id?`, `node_limit`, `edge_limit`; bounded by `STATS_GRAPH_NODE_LIMIT`, `STATS_GRAPH_EDGE_LIMIT`, `STATS_GRAPH_DEPTH_MAX`.
- Response `{nodes:[{id,type:"note|document",label,status}],edges:[{source_id,target_id,type,status}],truncated}`; IDs are owner-scoped; no note body/document content.
- Errors `404 NOT_FOUND`, `413 STATS_GRAPH_LIMIT`.

## PUT /api/v1/stats/rest-reports/{plan_task_id}

- Auth + CSRF; body `{kept:boolean}`; self-report of own planned rest window only, `If-Match` version. Response `{plan_task_id,kept,reported_at}`.
- No XP/achievement is awarded for this report.
- Текущая реализация: rest-окна хранятся в `WeeklyPlan.confirmed.rest_windows`, поэтому `plan_task_id` — детерминированный UUID окна от `(week_start, index)`; ответ и `ETag` используют версию отчёта. Конфликт версии — `409 STATS_VERSION_CONFLICT`.

## Реализованные детали

- `mastery` и `check-trend` не хранят историю mastery: `trend` всегда `null`, `mastery` в `check-trend` — среднее текущих значений тем попытки.
- `plan-actual` возвращает `reported_actual_minutes: null`, если пользователь не вводил `actual_minutes`; чат, просмотры и `rest` в activity и plan/факт не входят.

## Ошибки и лимиты

`NOT_FOUND(404)`, `STATS_RANGE_LIMIT(422)`, `STATS_GRAPH_LIMIT(413)`, `STATS_BUDGET_EXCEEDED(503)`, `VALIDATION_ERROR(422)`, `RATE_LIMITED(429)`.

Config: `RATE_STATS_READ`, `STATS_MAX_RANGE_DAYS`, `STATS_HEATMAP_WEEKS`, `STATS_GRAPH_NODE_LIMIT`, `STATS_GRAPH_EDGE_LIMIT`, `STATS_GRAPH_DEPTH_MAX`, `STATS_RESPONSE_BUDGET_MS`, `STATS_RESPONSE_BYTES_MAX`, `STATS_CACHE_TTL`, `STATS_PAGE_SIZE`.

## Трассировка

`work/modules/progress-stats.md`, `study-plan.md`, `knowledge-check.md`, `notes.md`; `CRITERIA.md` MVP-08, MVP-10, MVP-11.
