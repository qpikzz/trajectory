# Страница terms — публичные условия использования

## Маршрут

`/terms`.

## Доступ

Public, без сессии.

## Состав компонентов

- `LegalDocumentViewer` — выбранная published Markdown version условий.
- `DocumentVersionMeta` — version, locale, effective date.
- `LocaleSelector` — locale из поддерживаемых `ru|en|zh`.

## Поля и валидация

- Текст документа создаёт и версионирует команда; содержимое этой спецификацией не придумывается.
- Отсутствующий/неопубликованный locale/version не заменяется машинным переводом; UI сообщает `terms.document.unavailable` и не предлагает принять версию.
- Принятие версии выполняется отдельной consent формой в registration/settings, не интерактивным документом.

## Состояния

- `loading`, `document_ready`, `document_unavailable`, `locale_unavailable`, `server_error`.
- Публичный просмотр не показывает аккаунтные данные или согласия пользователя.

## Вызываемые эндпоинты

1. `GET /api/v1/privacy/documents/terms?locale=...`.
2. При переходе из формы регистрации — назад к consent form с текущей версией; consent принимает `auth`/`privacy` API.

## Адаптивность (mobile-first, PWA)

- Документ читаем на узком экране и доступен без входа; опубликованная версия может быть статически доступна offline.
- Никакие авторизованные данные не кэшируются.

## Доступность

- Semantic headings, document language attribute, skip-to-content и keyboard-accessible locale selector.
- Рендер только безопасного Markdown; внешние scripts и raw HTML не выполняются.

## Визуал

Только токены из `specs/DESIGN.md`.
