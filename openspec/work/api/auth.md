# API auth — контракты

## Общие конвенции

- Префикс: `/api/v1`. Формат: JSON, `Content-Type: application/json; charset=utf-8`.
- Формат ошибки: `{"error": {"code": "CODE", "message": "auth.error.key", "fields": null}}`. `fields` заполняется только при `422`; перевод берётся из locale catalog.
- Все `POST`, `PUT`, `PATCH`, `DELETE` требуют заголовок `X-CSRF-Token` и проходят проверку `Origin`/`Referer`. Токен выдаёт `GET /api/v1/auth/csrf`.
- Cookie сессии: `__Host-sid` (в dev — `sid`); cookie CSRF: `__Host-csrf` (в dev — `csrf`); cookie доверенного устройства: `__Host-td` (в dev — `td`).
- `user_id` не передаётся клиентом ни в одном запросе; источник — сессия.
- Схемы запросов: `extra=forbid`; поля `role`, `plan`, `user_id`, `type_id` запрещены.
- Лимиты — из `security-baseline.md` (ключи `RATE_*`). Превышение — `429 RATE_LIMITED` с `Retry-After`.
- Все ответы с персональными данными — `Cache-Control: no-store`.
- Аккаунты и серверные сессии сохраняются в БД и переживают перезапуск backend. В dev Compose это SQLite-файл `backend/data/trajectory.db`; пароли хранятся только как Argon2id-хеши. Production использует PostgreSQL через `DATABASE_URL`.

## POST /api/v1/auth/age-check

- Доступ: anonymous.
- Лимит: `RATE_AGE_CHECK` (10/час на IP).
- Назначение: возрастной барьер до создания аккаунта; логика — `goals-onboarding.AgePolicy`, допустимый возраст 14–100 лет.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `birth_date` | string | `YYYY-MM-DD`, не в будущем; возраст 14–100 лет; расчёт в `Europe/Moscow` |

- Ответ `200`:

| Поле | Тип | Описание |
|---|---|---|
| `eligible` | boolean | `true` |
| `age_token` | string | одноразовый токен, TTL 15 мин |
| `expires_in` | integer | 900 |

- Ошибки: `422 INVALID_DATE`, `422 VALIDATION_ERROR`, `403 AGE_RESTRICTED` (возраст < 14 или > 100), `429 AGE_ATTEMPTS_BLOCKED`, `429 RATE_LIMITED`.
- Пример: `{"eligible": true, "age_token": "eyJ...", "expires_in": 900}`.

## POST /api/v1/auth/register

- Доступ: anonymous.
- Лимиты: 5/час и 20/сутки на IP, 8/час на нормализованный email
  (`RATE_REGISTER_ACCOUNT_HOUR`).
- Назначение: создание `pending`-аккаунта и отправка кода на email. Ответ не раскрывает занятость email.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `age_token` | string | обязателен, одноразовый |
| `email` | string | 3–254; зоны `.ru`, `.рф` (`xn--p1ai`), `.su`; нормализация |
| `username` | string | `^[a-z][a-z0-9_]{2,19}$` |
| `display_name` | string | 1–40; допустимые символы |
| `password` | string | 10–128; минимум 1 цифра, 1 заглавная, 1 строчная, 1 спецсимвол; не топ-10000; не равен username/части email |
| `password_confirm` | string | совпадает с `password` |
| `pd_consent` | boolean | `true` |
| `terms_accepted` | boolean | `true` |
| `pd_document_version` | string | актуальная версия из `privacy-consent` |
| `terms_document_version` | string | актуальная версия |
| `ai_provider_consent` | boolean | необязателен, по умолчанию `false`; отдельный checkbox |
| `ai_provider_document_version` | string/null | обязателен только при `ai_provider_consent=true`; актуальная версия |
| `honeypot` | string | должно быть пустым; заполненное значение трактуется как бот |

- Ответ `202`:

```json
{"status": "pending_verification", "challenge_id": "opaque-token", "expires_in": 600}
```

- Локальный тестовый режим. При `APP_ENV=dev` и `AUTH_ENABLE_TEST_REGISTRATION=true` запрос с loopback может передать `test_registration: true` и опустить поля согласий. Возрастной допуск, CSRF, валидация и лимиты действуют. Ответ `202 {"status":"registered","user":{...}}` дополнительно создаёт сессию (`Set-Cookie`) и возвращает публичный профиль пользователя, чтобы клиент сразу открыл `/` или `/onboarding`. У аккаунта отсутствуют записи согласий и подтверждение почты, доступ зависит от того же локального режима.

- Одинаковый ответ для нового email, занятого email и pending email.
- Если `ai_provider_consent=false`, аккаунт создаётся без AI-consent записи, и LLM-функции остаются заблокированы до отдельного согласия в `privacy-consent`.
- Ошибки: `422 VALIDATION_ERROR`, `403 AGE_RESTRICTED` (нет/истёк/использован `age_token`), `422 EMAIL_INVALID`, `422 EMAIL_DOMAIN_NOT_ALLOWED`, `422 USERNAME_INVALID`, `409 USERNAME_UNAVAILABLE`, `409 USERNAME_RESERVED`, `422 DISPLAY_NAME_INVALID`, `422 PASSWORD_WEAK`, `422 PASSWORD_MISMATCH`, `422 CONSENT_REQUIRED`, `422 TERMS_REQUIRED`, `409 CONSENT_VERSION_OUTDATED`, `429 RATE_LIMITED`.

## POST /api/v1/auth/register/verify-email

- Доступ: anonymous. CSRF: обязателен.
- Лимит: `RATE_CODE_VERIFY` (20/час на IP); попытки кода ≤5 на выданный код.
- Запрос: `challenge_id` string; `code` string, ровно 6 ASCII-цифр (`[0-9]{6}`).
- Ответ `200`: `{"status": "verified"}`.
- Сессия не создаётся; клиент переходит на вход.
- Код одноразовый. Неверный, истёкший, уже использованный код и неизвестный `challenge_id` дают один и тот же `400 CODE_INVALID`. `CHALLENGE_INVALID` этим эндпоинтом не возвращается. Для адреса, который уже занят, `register` тоже выдаёт `challenge_id`, и за ним стоит запись-пустышка с кодом, который никому не отправляется. Поэтому повтор, лимит попыток и интервал повторной отправки ведут себя так же, как у настоящего challenge, и по ответам нельзя понять, есть ли аккаунт.
- Ошибки: `400 CODE_INVALID`, `429 CODE_ATTEMPTS_EXCEEDED` (после 5 неверных попыток код недействителен до повторной отправки), `429 RATE_LIMITED`, `403 CSRF_INVALID`, `422 VALIDATION_ERROR`.

## POST /api/v1/auth/register/resend-code

- Доступ: anonymous. CSRF: обязателен.
- Лимиты: `RATE_CODE_SEND` (5 писем в час на аккаунт с учётом первого письма регистрации; повтор не чаще 60 с) и не более `RATE_CODE_VERIFY` запросов в час на IP.
- Запрос: `challenge_id` string.
- Действие: выдаёт новый код (прежний перестаёт действовать), сбрасывает счётчик попыток и продлевает срок на 10 минут. Если за `challenge_id` стоит запись-пустышка, аккаунт уже активен или `challenge_id` неизвестен, письмо не отправляется, ответ `202` тот же.
- Ответ `202`: `{"status": "accepted"}`.
- Ошибки: `429 RESEND_TOO_SOON` (с `Retry-After`), `429 RATE_LIMITED`, `403 CSRF_INVALID`, `422 VALIDATION_ERROR`.

## GET /api/v1/auth/username-availability

- Доступ: anonymous.
- Лимиты: `RATE_USERNAME_CHECK` (20/мин на IP) и
  `RATE_USERNAME_ACCOUNT_MINUTE` (60/мин на запрашиваемый username).
- Query: `username` string, `^[a-z][a-z0-9_]{2,19}$` (нижний регистр; сервер нормализует).
- Ответ `200`: `{"available": true}`.
- Ошибки: `422 USERNAME_INVALID`, `429 RATE_LIMITED`.

## GET /api/v1/auth/csrf

- Доступ: anonymous.
- Назначение: выдать CSRF-токен и cookie `__Host-csrf`.
- Ответ `200`: `{"csrf_token": "..."}`; `Set-Cookie: __Host-csrf=...; Secure; SameSite=Lax; Path=/`.
- Ошибки: `429 RATE_LIMITED`.

## POST /api/v1/auth/login

- Доступ: anonymous.
- Лимит: `RATE_LOGIN_ATTEMPT` (10/15 мин на IP). Пять неудач за 15 минут
  по IP или аккаунту блокируют следующие попытки на 15 минут. Вход по email
  и username одного аккаунта учитывается вместе.
- Назначение: шаг 1 входа по паролю.
- Запрос: `identifier` string (email или username), `password` string.
- Ответ `200` при неподтверждённом 2FA:

```json
{"status": "2fa_required", "challenge_id": "opaque-token", "expires_in": 600}
```

- Ответ `200` при валидном доверенном устройстве (только `user`):

```json
{"status": "authenticated", "user": {"id": "uuid", "username": "ivan", "display_name": "Иван", "role": "user", "plan": "free", "onboarding_completed": false}}
```

- Ошибки: `401 INVALID_CREDENTIALS` (всегда один текст), `429 LOGIN_LOCKED`, `429 RATE_LIMITED`, `422 VALIDATION_ERROR`.
- 2FA требуется всегда для `admin` и для обычных пользователей при `AUTH_2FA_ENABLED=true`. После верного пароля создаётся `login_challenge`, на почту уходит письмо `login_code`, ответ `2fa_required` без сессии и без cookie. При `AUTH_2FA_ENABLED=false` обычный пользователь получает `authenticated` сразу.
- Выдача кода входа входит в лимит `RATE_CODE_SEND` (5 писем в час на пользователя); при превышении `429 RATE_LIMITED`.
- При валидном cookie доверенного устройства обычного пользователя шаг 2 пропускается. Устройство не действует для admin.

## POST /api/v1/auth/login/verify

- Доступ: anonymous. CSRF: обязателен.
- Лимит: `RATE_CODE_VERIFY` (20/час на IP); попытки кода ≤5 на выданный код.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `challenge_id` | string | обязателен |
| `code` | string | ровно 6 ASCII-цифр |
| `trust_device` | boolean | по умолчанию `false`; при `true` после успешного кода создаёт/обновляет доверенное устройство |

- Ответ `200`: та же схема `user`, что выше; `Set-Cookie` сессии и CSRF. При `trust_device=true` также выдаётся HttpOnly cookie `td` (в production `__Host-td`) на 30 дней.
- Код одноразовый, `challenge_id` одноразовый. Идентификатор выдаётся только после верного пароля, поэтому для неизвестного, истёкшего или уже использованного `challenge_id` возвращается `400 CHALLENGE_INVALID`, для неверного кода при действующем challenge — `400 CODE_INVALID`.
- Ошибки: `400 CODE_INVALID`, `429 CODE_ATTEMPTS_EXCEEDED`, `400 CHALLENGE_INVALID`, `429 RATE_LIMITED`, `403 CSRF_INVALID`, `422 VALIDATION_ERROR`.

## POST /api/v1/auth/login/resend-code

- Доступ: anonymous. CSRF: обязателен.
- Лимиты: `RATE_CODE_SEND` (5 писем в час на пользователя; повтор не чаще 60 с) и не более `RATE_CODE_VERIFY` запросов в час на IP.
- Запрос: `challenge_id` string.
- Действие: новый код, прежний недействителен, счётчик попыток и срок (10 минут) обновляются. Истёкший challenge продлить нельзя.
- Ответ `202`: `{"status": "accepted"}`.
- Ошибки: `429 RESEND_TOO_SOON` (с `Retry-After`), `429 RATE_LIMITED`, `400 CHALLENGE_INVALID`, `403 CSRF_INVALID`, `422 VALIDATION_ERROR`.

## GET /api/v1/auth/me

- Доступ: `user`, `admin`.
- Ответ `200`: `{"user": {...}}` с теми же публичными полями пользователя, что и при входе.
- Ошибка: `401 UNAUTHENTICATED`.

## POST /api/v1/auth/logout

- Доступ: `user`, `admin`.
- CSRF: обязателен.
- Действие: уничтожает текущую сессию, отзывает текущее доверенное устройство, стирает cookie.
- Ответ `204` без тела.
- Ошибки: `401 UNAUTHENTICATED`, `403 CSRF_INVALID`.

## POST /api/v1/auth/logout-all

- Доступ: `user`, `admin`.
- CSRF: обязателен.
- Действие: отзывает все сессии и все доверенные устройства пользователя.
- Ответ `204`.
- Ошибки: `401 UNAUTHENTICATED`, `403 CSRF_INVALID`.

## GET /api/v1/auth/sessions

- Доступ: `user`, `admin`.
- Лимит: `RATE_SESSION_READ` (60/мин).
- Ответ `200`:

```json
{"sessions": [{"id": "uuid", "created_at": "2026-12-04T10:00:00Z", "last_seen_at": "2026-12-04T10:05:00Z", "user_agent": {"browser": "Chrome", "os": "Windows", "device": "desktop"}, "ip_truncated": "203.0.113.0/24", "current": true}]}
```

- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## DELETE /api/v1/auth/sessions/{session_id}

- Доступ: `user`, `admin`.
- CSRF: обязателен.
- Path: `session_id` UUID.
- Действие: отзывает сессию пользователя.
- Ответ `204`.
- Ошибки: `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `404 NOT_FOUND` (чужая/несуществующая).

## GET /api/v1/auth/trusted-devices

- Доступ: `user`, `admin`.
- Ответ `200`: `{"devices": [{"id": "uuid", "created_at": "...", "last_used_at": "...", "user_agent": {"browser": "...", "os": "...", "device": "..."}, "ip_truncated": "203.0.113.0/24", "current": true}]}`.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## DELETE /api/v1/auth/trusted-devices/{device_id}

- Доступ: `user`, `admin`.
- CSRF: обязателен.
- Ответ `204`.
- Ошибки: `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `404 NOT_FOUND`.

## POST /api/v1/auth/password/forgot

- Доступ: anonymous.
- Лимит: `RATE_PASSWORD_FORGOT` (5/час на IP, 3/час на адрес).
- Запрос: `email` string (нормализация как при регистрации).
- Ответ `202`: `{"status": "accepted", "challenge_id": "opaque-token", "expires_in": 600}` независимо от существования аккаунта. Для неизвестного email `challenge_id` — фиктивный, письмо не отправляется.
- Ошибки: `422 EMAIL_INVALID`, `422 EMAIL_DOMAIN_NOT_ALLOWED`, `429 RATE_LIMITED`.

## PUT /api/v1/auth/password

- Доступ: `user`, `admin`; CSRF обязателен.
- Запрос: `current_password`, `new_password`, `new_password_confirm`.
- Действие: проверяет текущий пароль, меняет его, отзывает все сессии и доверенные устройства и ставит письмо `password_changed`.
- Ответ `200`: `{"status": "password_changed"}`. Cookie текущей сессии удаляются.
- Ошибки: `401 INVALID_CREDENTIALS`, `422 PASSWORD_WEAK`, `422 PASSWORD_MISMATCH`, `403 CSRF_INVALID`.

## POST /api/v1/auth/password/verify-code

- Доступ: anonymous.
- Лимит: `RATE_CODE_VERIFY`; попытки ≤5.
- Запрос: `challenge_id` string, `code` string (6 цифр).
- Ответ `200`: `{"reset_token": "opaque-token", "expires_in": 900}`.
- Ошибки: `400 CODE_INVALID`, `429 CODE_ATTEMPTS_EXCEEDED`, `400 CHALLENGE_INVALID`, `429 RATE_LIMITED`, `422 VALIDATION_ERROR`.

## POST /api/v1/auth/password/reset

- Доступ: anonymous.
- Лимит: `RATE_CODE_VERIFY`.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `reset_token` | string | обязателен, одноразовый, TTL 15 мин |
| `new_password` | string | 10–128; не топ-10000; не равен username/части email |
| `new_password_confirm` | string | совпадает |

- Действие: меняет пароль, отзывает все сессии и все доверенные устройства, ставит письмо «пароль изменён».
- Ответ `200`: `{"status": "password_changed"}`.
- Ошибки: `400 RESET_TOKEN_INVALID`, `422 PASSWORD_WEAK`, `422 PASSWORD_MISMATCH`, `429 RATE_LIMITED`, `422 VALIDATION_ERROR`.

## Сводная таблица ошибок

| Код | HTTP | Где |
|---|---:|---|
| `VALIDATION_ERROR` | 422 | все |
| `INVALID_DATE` | 422 | age-check |
| `AGE_RESTRICTED` | 403 | age-check, register |
| `AGE_ATTEMPTS_BLOCKED` | 429 | age-check |
| `EMAIL_INVALID` | 422 | register, password/forgot |
| `EMAIL_DOMAIN_NOT_ALLOWED` | 422 | register, password/forgot |
| `USERNAME_INVALID` | 422 | register, username-availability |
| `USERNAME_UNAVAILABLE` | 409 | register |
| `USERNAME_RESERVED` | 409 | register |
| `DISPLAY_NAME_INVALID` | 422 | register |
| `PASSWORD_WEAK` | 422 | register, password/reset |
| `PASSWORD_MISMATCH` | 422 | register, password/reset |
| `CONSENT_REQUIRED` | 422 | register |
| `TERMS_REQUIRED` | 422 | register |
| `CONSENT_VERSION_OUTDATED` | 409 | register |
| `CODE_INVALID` | 400 | коды |
| `CODE_ATTEMPTS_EXCEEDED` | 429 | коды |
| `RESEND_TOO_SOON` | 429 | resend |
| `CHALLENGE_INVALID` | 400 | login/verify, login/resend-code |
| `INVALID_CREDENTIALS` | 401 | login |
| `LOGIN_LOCKED` | 429 | login |
| `RESET_TOKEN_INVALID` | 400 | password/reset |
| `RATE_LIMITED` | 429 | все |
| `CSRF_INVALID` | 403 | изменяющие |
| `UNAUTHENTICATED` | 401 | защищённые |
| `NOT_FOUND` | 404 | sessions, devices |
| `INTERNAL_ERROR` | 500 | все |

## Трассировка

- `work/modules/auth.md` — источник поведения и ограничений.
- `security-baseline.md` — формат ошибок, CSRF, лимиты, валидация.
- `CRITERIA.md` MVP-10, MVP-11.

### Проверка публикации при регистрации

В обычном режиме сервер проверяет наличие опубликованных политики, условий, обработки данных и, при явном выборе, документа ИИ-провайдера до создания пользователя. Если версия исчезла между открытием формы и отправкой, сервер возвращает `409 CONSENT_VERSION_OUTDATED`. Клиент запрашивает документы повторно и сбрасывает выбор.
