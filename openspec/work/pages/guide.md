# Страница guide — первый запуск

## Маршрут

`/guide`; повторный запуск доступен из settings.

## Доступ

Authenticated user. При активном deletion request только просмотр статуса/отмена доступна.

## Состав компонентов

- `GuideProgress` — progress из серверного состояния.
- `StepSpotlight` — подсвечивает фактический target UI.
- `GuideStepCard` — подсказка и действие шага по `guide` i18n key.
- `GuideControls` — перейти дальше, назад, пропустить, закрыть; навигация не подтверждает действие.
- `GuideCompletionState` — показывает подтверждённые server events и реально записанные награды.

## Поля и валидация

Последовательность: создать заметку; создать чат/появление mentor chat; открыть профиль; открыть настройки; совершить покупку кастомизации. Guide не принимает от клиента `completed`, `evidence_id` или размер reward.

## Состояния

- `loading`, `in_progress`, `step_pending`, `step_confirmed`, `skipped`, `completed`, `target_unavailable`, `offline`, `server_error`.
- Rewards показываются только после ответа wallet с transaction ID. В MVP перечисленные non-study actions не дают coins.

## Вызываемые эндпоинты

1. `GET /api/v1/guide/me`.
2. `POST /api/v1/guide/skip`.
3. `POST /api/v1/guide/restart`.
4. Реальные действия вызывают `notes`, `chats`, `profile`, `settings`, `wallet`; отдельной client endpoint для подтверждения шага нет.

## Адаптивность (mobile-first, PWA)

- Spotlight становится inline coach card, если sidebar/target скрыт.
- Skip/restart требуют сети; offline-экраны не отмечают шаги выполненными.

## Доступность

- Подсветка не полагается только на цвет; screen reader получает step title/description keys.
- Пользователь может пропустить или закрыть guide; modal navigation имеет focus trap, Escape и восстановление фокуса.
- Любая guided action доступна без pointing device.

## Визуал

Только токены из `specs/DESIGN.md`.
