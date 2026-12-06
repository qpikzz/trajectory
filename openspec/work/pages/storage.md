# Страница storage — виртуальный диск

## Маршрут

`/storage`; системная папка отображается как виртуальный каталог `/system`.

## Доступ

`auth`. Пользователь видит только своё дерево. `/system` read-only.

## Компоненты

- `StorageTree` — дерево папок, заметок, документов и системных файлов.
- `StorageToolbar` — создать папку, загрузить, поиск, сортировка.
- `UploadQueue` — прогресс и состояния проверки/индексации.
- `QuotaIndicator` — used/limit, plan и блокировка загрузки.
- `FileDetails` — тип, размер, статус, индексируемость, скачать, удалить.
- `SystemKnowledgePanel` («Мои данные», заголовок `storage.system.my_data`) — чтение/выгрузка описания, персонализации, мягкого описания типа студента из `/system/student-type.md` и снимков плана. Это owner-only содержимое; личный тип не показывается в профиле.
- `ExportDialog` — асинхронный экспорт; пароль повторно вводится перед выдачей одноразовой ссылки.
- Ссылка на экспорт из Settings открывает этот же диалог; кнопку экспорта также можно вызвать непосредственно из диска.

## Поля и валидация

| Поле | Тип | Ограничение |
|---|---|---|
| `name` | string | `STORAGE_NODE_NAME_MAX`, без path separators/control chars |
| `parent_id` | UUID/null | принадлежит владельцу; `null` означает корень |
| `file` | binary | расширение/MIME allowlist; `STORAGE_MAX_FILE_BYTES` |
| `indexed` | boolean | false исключает узел из поиска, не удаляет файл |

Все ограничения приходят от API; имена UI, ошибки, статусы и aria labels — i18n namespaces `storage.*`, `common.*`. Системные файлы отображаются по `name_key`; пользовательские имена узлов остаются данными.

## Состояния

- `loading`, `empty`, `success`, `error`.
- Upload: `queued`, `scanning`, `parsing`, `indexed`, `failed`, `quarantined`.
- `quota_limit`: загрузки заблокированы; чтение, скачивание, экспорт и удаление доступны.
- `export_pending`, `export_ready`, `export_failed`, `export_expired`, `export_link_consumed`; download URL доступен однократно, не сохраняется.
- `system_readonly`: actions edit/delete disabled.
- `rate_limited`.

## Вызываемые эндпоинты

1. `GET /api/v1/storage/tree`
2. `POST /api/v1/storage/nodes`
3. `PATCH /api/v1/storage/nodes/{nodeId}`
4. `DELETE /api/v1/storage/nodes/{nodeId}`
5. `POST /api/v1/storage/documents`
6. `GET /api/v1/storage/documents/{documentId}`
7. `GET /api/v1/storage/documents/{documentId}/download`
8. `PATCH /api/v1/storage/documents/{documentId}/indexing`
9. `GET /api/v1/storage/quota`
10. `POST /api/v1/storage/export`
11. `GET /api/v1/storage/export/{exportId}` — статус.
12. `POST /api/v1/storage/export/{exportId}/download-link` — повторный пароль.
13. `GET /api/v1/storage/export/download/{oneTimeToken}` — одноразовая attachment загрузка.
14. `GET /api/v1/storage/system`
15. `GET /api/v1/storage/system/{fileId}`
16. `GET /api/v1/storage/system/{fileId}/download`

## Адаптивность

Mobile-first; на узком экране дерево превращается в breadcrumb + список детей. Upload доступен через native file picker; приватные ответы и вложения не кэшируются Service Worker/PWA.

## Доступность

Дерево с `tree/treeitem`, aria-expanded/selected, клавиатурное перемещение; upload queue и статусы с aria-live; кнопки с текстовым i18n label, не только иконкой; фокус восстанавливается после удаления.

## Визуал

Использовать только токены `specs/DESIGN.md`; документ пока пуст, новые цветовые/spacing значения не задаются до решения дизайна.

## Реализация FE-05-10-002

На этой странице доступны папки и Markdown-заметки. Дерево открывается по уровням, а путь над списком позволяет вернуться к любой родительской папке. Имя и действие «Открыть» выбираются отдельно от переименования и удаления. Фронтенд получает папки через API хранилища, а заметки через API заметок, поскольку идентификатор узла хранилища отличается от идентификатора заметки.
