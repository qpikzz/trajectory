# Страница settings — настройки аккаунта

## Маршрут

`/settings` — вкладки аккаунта, безопасности, API-ключей, хранилища, приватности, персонализации и тарифа.

## Доступ

`auth`; при `deletion_pending` доступен только статус запроса, отмена и выход. User ID не задаётся маршрутом или клиентом.

## Состав компонентов

- `SettingsLayout` — навигация разделов и статус сохранения.
- `AccountSection` — display name, username, email-mask; переходы к профилю и email change.
- `SecuritySection` — переход к recovery, список сессий, отзыв сессий.
- `ProviderKeysSection` — управление ключами через LLM API; только last4/status.
- `StorageSummary` — квота, занятое место, ссылка на `/storage` и раздел «Мои данные» для чтения `/system`, экспорт.
- `PrivacySection` — согласия и версии, ссылки `/privacy` и `/terms`, управление отзывом.
- `PersonalizationSection` — theme, locale, timezone, tone и daily study time. Тон и часы редактируются здесь, источник значений — `goals-onboarding`; ссылка на перепрохождение анкеты подчиняется отдельному 24-часовому cooldown.
- `PlanSummary` — план, лимиты и usage, ссылка `/plans`.

## Поля и валидация

- Theme `system|light|dark`, locale `ru|en|zh`, timezone — IANA ID.
- Новое имя/username редактируется в `/profile`; email change запускает подтверждение на оба адреса.
- Локаль применяется только после серверного сохранения. Tone и study_time сохраняются через onboarding-owned interface без полного повторного прохождения анкеты.
- Смена пароля и reset ведут в существующий recovery flow с email second factor.
- API key вводится в секретное поле, не сохраняется в браузерном состоянии после отправки; повторно отображается только маска.
- Экспорт инициируется кнопкой, затем требует повторного ввода пароля для выдачи одноразовой ссылки.
- Все подписи, aria labels и сообщения — ключи `settings.*`, `privacy.*`, `billing.*`, `common.*`.

## Состояния

- `loading`, `ready`, `section_empty`, `saving`, `saved`, `validation_error`, `server_error`, `rate_limited`.
- `deletion_pending`: показывается срок исполнения и доступная отмена; другие редактирования блокируются.
- `storage_over_quota`: отображается read-only состояние; ссылка к файлам и удалению доступна.
- `ai_consent_missing`: ключи/LLM-функции disabled с переходом на consent control.
- `export_pending|export_ready|export_failed`: статус экспортной задачи; секретный URL не сохраняется в persistent storage.

## Вызываемые эндпоинты

1. `GET/PATCH /api/v1/settings/me` — настройки интерфейса.
2. `POST /api/v1/settings/email-change` и `/confirm` — процесс смены email.
3. `GET /api/v1/auth/sessions`, `DELETE /api/v1/auth/sessions/{id}` — управление сессиями.
4. `GET/POST/DELETE /api/v1/settings/llm-keys` — API ключи; проверка и удаление через соответствующий provider endpoint.
5. `GET /api/v1/storage/quota`, `POST /api/v1/storage/export` и export-link/status endpoints.
6. `GET /api/v1/privacy/consents`, `POST /api/v1/privacy/consents`, `DELETE /api/v1/privacy/consents/{type}`.
7. `GET /api/v1/llm/usage`, `GET /api/v1/billing/me`.
8. `GET /api/v1/privacy/deletion`, `POST /api/v1/privacy/deletion`, `DELETE /api/v1/privacy/deletion`.

## Адаптивность (mobile-first, PWA)

- Разделы сворачиваются в навигационный список; чувствительные формы отображаются одной колонкой.
- Экспорт и email change не выполняются offline; черновики секретов не сохраняются Service Worker.
- Ни один авторизованный ответ не кэшируется PWA.

## Доступность

- Каждая настройка имеет label, связанные описания ошибок и status region; destructive actions требуют confirm dialog и focus trap.
- Скрытый секрет API key не объявляется экранному читателю; маска и status имеют локализованные accessible names.
- Focus возвращается к trigger после закрытия диалога; keyboard navigation поддерживается.

## Визуал

Только токены из `specs/DESIGN.md`; отсутствующие токены не выбираются локально.

## Интерфейс FE-14-13-005

На широком экране `/settings` показывает список разделов и аккаунт. На узком список открывает один раздел. Адреса `#account`, `#security`, `#personalization`, `#storage`, `#plan` сохраняют выбранный раздел. Приватность, экспорт и удаление доступны также по `/settings/privacy`, `/settings/export`, `/settings/delete`.

Редактирование имени использует тот же `PATCH /profile/me`, что и профиль. Смена пароля — `PUT /auth/password` с текущим паролем, новым и его подтверждением. Успех завершает сессии. Новая почта подтверждается двумя кодами. Адрес отображается в маске после успешной смены, поскольку исходный адрес в текущем API отсутствует.

Доступность удаления проверяется через `GET /privacy/deletion`. Если обработчик отсутствует, пользователь видит сообщение о недоступности удаления. До подтверждения запрашивается код через `POST /privacy/deletion/step-up`. Во время ожидания интерфейс оставляет только статус, отмену и выход. Для проверки действующего сервера нужен BE-13-13-004.

## Интерфейс FE-15-13-007

Вход: меню пользователя → «Настройки». На широком экране разделы и форма стоят
рядом. В узком рабочем пространстве список и выбранная форма сменяют друг друга.
После возврата к списку фокус получает ранее выбранная ссылка. Для приватности,
экспорта и удаления используются самостоятельные названия вкладок. Фрагмент URL
выбирает раздел только на основном маршруте /settings.

Три образца темы, язык, часовой пояс, тон и время на учёбу редактируются в одной
форме. Несохранённые изменения можно отменить. Применяется только проверенный
ответ сервера, ошибочный часовой пояс помечается у поля. Переход к сравнению
тарифов остаётся доступен, даже если личные лимиты не загрузились.
