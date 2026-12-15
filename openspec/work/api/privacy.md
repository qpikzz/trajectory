# API privacy — документы, согласия и удаление аккаунта

## Общие конвенции

`/api/v1`, JSON; ошибки `{"error":{"code","message","fields"}}`. Public document routes не требуют auth. Все personal routes используют session `user_id`, RLS и `no-store`; mutating routes требуют CSRF/Origin; чужой ID даёт 404.

## GET /api/v1/privacy/documents/{document_type}

- Доступ: anonymous.
- Query: `locale=ru|en|zh`; optional `version`, если не задана — current published; `scope` нужен для `cross_border_transfer` (`openrouter|claude`).
- `document_type`: `privacy_policy|terms|pd_processing|ai_provider_processing|cross_border_transfer|public_profile_sharing`.
- Ответ `200`: `{document_type,version,locale,effective_at,content_markdown,content_hash}`. Только опубликованный immutable document, предоставленный командой.
- Ошибки: `404 DOCUMENT_VERSION_NOT_FOUND`, `422 VALIDATION_ERROR`.

Документы публикуются оператором через `PRIVACY_DOCUMENTS_DIR`. Для примера версия `v0.1` политики хранится в `privacy_policy/_/v0.1/`, со следующими файлами.

- `metadata.json` с полем `effective_at` в ISO 8601 с часовым поясом.
- `ru.md`, `en.md`, `zh.md` для доступных переводов.

Для `cross_border_transfer` вместо `_` используется `openrouter` или `claude`, а текущие версии задаются JSON-объектом `PRIVACY_CROSS_BORDER_VERSIONS`. Для AI используется `AUTH_AI_PROVIDER_DOCUMENT_VERSION`, для политики — `PRIVACY_POLICY_DOCUMENT_VERSION`, для условий и обработки данных — существующие настройки auth. Версии с будущей датой и `demo-draft` закрыты. Содержимое опубликованной версии хранится под неизменным путём и обновляется выпуском новой версии.

## GET /api/v1/privacy/consents

- Доступ: auth; лимит `RATE_PRIVACY_READ`.
- Ответ `200`: `{"consents":[{"consent_type":"...","scope":null,"document_version":"...","accepted_at":"...","withdrawn_at":null,"is_current":true,"revocable":true}],"required":[...]}`. Не возвращает consent другого пользователя.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## POST /api/v1/privacy/consents

- Доступ: auth + CSRF; лимит `RATE_PRIVACY_WRITE`.
- Body: `consent_type=pd_processing|terms_acceptance|ai_provider_processing|cross_border_transfer`; `scope` обязателен только для `cross_border_transfer` и имеет enum `openrouter|claude`; `document_version`; `accepted=true`. Одно согласие на запрос, checkbox false не отправляется как принятие. `public_profile_sharing` создаёт только profile service после отдельного явного подтверждения.
- Ответ `201`: `{consent_id,consent_type,scope,document_version,accepted_at}`.
- Действие сверяет актуальный опубликованный version и сохраняет append-only consent event; для AI consent становится разрешённым gateway, для cross-border создаёт разрешение только конкретному provider.
- Ошибки: `409 CONSENT_VERSION_OUTDATED`, `422 CONSENT_REQUIRED`, `422 VALIDATION_ERROR`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## DELETE /api/v1/privacy/consents/{consent_type}

- Доступ: auth + CSRF; лимит `RATE_PRIVACY_WRITE`.
- Query/body scope для provider-specific consent обязателен.
- Ответ `200`: `{consent_type,scope,withdrawn_at}`. История не удаляется: создаётся отдельное withdrawal event. AI consent revoke блокирует все LLM вызовы; cross-border revoke блокирует provider и удаляет соответствующий ciphertext+DEK.
- Для `public_profile_sharing` endpoint вызывает `profile.revoke_public_share` и отзывает активную share link до ответа; consent withdrawal без отзыва ссылки запрещён.
- Ошибки: `404 NOT_FOUND`, `409 CONSENT_NOT_REVOCABLE`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## GET /api/v1/privacy/deletion

- Доступ: auth; лимит `RATE_PRIVACY_READ`.
- Ответ `200`: `{status:"none|scheduled|cancelled|running",requested_at,execute_after,cancelable}`. Completed account is deleted and has no subsequent status endpoint.

## POST /api/v1/privacy/deletion/step-up

- Доступ: auth + CSRF; лимит `RATE_ACCOUNT_DELETE`.
- Body: `current_password`.
- Назначение: подтвердить пароль и отправить одноразовый 6-значный код (`deletion_code`) для второго фактора удаления.
- Ответ `202`: `{challenge_id,expires_in}`. Полный код не возвращается API.
- Ошибки: `403 DELETION_REAUTH_REQUIRED`, `429 RATE_LIMITED`, `503 DELETION_CONFIGURATION_REQUIRED`.

## POST /api/v1/privacy/deletion

- Доступ: auth + CSRF; step-up current password + 2FA; лимит `RATE_ACCOUNT_DELETE`.
- Body: `current_password`, `second_factor_code` (обязателен при включённой 2FA и для admin), `challenge_id` (id из шага `/deletion/step-up`, обязателен вместе с кодом), `confirm=true`.
- Ответ `202`: `{deletion_id,status:"scheduled",execute_after,cancel_token_delivery:"email"}`; срок исполнения — один час после принятия. Письмо отправляется на проверенный адрес и содержит одноразовый cancellation link; полный token не возвращается API.
- Идемпотентен: повтор существующей активной задачи возвращает её без дублирующей рассылки.
- Пока задача в `scheduled`, аккаунт read-only: изменяющие запросы получают `409 DELETION_ALREADY_SCHEDULED` (`privacy.deletion.read_only`); разрешены чтение статуса/согласий и отмена.
- В production без заданных `PRIVACY_BACKUP_RETENTION_DAYS`, `PRIVACY_LOG_RETENTION_DAYS`, `PRIVACY_AUDIT_RETENTION_DAYS` запрос и worker блокируются `503 DELETION_CONFIGURATION_REQUIRED`.
- Ошибки: `403 DELETION_REAUTH_REQUIRED`, `409 DELETION_ALREADY_SCHEDULED`, `409 DELETION_ALREADY_RUNNING`, `503 DELETION_CONFIGURATION_REQUIRED`, `429 RATE_LIMITED`.

## DELETE /api/v1/privacy/deletion

- Доступ: auth + CSRF; только до статуса `running`.
- Ответ `200`: `{"status":"cancelled"}`; сессия восстанавливается в обычную после успешной отмены.
- Ошибки: `404 NOT_FOUND`, `409 DELETION_ALREADY_RUNNING`, `403 CSRF_INVALID`.

## POST /api/v1/privacy/deletion/cancel

- Доступ: anonymous или authenticated; CSRF обязателен при cookie session; лимит `RATE_DELETION_CANCEL`.
- Body: `cancel_token` (opaque, одноразовый, хранится hash-only).
- Ответ `200`: `{"status":"cancelled"}`.
- Ошибки: `400 DELETION_CANCEL_EXPIRED`, `409 DELETION_ALREADY_RUNNING`, `429 RATE_LIMITED`.

## Лимиты и ошибки

`RATE_PRIVACY_READ`, `RATE_PRIVACY_WRITE`, `RATE_ACCOUNT_DELETE`, `RATE_DELETION_CANCEL`; TTL cancel token и точные delivery limits задаются конфигом. Ошибка всегда локализуется по `error.code`/i18n, не содержит правового текста или внутренних деталей.

## Реализация BE-13-13-004

- `deletion_job`, `deletion_cancel_token`, `deletion_receipt` (миграция `0025_account_deletion`); cancel token хранится только как SHA-256.
- `GET/POST/DELETE /privacy/deletion`, `POST /privacy/deletion/cancel`, `POST /privacy/deletion/step-up`.
- Read-only во время `scheduled` реализован в `sessions.active_session`; разрешены статус, отмена и чтение.
- Worker `maintain_deletions` удаляет файлы документов/экспортов, строки всех таблиц с `user_id`, `users`, затем проверяет schema walk = 0 и пишет `deletion_receipt` без `user_id`.
- Ошибка шага оставляет задачу `running` с `failure_code`; повтор идемпотентен, после `PRIVACY_DELETION_MAX_ATTEMPTS` попытки прекращаются.
- В production удаление блокируется без утверждённых retention-сроков (`DELETION_CONFIGURATION_REQUIRED`).
- Экспорт данных использует существующий `/api/v1/storage/export`: ZIP, повторный пароль, one-time link.

## Трассировка

`privacy-consent.md`, `auth.md`, `llm.md`, `profile.md`; `LEGAL.md` — согласия, отзыв, права субъекта и удаление.

## Публикация версии для регистрации

Порядок подготовки каталога и проверки описан в [DOC-11-04-001](../../reports/sprint-2/DOC-11-04-001.md). Клиент показывает документы только из API в выбранной локали. Для обычной регистрации нужны действующие политика, условия и согласие на обработку данных. Недоступность согласия на обработку ИИ не препятствует регистрации без этого согласия. Подтверждение неизвестной версии отклоняется.
