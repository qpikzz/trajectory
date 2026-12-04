# Страница admin-moderation — safety события и карантинные документы

## Маршрут

`/admin/moderation`.

## Доступ

Только `admin`; доступ к данным по allowlist safety metadata.

## Состав компонентов

- `SafetyQueue` — пагинированная очередь event IDs, level/category code, time и status.
- `SafetyEventDetail` — ограниченный plain-text fragment и metadata.
- `QuarantinedDocumentList` — ID, type, size, status, reason code и timestamps; без content/download.
- `ReviewActionPanel` — approve/escalate/close по allowed enum.
- `CooldownAction` — отдельное снятие активного cooldown с reason code и step-up.

## Поля и валидация

- Fragment максимум `SAFETY_MODERATION_FRAGMENT_CHARS`; raw HTML и ссылки не рендерятся, значение представлено как plain text.
- Quarantined document показывает metadata only; admin preview/download не существует.
- Moderation decision не может изменить user note/chat/document.
- Cooldown reset доступен только при активном cooldown и повторной авторизации.

## Состояния

- `loading`, `queue_empty`, `queued`, `reviewed`, `quarantined_files_empty`, `reauth_required`, `rate_limited`, `server_error`.
- Текст фрагмента redacted или отсутствует — UI не подставляет полное содержимое.

## Вызываемые эндпоинты

1. `GET /api/v1/admin/moderation?kind=safety|quarantine&cursor=...`.
2. `GET /api/v1/admin/moderation/{eventId}` — safe metadata.
3. `POST /api/v1/admin/moderation/{eventId}/review`.
4. `DELETE /api/v1/admin/users/{targetId}/safety-cooldown`.

## Адаптивность (mobile-first, PWA)

- Очередь и деталь переключаются как views на мобильном экране; ни одна moderation data не offline-cached.

## Доступность

- Level/category/status выводятся текстом по i18n keys; цвета иконки не обязательны для понимания.
- Фрагмент читается экранным диктором без markup интерпретации; действия имеют accessible names и confirm state.

## Визуал

Только токены из `specs/DESIGN.md`.
