# API-контракты trajectory

Общий источник для frontend и backend. Контракт меняется только вместе с модулем и страницей, которые его используют.

## Конвенции

- Префикс `/api/v1`; JSON; формат ошибки `{"error": {"code", "message", "fields"}}`.
- Изменяющие методы требуют `X-CSRF-Token` и проверку Origin/Referer.
- `user_id` — только из серверной сессии.
- Схемы `extra=forbid`; enum вместо свободных строк; максимальные длины.
- Лимиты и заголовки безопасности — по `work/modules/security-baseline.md`.

## Документы

| Файл | Область | Модуль | Страницы |
|---|---|---|---|
| [auth.md](./auth.md) | регистрация, подтверждение почты, 2FA, сессии, восстановление, RBAC | [auth](../modules/auth.md) | register, verify-email, login, two-factor, password-recovery |
| [profile.md](./profile.md) | собственный и публичный профиль, темы, витрина, приватность | [profile](../modules/profile.md) | profile-own, profile-public |
| [onboarding.md](./onboarding.md) | справочники, анкета, цели, уточнения, классификация | [goals-onboarding](../modules/goals-onboarding.md) | onboarding |

## Обязательные сверки

- Поля и лимиты совпадают с модулем и страницей.
- Тип студента отсутствует в клиентских и публичных схемах.
- Все числа лимитов перечислены в `security-baseline.md`.
