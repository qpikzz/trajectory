# Страницы trajectory

Индекс экранов первого батча: маршрут, доступ, вызываемые контракты и модуль.

| Страница | Маршрут | Доступ | API | Модуль |
|---|---|---|---|---|
| [register](./register.md) | `/register` | public | [auth](../api/auth.md) | [auth](../modules/auth.md), [goals-onboarding](../modules/goals-onboarding.md) |
| [verify-email](./verify-email.md) | `/register/verify` | public | [auth](../api/auth.md) | [auth](../modules/auth.md) |
| [login](./login.md) | `/login` | public | [auth](../api/auth.md) | [auth](../modules/auth.md) |
| [two-factor](./two-factor.md) | `/login/2fa` | public (challenge) | [auth](../api/auth.md) | [auth](../modules/auth.md) |
| [password-recovery](./password-recovery.md) | `/password-recovery` | public | [auth](../api/auth.md) | [auth](../modules/auth.md) |
| [onboarding](./onboarding.md) | `/onboarding` | auth | [onboarding](../api/onboarding.md) | [goals-onboarding](../modules/goals-onboarding.md) |
| [home](./home.md) | `/` | auth | [profile](../api/profile.md), [onboarding](../api/onboarding.md), [curriculum](../api/curriculum.md), [schedule](../api/schedule.md), [plan](../api/plan.md), [stats](../api/stats.md), [notes](../api/notes.md), [chats](../api/chats.md), [llm](../api/llm.md) | [app-shell](../modules/app-shell.md), [progress-stats](../modules/progress-stats.md) |
| [profile-own](./profile-own.md) | `/profile` | auth | [profile](../api/profile.md) | [profile](../modules/profile.md) |
| [profile-public](./profile-public.md) | `/p/:shareToken` | public | [profile](../api/profile.md) | [profile](../modules/profile.md) |
| [chat](./chat.md) | `/chat`, `/chat/:chatId` | auth | [chats](../api/chats.md), [llm](../api/llm.md) | [mentor-chat](../modules/mentor-chat.md), [ai-chat](../modules/ai-chat.md), [agent-tools](../modules/agent-tools.md) |
| [storage](./storage.md) | `/storage` | auth | [storage](../api/storage.md) | [study-base](../modules/study-base.md) |
| [notes](./notes.md) | `/notes`, `/notes/:noteId` | auth | [notes](../api/notes.md) | [notes](../modules/notes.md) |
| [schedule](./schedule.md) | `/schedule` | auth | [schedule](../api/schedule.md) | [schedule](../modules/schedule.md) |
| [schedule-import](./schedule-import.md) | `/schedule/import` | auth | [schedule](../api/schedule.md) | [schedule](../modules/schedule.md), [study-base](../modules/study-base.md) |
| [curriculum-import](./curriculum-import.md) | `/curriculum/import` | auth | [curriculum](../api/curriculum.md) | [curriculum-upload](../modules/curriculum-upload.md) |
| [subjects](./subjects.md) | `/subjects`, `/subjects/:subjectId` | auth | [motivation](../api/motivation.md), [curriculum](../api/curriculum.md), [knowledge-check](../api/knowledge-check.md) | [subject-motivation](../modules/subject-motivation.md), [curriculum-upload](../modules/curriculum-upload.md) |
| [plan](./plan.md) | `/plan` | auth | [plan](../api/plan.md), [knowledge-check](../api/knowledge-check.md) | [study-plan](../modules/study-plan.md) |
| [knowledge-check](./knowledge-check.md) | `/knowledge-check`, `/knowledge-check/:sessionId` | auth | [knowledge-check](../api/knowledge-check.md) | [knowledge-check](../modules/knowledge-check.md) |
| [progress](./progress.md) | `/progress` | auth | [stats](../api/stats.md) | [progress-stats](../modules/progress-stats.md) |
| [achievements](./achievements.md) | `/achievements` | auth | [achievements](../api/achievements.md), [wallet](../api/wallet.md) | [achievements](../modules/achievements.md), [coins-wallet](../modules/coins-wallet.md) |
| [shop](./shop.md) | `/shop` | auth | [wallet](../api/wallet.md) | [coins-wallet](../modules/coins-wallet.md) |
| [settings](./settings.md) | `/settings` | auth | [settings](../api/settings.md), [privacy](../api/privacy.md), [billing](../api/billing.md), [storage](../api/storage.md), [llm](../api/llm.md) | [settings](../modules/settings.md), [privacy-consent](../modules/privacy-consent.md), [billing](../modules/billing.md) |
| [plans](./plans.md) | `/plans` | public; personal usage auth | [billing](../api/billing.md) | [billing](../modules/billing.md) |
| [privacy](./privacy.md) | `/privacy`, `/settings#privacy` | public document; consent center auth | [privacy](../api/privacy.md) | [privacy-consent](../modules/privacy-consent.md) |
| [terms](./terms.md) | `/terms` | public | [privacy](../api/privacy.md) | [privacy-consent](../modules/privacy-consent.md) |
| [guide](./guide.md) | `/guide` | auth | [guide](../api/guide.md) | [guide](../modules/guide.md) |
| [admin-dashboard](./admin-dashboard.md) | `/admin` | admin | [admin](../api/admin.md) | [admin](../modules/admin.md) |
| [admin-users](./admin-users.md) | `/admin/users` | admin | [admin](../api/admin.md), [llm](../api/llm.md) | [admin](../modules/admin.md) |
| [admin-moderation](./admin-moderation.md) | `/admin/moderation` | admin | [admin](../api/admin.md) | [admin](../modules/admin.md), [ai-safety](../modules/ai-safety.md) |
| [admin-audit](./admin-audit.md) | `/admin/audit` | admin | [admin](../api/admin.md) | [admin](../modules/admin.md) |

## Общие требования к страницам

- Mobile-first, PWA; приватные ответы не кэшируются Service Worker.
- Визуальные токены — из `specs/DESIGN.md`; локальные произвольные значения не вводятся.
- Доступность: подписи полей, клавиатура, видимый фокус, `aria-live` для ошибок и статусов, фокус-трап в диалогах.
- Ошибки сервера отображаются по единому формату и не раскрывают внутренних деталей.
- Все интерфейсные строки, aria labels и messages берутся по i18n keys из `ru`, `en`, `zh`; literals в UI запрещены.
