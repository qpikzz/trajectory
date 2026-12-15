# Модуль notes — Markdown-заметки

## Назначение

Хранит заметки пользователя в PostgreSQL как Markdown и показывает их как узлы виртуального диска study-base.

## Границы

Не входит: произвольный файловый доступ, теги (не входят в MVP), хранение оригинальных документов, настройка LLM/agent policy.

## Роли и доступ

- `user` читает и редактирует свои заметки.
- Агент пишет только через `agent-tools` с журналом и rollback.
- `user_id` только из сессии. Чужая заметка или target ID отвечает `404 NOT_FOUND`.
- Системные файлы нельзя изменить/удалить как заметки; архитектура оперирует только ID, не filesystem paths.

## Сценарии

1. Создать заметку в корне или выбранной папке; сервис атомарно создаёт связанный `storage_node` вида `note`. Перенос/переименование меняют metadata, не ссылки.
2. Редактировать Milkdown с автосохранением по текущей версии.
3. Вставить Obsidian-ссылку `[[note title]]` или `[[doc:document title]]`; resolver сохраняет ссылку по target ID.
4. Перейти по обратным ссылкам; граф связей в этом модуле не реализован (относится к `progress-stats`).
5. Просмотреть broken-link state, если ресурс удалён или не найден.
6. Найти заметку по имени/содержимому.
7. Откатить агентское изменение к версии из последних N.

## Правила и валидация

- Body хранится как Markdown, максимум `NOTE_MAX_BYTES` — конфигурация, заголовок `NOTE_TITLE_MAX_CHARS`.
- Конфигурация: `RATE_NOTES_READ`, `RATE_NOTES_WRITE`, `NOTE_TITLE_MAX_CHARS`, `NOTE_MAX_BYTES`, `NOTE_LINKS_PER_NOTE`, `NOTE_VERSION_COUNT`, `NOTE_SEARCH_QUERY_MAX`, `NOTES_PAGE_SIZE`.
- HTML raw отключён; ссылки только `https` и `mailto`; `javascript:`, `data:`, `file:` запрещены.
- Изображения только из study-base текущего пользователя по ID; внешние изображения блокируются.
- Resolver `[[...]]` выполняется на сервере в рамках user scope. Имя — только для однократного поиска/выбора; сохранённое ребро содержит target_id, не путь или title.
- Переименование/перемещение не меняет `note_links`; удаление target переводит ребро в broken state и каскадно не удаляет исходные заметки.
- Автосохранение требует `If-Match` ETag/version; conflict возвращает `409 NOTE_VERSION_CONFLICT` с текущей версией.
- Поиск включает только узлы пользователя. Системные файлы доступны владельцу и агенту через отдельные virtual system-file IDs; физические пути не выдаются.
- Версионируются последние `NOTE_VERSION_COUNT` записей (конфиг); версии до/после агентских изменений доступны для rollback.
- Теги не поддерживаются в API и UI MVP.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `note` | id, user_id, storage_node_id, title, markdown, version, created_at, updated_at, deleted_at | node kind note; RLS |
| `note_version` | note_id, user_id, version, title, markdown, editor, created_at | последних N версий |
| `note_link` | source_note_id, target_id, target_type, status, created_at | target_type `note|document`; unique edge |

## Состояния и переходы

`draft → saved → updated`; ETag mismatch → `conflict`; target absent → `broken_link`; удалённая заметка → `deleted`. Rollback создаёт новую версию, не переписывает историю.

## Безопасность

Markdown sanitization до рендера; raw HTML никогда не выполняется. Нет клиентских путей и доступа к файловой системе; ссылки только ID. RLS на note, version, link. Редактирование агентом проходит `agent-tools`, включая tainted confirmation.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| XSS в Markdown | raw HTML off, safe URI renderer | markdown XSS corpus | notes-security |
| Чужой target ID | session user scope + RLS | link чужой note/doc → 404 | notes-security |
| Path traversal | notes accept node IDs only | `../`, null, Unicode path cases in title | notes-security |
| Потеря параллельных правок | ETag/If-Match | stale update → 409, no overwrite | notes-concurrency |
| Ссылка сломалась при rename | note_link target_id | rename/move keeps backlink | notes-tests |
| Agent change untraceable | versions + action journal | update and rollback audit | agent-tools-tests |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | чужая/несуществующая заметка или цель | `common.not_found` |
| `NOTE_VERSION_CONFLICT` | устаревший ETag | `notes.version_conflict` |
| `NOTE_TOO_LARGE` | markdown больше лимита | `notes.too_large` |
| `NOTE_LINK_INVALID` | invalid scheme/target | `notes.link_invalid` |
| `NOTE_SYSTEM_READONLY` | попытка править system node | `storage.system_readonly` |
| `NOTE_VERSION_NOT_FOUND` | отсутствующая/чужая версия | `notes.version_not_found` |
| `VALIDATION_ERROR` | неверная схема | `common.validation_error` |
| `RATE_LIMITED` | превышена частота | `common.rate_limited` |

## Нефункциональные требования

- Все `NOTE_*`, `NOTES_*` и `RATE_NOTES_*` лимиты вынесены в конфиг.
- LLM не вызывается для редактирования, поиска или разрешения ссылок.
- Поиск по содержимому детерминированный; индекс и кэш обязательно user-scoped.
- Успешная запись/откат создаёт note_version и `agent_action` при редакторе agent.

## Зависимости

- `study-base`: virtual node, document ID, attachment links.
- `agent-tools`: `create_note`, `update_note`, rollback.
- `auth`: session user_id; PostgreSQL RLS.

## Критерии приёмки

- Дано markdown с raw HTML или `javascript:` URL, Тогда рендер не исполняет содержимое.
- Дано две заметки с одинаковым title у разных пользователей, Тогда resolver не раскрывает чужие target IDs.
- Дано rename/move note, Тогда inbound links разрешаются по неизменному target ID.
- Дано stale ETag, Тогда update получает `409` и сохраняет текущую версию без перезаписи.

## Трассировка

- `CRITERIA.md`: MVP-02, MVP-07, MVP-11.
- `LEGAL.md`: §§3.1, 3.3, 3.4, 8.

## Реализация UI FE-11-10-001

Frontend использует только перечисленные выше эндпоинты: заголовок и текст сохраняются через `PUT` с `If-Match`, ссылки разрешаются через `links/resolve`, панели — через `backlinks` и `versions/restore`, поиск — через `notes/search`. Новых API не добавлено. `target_id` для документа указывает на узел хранилища, поэтому документные ссылки открывают `/storage`. Лимит заголовка на клиенте повторяет значение по умолчанию `NOTE_TITLE_MAX_CHARS`; источником истины остаётся сервер. Граф связей относится к `progress-stats` и в этом блоке не реализован.