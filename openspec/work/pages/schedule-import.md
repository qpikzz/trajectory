# Страница schedule-import — импорт расписания

## Маршрут

`/schedule/import`.

## Доступ

`auth`. Загруженный image сначала проходит study-base scanning; импорт результата не создаёт расписание без подтверждения.

## Компоненты

- `ImportSourcePicker` — вставка текста или выбор изображения.
- `ScheduleImageUpload` — принятые форматы/лимит из storage config.
- `ParsingProgress` — статусы документа.
- `ProposedScheduleTable` — дата/день, начало, конец, предмет, место, предполагаемая чётность.
- `SemesterSetup` — дата семестра и чётность первой недели.
- `ImportEditForm` — правка, удаление и типизации события пользователем.
- `ConfirmImportDialog`.

## Поля и валидация

Время `HH:mm`, weekday 1–7, interval start<end, subject принадлежит пользователю. Чётность недели и разовые события не доверяются OCR: пользователь задаёт/подтверждает. UI использует `schedule.import.*`, `common.*` i18n keys.

## Состояния

- `loading`, `empty`, `parsing`, `review`, `success`, `error`.
- `parser_unavailable`: оставить изображение в storage, предложить ручной ввод.
- `quarantined`, `invalid_proposal`, `confirmation_required`, `rate_limited`.

## Вызываемые эндпоинты

1. `POST /api/v1/schedule/imports` (text или document_id)
2. `POST /api/v1/storage/documents` (если сначала загружается изображение)
3. `GET /api/v1/schedule/imports/{importId}`
4. `PATCH /api/v1/schedule/imports/{importId}/proposal`
5. `POST /api/v1/schedule/imports/{importId}/confirm`
6. `DELETE /api/v1/schedule/imports/{importId}`
7. `GET /api/v1/storage/quota`

## Адаптивность

Mobile-first; proposals представлены карточками для каждой пары; подтверждение закреплено снизу без перекрытия списка.

## Доступность

Таблица имеет caption и header; карточный layout сохраняет labels; прогресс/status aria-live; confirm dialog управляет фокусом.

## Визуал

Строго из `specs/DESIGN.md`; не задавать визуальные токены до заполнения документа.
