# Модуль guide — первый запуск и подтверждение действий

## Назначение

Проводит пользователя через основные реальные действия приложения и отображает серверно подтверждённый прогресс. Переход по подсказке или клик «далее» сам по себе не создаёт подтверждение и не начисляет монеты.

## Границы

Не входит: базовые onboarding-вопросы (`goals-onboarding`); правила монет и магазин (`coins-wallet`); обучение или планирование; изменение содержимого заметок/профиля без действия пользователя.

## Роли и доступ

- `user`: собственный guide state; пользовательский идентификатор берётся из сессии.
- `admin`: не может завершать guide за другого пользователя.
- Owner-scoping и RLS обязательны; чужой guide ID отвечает 404.

## Сценарии

1. Шаги: создать заметку; создать чат, при котором появляется обязательный mentor chat; открыть профиль; открыть настройки; совершить покупку кастомизации в магазине.
2. Действие считается только после события из доменного сервиса: note persisted, mentor-chat provisioned, profile/settings route opened with authenticated server event, wallet purchase committed.
3. Кнопка «далее» только перемещает подсветку; она не отмечает шаг completed и не выпускает reward.
4. Guide можно пропустить. Если пропущен до создания mentor chat, сервер автоматически создаёт обязательный mentor chat; остальные шаги не симулируются.
5. Повторный запуск из settings показывает уже подтверждённые события без повторной награды.
6. Reward может быть выдан только если step привязан к confirmed learning evidence из плановой мини-проверки/knowledge check. Действия перечисленных guide steps не являются учебными evidence и не дают coins в MVP. Коэффициенты `GUIDE_STEP_REWARD_*` — заглушки, отключены для этих шагов до утверждения учебного события; никакая UI-награда не создаётся.

## Правила и валидация

- `guide_version` зафиксирован в записи прохождения; изменение набора шагов создаёт новую версию без повторного начисления за прежние события.
- Domain event имеет уникальный `event_id`, владельца из серверного контекста и стабильный `step_id`; дедупликация по `(user_id, guide_version, step_id, source_event_id)`.
- Просмотр профиля/settings фиксируется серверным событием маршрута; клиент не может отправить `step_completed=true`.
- Покупка считается реальной только после успешной транзакции `wallet`; отказ по балансу/тарифу не завершает шаг.
- Создание mentor chat идемпотентно; пропуск гайда вызывает тот же ensure operation.
- Rewards только через `coins-wallet`, source type `guide_step`, уникальность wallet ledger сохраняется. В MVP UI guide step events не имеют confirmed educational evidence и вознаграждение выключено.
- Все тексты подсказок, шагов, состояний и наград — i18n keys.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `guide_progress` | `user_id`, `guide_version`, `started_at`, `skipped_at`, `completed_at`, `last_step_id` | один активный progress на версию |
| `guide_step_event` | `user_id`, `guide_version`, `step_id`, `source_event_id`, `evidence_type`, `evidence_id`, `created_at` | уникальная пара события; `evidence_id` только из источника |
| `guide_reward_state` | `user_id`, `guide_version`, `step_id`, `reward_status`, `wallet_transaction_id` | уникально; wallet owns actual coin transaction |

## Состояния и переходы

- `not_started` → `in_progress` → `completed|skipped`.
- Каждый шаг `pending` → `confirmed` только по серверному source event.
- Награда: `not_eligible` → `eligible` → `credited`; eligibility требует confirmed learning evidence; retry idempotent.
- `completed`/`skipped` не очищаются повторным запуском; повтор — отдельное presentation session.

## Безопасность и доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Награда за клиентский клик | только подписанные/транзакционные domain events | POST fake-complete не меняет progress/ledger | `guide-security` |
| Двойная награда при повторе | уникальный evidence/source key и wallet idempotency | replay одного события параллельно | `wallet-tests` |
| Пропуск без mentor chat | `ensure_mentor_chat` вызывается на сервере | skip flow проверяет ровно один mentor chat | `guide-tests` |
| Подмена чужого шага/evidence | owner из сессии и scope source event | чужой event ID отвечает 404 | `guide-security` |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `GUIDE_EVENT_INVALID` | событие не соответствует реальному domain action | `guide.event.invalid` |
| `GUIDE_STEP_NOT_FOUND` | неизвестный шаг текущей версии | `guide.step.not_found` |
| `GUIDE_REWARD_NOT_ELIGIBLE` | нет confirmed учебного evidence | `guide.reward.not_eligible` |
| `NOT_FOUND` | чужой ресурс | `common.error.not_found` |

## Нефункциональные требования

- Domain event handling не вызывает LLM.
- Event delivery допускает at-least-once; обработчик идемпотентен.
- Reward amounts и шаговые параметры — конфигурация; не отображать сумму, пока она не начислена реальным wallet transaction.
- Логи содержат event ID/step ID, не содержимое заметки или чата.

## Зависимости

- `notes`: `note_created` event.
- `mentor-chat`: `ensure_mentor_chat(user_id)` и creation event.
- `profile`, `settings`: route-open events без содержимого.
- `coins-wallet`: `credit_once(user_id, source_type, source_id, amount)` после подтверждённого учебного evidence.
- `app-shell`: подсветка элементов и навигация.

## Критерии приёмки

- Дано пользователь нажал «далее» без действия, Когда guide progress читается, Тогда шаг остаётся pending и coins balance не меняется.
- Дано пользователь пропустил guide, Когда завершён skip request, Тогда существует ровно один mentor chat.
- Дано пользователь повторно запускает guide, Когда приходит старое domain event, Тогда оно не создаёт вторую награду.
- Дано шаг не имеет confirmed study evidence, Когда приходит настоящее действие note/profile/shop, Тогда шаг может быть отмечен, но reward ledger не получает coins.

## Трассировка

- `CRITERIA.md`: MVP-01, MVP-05, MVP-08, MVP-10.
- `LEGAL.md`: минимизация и прозрачность обработки прогресса.
- Связанные документы: `coins-wallet`, `mentor-chat`, `notes`, `profile`, `settings`, `app-shell`.
