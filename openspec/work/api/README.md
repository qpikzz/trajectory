# API-контракты trajectory

Общий источник для frontend и backend. Контракт меняется только вместе с модулем и страницей, которые его используют.

## Конвенции

- Префикс `/api/v1`; JSON; формат ошибки `{"error": {"code", "message", "fields"}}`; `message` содержит i18n key, а не локализованный literal.
- Изменяющие методы требуют `X-CSRF-Token` и проверку Origin/Referer.
- `user_id` — только из серверной сессии.
- Схемы `extra=forbid`; enum вместо свободных строк; максимальные длины.
- Лимиты и заголовки безопасности — по `work/modules/security-baseline.md`.
- Все названия, статусы, справочники и errors возвращаются как stable IDs/i18n keys либо форматируются клиентом из catalog; см. `work/modules/i18n.md`.

## Документы

| Файл | Область | Модуль | Страницы |
|---|---|---|---|
| [auth.md](./auth.md) | регистрация, подтверждение почты, 2FA, сессии, восстановление, RBAC | [auth](../modules/auth.md) | register, verify-email, login, two-factor, password-recovery |
| [profile.md](./profile.md) | собственный и публичный профиль, темы, витрина, приватность | [profile](../modules/profile.md) | profile-own, profile-public |
| [onboarding.md](./onboarding.md) | справочники, анкета, цели, уточнения, классификация | [goals-onboarding](../modules/goals-onboarding.md) | onboarding |
| [llm.md](./llm.md) | ключи провайдеров, usage, лимиты и штрафы | [llm-gateway](../modules/llm-gateway.md) | settings, chat |
| [chats.md](./chats.md) | mentor и дополнительные чаты, потоковые сообщения, подтверждения tools | [mentor-chat](../modules/mentor-chat.md), [ai-chat](../modules/ai-chat.md), [agent-tools](../modules/agent-tools.md) | chat |
| [storage.md](./storage.md) | узлы виртуального диска, документы, квоты, экспорт | [study-base](../modules/study-base.md) | storage |
| [notes.md](./notes.md) | заметки, версии, ссылки, поиск | [notes](../modules/notes.md) | notes |
| [curriculum.md](./curriculum.md) | импорт учебных материалов, предметы и темы | [curriculum-upload](../modules/curriculum-upload.md) | curriculum-import |
| [schedule.md](./schedule.md) | расписание, события, дедлайны и импорт | [schedule](../modules/schedule.md) | schedule, schedule-import |
| [motivation.md](./motivation.md) | мотивационные карточки предметов | [subject-motivation](../modules/subject-motivation.md) | subjects |
| [plan.md](./plan.md) | месячные/недельные планы, задачи и diff | [study-plan](../modules/study-plan.md) | plan |
| [knowledge-check.md](./knowledge-check.md) | вопросы, попытки и mastery | [knowledge-check](../modules/knowledge-check.md) | knowledge-check, plan |
| [achievements.md](./achievements.md) | каталог, полученные награды и уровни | [achievements](../modules/achievements.md) | achievements, profile-own |
| [wallet.md](./wallet.md) | coins, транзакции и покупки магазина | [coins-wallet](../modules/coins-wallet.md) | achievements, shop |
| [stats.md](./stats.md) | приватная статистика и note graph | [progress-stats](../modules/progress-stats.md) | progress |
| [settings.md](./settings.md) | настройки приложения, смена email и session/settings composition | [settings](../modules/settings.md) | settings |
| [privacy.md](./privacy.md) | версионированные документы/согласия и удаление аккаунта | [privacy-consent](../modules/privacy-consent.md) | privacy, settings |
| [billing.md](./billing.md) | план, лимиты и usage summary; без оплаты | [billing](../modules/billing.md) | plans, settings |
| [guide.md](./guide.md) | серверные события вводного гайда | [guide](../modules/guide.md) | guide |
| [admin.md](./admin.md) | административные метаданные, модерация, аудит | [admin](../modules/admin.md) | admin-dashboard, admin-users, admin-moderation, admin-audit |

## Обязательные сверки

- Поля и лимиты совпадают с модулем и страницей.
- Тип студента отсутствует в клиентских и публичных схемах.
- Все числа лимитов перечислены в `security-baseline.md`.
