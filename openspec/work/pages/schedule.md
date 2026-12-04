# Страница schedule — календарь обучения

## Маршрут

`/schedule`.

## Доступ

`auth`; события и предметы владельца.

## Компоненты

- `ScheduleToolbar` — неделя/месяц, даты, timezone.
- `WeekCalendar` и `MonthCalendar`.
- `SchedulePatternEditor` — повторение, чётность семестра.
- `ScheduleEventEditor` — разовое событие.
- `DeadlineList` — дедлайны с предметами и весом.
- `ConflictBanner` — пересечения, без автопереноса.
- `ImportScheduleAction` — открыть `/schedule/import`.

## Поля и валидация

Pattern: weekday 1–7, `HH:mm`, start<end, parity `every|even|odd`, subject_id, place, semester_id. Event: starts/ends с timezone. Deadline: due_at, subject_id, title, weight. Конфигурационные пределы `SCHEDULE_*`; ошибки отображаются по i18n `schedule.*`.

## Состояния

- `loading`, `empty`, `success`, `error`.
- `conflict`: показать все пересекающиеся записи, не менять их автоматически.
- `invalid_timezone`, `time_ambiguous`, `range_limit`, `rate_limited`.
- `saving` с inline field errors.

## Вызываемые эндпоинты

1. `GET /api/v1/schedule?from=...&to=...&view=week|month`
2. `POST /api/v1/schedule/semesters`
3. `PUT /api/v1/schedule/semesters/{semesterId}`
4. `POST /api/v1/schedule/patterns`; `PATCH`/`DELETE /patterns/{patternId}`
5. `POST /api/v1/schedule/events`; `PATCH`/`DELETE /events/{eventId}`
6. `POST /api/v1/schedule/deadlines`; `PATCH`/`DELETE /deadlines/{deadlineId}`
7. `GET /api/v1/schedule/busy-intervals?from=...&to=...` (internal read-only, не UI)

## Адаптивность

Mobile-first; week view становится agenda list; month view не перегружает узкую сетку. Private response не кэшируется в PWA.

## Доступность

Клавиатурный выбор дат, semantic buttons, события имеют текстовые labels, конфликт не определяется только цветом, timezone и parity читаются screen reader.

## Визуал

Только токены `specs/DESIGN.md`; не вводить собственные цвета календаря.
