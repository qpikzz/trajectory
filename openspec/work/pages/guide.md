# Страница guide — первый запуск и обучающий тур

## Маршрут

`/guide`; оверлей автоматически показывается после онбординга; повторный запуск доступен из settings.

## Доступ

Authenticated user. При активном deletion request только просмотр статуса/отмена доступна.

## Состав компонентов

- `GuideWelcome` — приветствие после онбординга и кнопки «Начать», «Пропустить».
- `GuideProgress` — progress из серверного состояния.
- `GuideTourOverlay` — последовательность шагов «С чего начать»; на мобильном превращается в inline coach card.
- `StepSpotlight` — подсвечивает фактический target UI; при скрытом target показывает `target_unavailable`.
- `GuideStepCard` — подсказка и действие шага по `guide`/`guide.tour` i18n key; для обзора SideBar перечисляет разделы «Учёба», «Материалы», «Прогресс», «Аккаунт» и их назначение.
- `ChatStartStep` — кнопка «Открыть чат» и подсказка первого сообщения наставнику; не отправляет сообщение за пользователя.
- `GuideControls` — перейти дальше, назад, пропустить, закрыть; навигация не подтверждает действие.
- `GuideCompletionState` — показывает подтверждённые server events и реально записанные награды.

## Поля и валидация

Тур после онбординга: приветствие → открыть чат/создать mentor chat → отправить первое сообщение → обзор групп SideBar и разделов «План», «Расписание», «Хранилище», «Заметки», «Прогресс», «Настройки» → завершение. Шаги действий: создать заметку; создать дополнительный чат/появление mentor chat; открыть профиль; открыть настройки; совершить покупку кастомизации. Guide не принимает от клиента `completed`, `evidence_id` или размер reward.

## Состояния

- `loading`, `in_progress`, `step_pending`, `step_confirmed`, `skipped`, `completed`, `target_unavailable`, `offline`, `server_error`.
- Тур: `welcome`, `tour_in_progress`, `tour_skipped`, `tour_completed`; переход по «далее» не подтверждает шаг без реального события.
- Если чат ещё не создан, «Открыть чат» вызывает `ensure_mentor_chat`; первое сообщение отправляет только пользователь.
- Rewards показываются только после ответа wallet с transaction ID. В MVP перечисленные non-study actions и шаги тура не дают coins.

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
