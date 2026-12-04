# Страница admin-audit — append-only журнал

## Маршрут

`/admin/audit`.

## Доступ

Только `admin`, read-only.

## Состав компонентов

- `AuditFilters` — actor pseudonymous ref, action enum, date range.
- `AuditEventList` — время, action, actor/target reference, result code, усечённый IP.
- `AuditEventDetail` — только allowlisted metadata.
- `AuditPagination` — cursor pagination без экспорта.

## Поля и валидация

- Фильтры ограничивают интервал и page size конфигурацией.
- Журнал append-only: нет edit, delete, export и free-text query.
- UI никогда не запрашивает prompt, пользовательское содержимое, API keys или личную цель.
- Subject reference не должен быть обратимо сопоставим с удалённым аккаунтом после завершения deletion mapping policy.

## Состояния

- `loading`, `ready`, `empty`, `filter_invalid`, `rate_limited`, `server_error`.
- При недоступной записи показывается generic error key без raw audit payload.

## Вызываемые эндпоинты

1. `GET /api/v1/admin/audit?from=...&to=...&action=...&cursor=...`.

## Адаптивность (mobile-first, PWA)

- События на мобильном отображаются карточками; ответ admin API не кэшируется offline.

## Доступность

- Табличный/карточный режим имеет заголовки и доступный порядок чтения; фильтры работают с клавиатуры.
- Даты форматируются через locale-aware `Intl`.

## Визуал

Только токены из `specs/DESIGN.md`.
