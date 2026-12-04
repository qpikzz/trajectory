# Страница plan — месячный и недельный план

## Маршрут

`/plan`; tabs `month` и `week`.

## Доступ

`auth`; текущий пользователь видит только собственный plan. Изменения агента всегда показывают attribution и rollback; pinned task не может переместить система/агент.

## Компоненты

- `PlanHorizonTabs`, `MonthBudgetTimeline`, `WeekTaskBoard`.
- `PlanTaskCard` — предмет/тема, kind, интервал, оценка минут, приоритет, pin и статус.
- `PlanDiffReview` — add/move/remove/backlog, причины и rule IDs; кнопки confirm/reject.
- `OverloadPanel` — показывает недостаточную ёмкость, незапланированные задачи и варианты сокращения.
- `MiniCheckDialog` — 2–3 вопроса после завершения `study`.
- `RestWindowIndicator`, `WeeklyReview`, `RollbackNotice`.

## Поля и валидация

- Диапазоны из `PLAN_MAX_HORIZON_DAYS`; все интервалы отображаются в timezone settings.
- `actual_minutes` optional integer `0..PLAN_ACTUAL_MINUTES_MAX`; ручной самоотчёт, без автоматического таймера.
- `is_pinned` меняется только явным пользовательским действием; plan proposals не меняют pinned tasks.
- Редактирование отправляет `If-Match`; ошибки hard validator показывают ID правила и i18n explanation.

## Состояния

- Page: `loading`, `empty`, `success`, `error`, `limit`.
- Generation: `generating`, `ready`, `over_capacity`, `constraint_error`, `llm_fallback`.
- Diff: `review`, `confirmed`, `rejected`, `stale`.
- Task: `todo`, `done`, `confirmed`, `skipped`, `moved`; completion `study` вызывает mini-check.
- `rate_limited`, `pinned_conflict`, `version_conflict`.

## Вызываемые эндпоинты

1. `GET /api/v1/plan?view=month|week&from=&to=`
2. `POST /api/v1/plan/generate` — период и `If-Match`
3. `GET /api/v1/plan/proposals/{proposal_id}`
4. `POST /api/v1/plan/proposals/{proposal_id}/confirm`
5. `POST /api/v1/plan/proposals/{proposal_id}/reject`
6. `PATCH /api/v1/plan/tasks/{task_id}` — ручные правки/pin, ETag
7. `POST /api/v1/plan/tasks/{task_id}/complete`
8. `POST /api/v1/plan/tasks/{task_id}/mini-check`
9. `POST /api/v1/plan/tasks/{task_id}/rollback` — только для доступного agent edit
10. `POST /api/v1/plan/review` — недельный обзор и diff proposal

## Адаптивность

Mobile-first, PWA; неделя переключается на вертикальный список, месяц — на компактные weekly budgets. Offline view явно устаревший не показывается как актуальный; private responses не кэшируются.

## Доступность

Все calendar/grid функции имеют list/table alternate view, focus order и клавиатурные controls. Статусы и diff объявляются `aria-live`; drag-and-drop не является единственным способом перемещения.

## Визуал

Только токены `specs/DESIGN.md`; он пуст, новые визуальные значения не задаются.
