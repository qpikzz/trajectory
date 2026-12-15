# API settings — пользовательские настройки

## Общие конвенции

`/api/v1`, JSON, error envelope из `security-baseline`. `user_id` — только сессия; CSRF и Origin/Referer для изменяющих методов; все ответы `no-store`; схемы `extra=forbid`.

## GET /api/v1/settings/me

- Доступ: auth; лимит `RATE_SETTINGS_READ`.
- Ответ `200`: `{theme: enum, locale: enum, timezone: IANA string, tone: onboarding enum|null, study_time: onboarding value|null, updated_at: ISO-8601}`. `tone` и `study_time` читаются из единственного источника `goals-onboarding` и равны `null`, если пользователь их ещё не задал.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## PATCH /api/v1/settings/me

- Доступ: auth + CSRF; лимит `RATE_SETTINGS_WRITE`.
- Body: `theme` optional enum `system|light|dark`; `locale` optional enum `ru|en|zh`; `timezone` optional valid IANA zone; `tone` optional enum `supportive|motivational|factual`; `study_time` optional enum `lt_1h|h1_2|h3_4|h5_6|h7_8|h8_plus`; at least one field. `extra=forbid`.
- Backend delegates `tone`/`study_time` to `goals-onboarding.update_user_preferences`; it does not duplicate fields in `user_settings`. This partial preference update does not restart/reclassify the full questionnaire and is not subject to the 24-hour questionnaire restart cooldown.
- Ответ `200`: тот же shape, с новым `updated_at`.
- Ошибки: `422 VALIDATION_ERROR`, `422 SETTING_INVALID` (включая недопустимые onboarding preference enums), `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## POST /api/v1/settings/email-change

- Доступ: auth + CSRF; current password; лимит `RATE_EMAIL_CHANGE`.
- Body: `new_email`, `current_password`.
- Действие: отправляет отдельный 6-digit code на текущий и новый email; эти два независимых proof заменяют отдельный email second-factor code. Email не меняется до успешного подтверждения обоих.
- Ответ `202`: `{"change_id":"opaque","expires_in":600}`. Нейтральный ответ не сообщает занятость нового email. Если у аккаунта нет подтверждённого старого адреса, ответ `409 EMAIL_CHANGE_REQUIRES_VERIFIED_EMAIL`. Подключение первого адреса требует отдельного сценария.
- Ошибки: `422 EMAIL_INVALID`, `400 INVALID_CREDENTIALS`, `400 CODE_INVALID`, `429 RATE_LIMITED`.

## POST /api/v1/settings/email-change/confirm

- Доступ: auth + CSRF; лимит `RATE_CODE_VERIFY`.
- Body: `change_id`, `old_email_code` и `new_email_code` (ровно 6 цифр каждый).
- Ответ `200`: `{"status":"email_changed","email_masked":"..."}`. Отправляются уведомления на оба адреса; все активные сессии, кроме подтверждающей, отзываются. Старые коды входа и восстановления пароля и доверенные устройства аннулируются.
- Ошибки: `400 EMAIL_CHANGE_CODE_INVALID`, `409 EMAIL_UNAVAILABLE`, `410 EMAIL_CHANGE_EXPIRED`, `429 CODE_ATTEMPTS_EXCEEDED`, `429 RATE_LIMITED`.

## Повторно используемые контракты

- Сессии: `GET/DELETE /api/v1/auth/sessions`, `POST /api/v1/auth/logout-all`.
- Password reset/change: `/api/v1/auth/password/forgot`, `/verify-code`, `/reset`; email second factor обязателен, после успеха sessions/devices отзываются.
- Ключи: `GET/POST/DELETE /api/v1/settings/llm-keys` и `/verify` из `api/llm.md`; `cross_border_consent` не принимается.
- Квота/экспорт: `/api/v1/storage/quota`, `/api/v1/storage/export*` из `api/storage.md`.
- Consent center/delete: `/api/v1/privacy/*` из `api/privacy.md`.
- Billing: `/api/v1/billing/me`; LLM usage: `/api/v1/llm/usage`.

## Ошибки

| Код | HTTP | Условие |
|---|---:|---|
| `SETTING_INVALID` | 422 | недопустимое значение настройки |
| `EMAIL_CHANGE_CODE_INVALID` | 400 | один или оба email-кода неверны/использованы |
| `EMAIL_CHANGE_EXPIRED` | 410 | challenge истёк |
| `EMAIL_UNAVAILABLE` | 409 | новый адрес принадлежит другому аккаунту |
| `AI_PROVIDER_CONSENT_REQUIRED` | 403 | действие LLM требует отдельного consent |
| `CSRF_INVALID` | 403 | CSRF/Origin не прошёл |
| `RATE_LIMITED` | 429 | лимит превышен |

## Лимиты и трассировка

`RATE_SETTINGS_READ`, `RATE_SETTINGS_WRITE`, `RATE_EMAIL_CHANGE`, `RATE_CODE_VERIFY`; значения определены `security-baseline.md`/`auth.md`. Источники: `settings.md`, `auth.md`, `privacy.md`, `llm.md`, `storage.md`, `CRITERIA.md` MVP-10.
