# Страница notes — редактор заметок

## Маршрут

`/notes`, `/notes/:noteId`.

## Доступ

`auth`; доступны только собственные заметки. Системные файлы доступны read-only и не открываются в редактор заметки.

## Компоненты

- App-shell навигация: вкладка `app.nav.notes`.
- `NotesTree` — дерево заметок/папок и поиск.
- `MilkdownEditor` — Markdown без raw HTML.
- `BacklinksPanel` — входящие ссылки и граф.
- `BrokenLinkState` — цель не существует или недоступна.
- `VersionHistory` — последние N версий и откат.
- `SaveState` — saved/saving/conflict.

## Поля и валидация

| Поле | Тип | Ограничение |
|---|---|---|
| `title` | string | `NOTE_TITLE_MAX_CHARS` |
| `markdown` | string | до `NOTE_MAX_BYTES` |
| `If-Match` | header | текущая версия/ETag обязателен при сохранении |
| `target_id` | UUID | только доступный node пользователя |

Теги не отображаются и не принимаются в MVP. Все пользовательские тексты — i18n namespaces `notes.*`, `common.*`.

## Состояния

- `loading`, `empty`, `success`, `error`.
- `saving` с версией; `conflict` с предложением перезагрузить или скопировать локальный текст.
- `broken_link`, `system_readonly`, `too_large`, `rate_limited`.

## Вызываемые эндпоинты

1. `GET /api/v1/notes`
2. `POST /api/v1/notes`
3. `GET /api/v1/notes/{noteId}`
4. `PUT /api/v1/notes/{noteId}`
5. `DELETE /api/v1/notes/{noteId}`
6. `POST /api/v1/notes/{noteId}/links/resolve`
7. `GET /api/v1/notes/{noteId}/backlinks`
8. `GET /api/v1/notes/{noteId}/versions`
9. `POST /api/v1/notes/{noteId}/versions/{version}/restore`
10. `GET /api/v1/notes/search?q=...`

## Адаптивность

Mobile-first: дерево как drawer, редактор на всю ширину. Черновик хранится только в памяти до сохранения, приватный Markdown не кэшируется офлайн.

## Доступность

Editor toolbar клавиатурно доступен; aria-labels по i18n; ошибки версии объявляются role=alert; focus remains in editor after save.

## Визуал

Только токены `specs/DESIGN.md`; новые локальные значения не определяются.

## Реализация FE-05-10-002

Содержимое открывается во вкладке по идентификатору заметки. Название вкладки и открытый черновик живут в памяти. При переключении между вкладками приложения редактор продолжает автосохранение, а при конфликте делает доступным копирование черновика и явную загрузку версии с сервера.
