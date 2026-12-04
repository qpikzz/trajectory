# Страница admin-dashboard — агрегированная операционная статистика

## Маршрут

`/admin`.

## Доступ

Только `admin` с обязательной 2FA-сессией. Каждое чтение проверяет role server-side.

## Состав компонентов

- `MetricPeriodFilter` — диапазон периода из allowlist.
- `RegistrationMetric`, `ActivityMetric`, `LlmUsageByPlan`, `ErrorMetric` — агрегаты без user content.
- `MetricEmptyState` — i18n state для пустого периода и подавленной малой когорты.
- `AdminNav` — ссылки на users, moderation и audit.

## Поля и валидация

- Фильтр периода ограничен `ADMIN_METRIC_MAX_RANGE_DAYS` и enum grain.
- Данные с cohort ниже `ADMIN_METRIC_MIN_COHORT` скрываются/объединяются; UI не пытается восстановить suppressed values.
- Никакие prompts, chats, notes, documents, keys, user goals или student type не запрашиваются.

## Состояния

- `loading`, `ready`, `empty`, `cohort_suppressed`, `rate_limited`, `server_error`.
- Неуспешная загрузка не заменяется нулевыми значениями.

## Вызываемые эндпоинты

1. `GET /api/v1/admin/metrics?period=...&grain=...`.
2. `GET /api/v1/auth/csrf` перед любым mutating admin action на соседних страницах.

## Адаптивность (mobile-first, PWA)

- KPI карточки переносятся в одну колонку; график имеет табличную альтернативу.
- Admin data не кэшируется offline/PWA.

## Доступность

- Диаграмма сопровождается таблицей и текстовым summary key; цвета не единственный носитель значения.
- Loading/error/live updates сообщаются через `aria-live`.

## Визуал

Только токены из `specs/DESIGN.md`.
