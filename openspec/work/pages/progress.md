# Страница progress — статистика обучения

## Маршрут

`/progress`; heatmap only on this private page, not profile.

## Доступ

`auth`; агрегаты и note graph только владельцу. Не является публичным профилем.

## Компоненты

- `ProgressPeriodPicker` — week/month/all time.
- `ProgressKpiCards` — mastery + coverage, weekly completion, reported rest adherence, learning streak.
- `SubjectMasteryTable`, `TopicMasteryTable`, `CheckTrendChart`.
- `PlanActualByDay` — planned vs user-reported minutes.
- `ActivityHeatmap` — 52 weeks daily confirmed actions.
- `NoteGraph` — note/document nodes, backlinks, filters, bounded traversal.
- `AccessibleDataTables`, `EmptyProgressState`.

## Поля и валидация

- Period and filters validated by `STATS_MAX_RANGE_DAYS`, graph requests by node/edge/depth limits.
- Missing actual minutes shown as unknown/null, not zero. Rest adherence explicitly labels self-report.
- Clicked graph nodes are opened only via owner-authorized note/storage API.

## Состояния

- Page: `loading`, `empty`, `success`, `error`, `limit`.
- Charts: `not_assessed`, `no_activity`, `graph_empty`, `partial_coverage`.
- `range_limit`, `graph_limit`, `budget_exceeded`, `rate_limited`.

## Вызываемые эндпоинты

1. `GET /api/v1/stats/summary?period=week|month|all_time`
2. `GET /api/v1/stats/mastery?period=&subject_id=`
3. `GET /api/v1/stats/plan-actual?from=&to=`
4. `GET /api/v1/stats/activity?weeks=`
5. `GET /api/v1/stats/check-trend?period=`
6. `GET /api/v1/stats/note-graph?root_id=&node_limit=&edge_limit=`
7. `PUT /api/v1/stats/rest-reports/{plan_task_id}` — user self-report

## Адаптивность

Mobile-first; charts become horizontally scrollable with an equivalent data table. PWA does not persist private stats or graph offline.

## Доступность

Each chart has title, textual summary and equivalent table. Heatmap includes date/count table; keyboard navigation and non-color encodings required.

## Визуал

Use only `specs/DESIGN.md` tokens; the stable design file is empty.
