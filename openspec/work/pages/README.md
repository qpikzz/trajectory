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
| [profile-own](./profile-own.md) | `/profile` | auth | [profile](../api/profile.md) | [profile](../modules/profile.md) |
| [profile-public](./profile-public.md) | `/p/:shareToken` | public | [profile](../api/profile.md) | [profile](../modules/profile.md) |

## Общие требования к страницам

- Mobile-first, PWA; приватные ответы не кэшируются Service Worker.
- Визуальные токены — из `specs/DESIGN.md`; локальные произвольные значения не вводятся.
- Доступность: подписи полей, клавиатура, видимый фокус, `aria-live` для ошибок и статусов, фокус-трап в диалогах.
- Ошибки сервера отображаются по единому формату и не раскрывают внутренних деталей.
