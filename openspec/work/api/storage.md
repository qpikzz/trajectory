# API storage — виртуальный диск и документы

## Общие конвенции

`/api/v1`, JSON; upload multipart; ошибки `{"error":{"code","message","fields"}}`, где `message` — i18n key. Auth + CSRF для mutating methods; `user_id` only from session. Чужой ресурс `404`. Private responses `Cache-Control: no-store`.

## GET /api/v1/storage/tree

- Доступ: auth; лимит `RATE_STORAGE_READ`.
- Query: `parent_id` UUID/null; `include_system` boolean default true.
- Для узла заметки `note_id` содержит ID записи для `/api/v1/notes/{note_id}`. Поле `id` по-прежнему идентифицирует узел дерева для операций хранилища.
- Ответ `200`: `{"nodes":[{"id":"uuid","parent_id":null,"kind":"folder|note|document","name":"...","name_key":null,"status":"ready|null","size_bytes":0,"is_system":false,"version":1,"document_id":"uuid|null","tags":[],"subject_ids":[]}],"next_cursor":null}`. `document_id` заполняется для документов. `name` — пользовательское имя; для system node оно отсутствует и возвращается `name_key`. `version` — текущая версия узла для оптимистичного `PATCH`. `tags` — до 20 уникальных строк по 1–32 символа; `subject_ids` — до 20 UUID предметов владельца.
- `/system` добавляется read-only через виртуальные nodes для текущего пользователя.

## GET /api/v1/storage/search

- Поиск доступен только в собственных обычных узлах. По умолчанию ищет во всех папках. С `parent_id` возвращает только непосредственных детей этой папки.
- Query: `q` — подстрока имени, `kind=folder|note|document`, `status=uploaded|scanning|parsing|ready|failed|quarantined`, `sort=name|kind|created_at|status`, `order=asc|desc`.
- `limit` от 1 до 100, по умолчанию 50. Для следующей страницы передать `next_cursor` как `cursor` с прежними фильтрами и сортировкой. При равных значениях порядок определяется ID узла. Если опорная запись больше недоступна с текущими фильтрами, начать просмотр заново.
- Ответ содержит `nodes` с полями дерева и `created_at`, а также `next_cursor`. Виртуальная папка системных файлов в поиск не входит.

## POST /api/v1/storage/nodes

- Auth + CSRF; лимит `RATE_STORAGE_WRITE`.
- Body: `kind=folder`, `name` up to `STORAGE_NODE_NAME_MAX`, `parent_id` UUID/null.
- Response `201`: node summary с полем `version`.
- Ошибки: `422 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 SYSTEM_NODE_READONLY`, `429 RATE_LIMITED`.

## PATCH /api/v1/storage/nodes/{node_id}

- Переименование/перемещение и метаданные; auth + CSRF.
- Body: `name?`, `parent_id?`, `tags?`, `subject_ids?`, `version`. `parent_id` не передаётся (`undefined`) при изменении только метаданных; `null` означает корень.
- `tags`: до 20 уникальных строк, пробелы обрезаются, пустые и длиной >32 отклоняются. `subject_ids`: до 20 UUID; каждый предмет должен принадлежать владельцу, иначе `422 VALIDATION_ERROR`.
- Response `200`: node summary с `tags` и `subject_ids`.
- Ошибки: `404 NOT_FOUND`, `409 STORAGE_VERSION_CONFLICT`, `409 STORAGE_CYCLE`, `409 SYSTEM_NODE_READONLY`, `422 VALIDATION_ERROR`.

## DELETE /api/v1/storage/nodes/{node_id}

- Auth + CSRF; каскадное удаление деревом.
- Response `202`: `{"deletion_id":"uuid","status":"queued"}`.
- Ошибки: `404 NOT_FOUND`, `409 SYSTEM_NODE_READONLY`, `409 STORAGE_CYCLE` при цикле в удаляемом поддереве, `429 RATE_LIMITED`.

## POST /api/v1/storage/documents

- Auth + CSRF; лимиты `RATE_STORAGE_UPLOAD`, `STORAGE_MAX_FILE_BYTES`.
- Multipart: `file` (PDF, DOCX или Markdown), `document_type=plan|rpd|textbook|schedule_image|other`, `parent_id?`, `indexed?` (в BE-08-10-003 допускается только `false`). Файлы изображений относятся к отдельному сценарию.
- Заголовок `X-Document-Size` содержит точный размер файла в байтах. Обязателен `Content-Length` всего multipart-запроса. Фактический размер файла должен совпасть с заявленным.
- Response `202`: `{"document_id":"uuid","node_id":"uuid","status":"uploaded","size_bytes":0}`.
- Atomic quota reservation precedes accepting bytes; path is never supplied by client.
- Ошибки: `408 UPLOAD_TIMEOUT`, `409 UPLOAD_EXPIRED`, `411 LENGTH_REQUIRED`, `413 FILE_TOO_LARGE`, `413 QUOTA_EXCEEDED`, `415 FILE_TYPE_FORBIDDEN`, `422 VALIDATION_ERROR`, `404 NOT_FOUND`, `429 RATE_LIMITED`.

## GET /api/v1/storage/documents/{document_id}

- Auth; response metadata only: `id`, `node_id`, `name`, `document_type`, `size_bytes`, `status`, `indexed`, `failure_code`, timestamps. Статусы обработки `uploaded`, `scanning`, `parsing`, `ready`, `failed`, `quarantined`. Terminal parse failure reports `failure_code=DOCUMENT_PROCESSING_FAILED`; quarantines expose `DOCUMENT_QUARANTINED`.
- Errors: `404 NOT_FOUND`.

## GET /api/v1/storage/documents/{document_id}/download

- Auth; streams original as attachment, `X-Content-Type-Options: nosniff`, never inline.
- Доступно для `ready`. Ошибки `404 NOT_FOUND`, `409 DOCUMENT_QUARANTINED`, `409 DOCUMENT_NOT_READY`.

## PATCH /api/v1/storage/documents/{document_id}/indexing

- Auth + CSRF; body `{"indexed":boolean}`.
- Response `200`: `{indexed,indexing_state}`, состояние `lexical_ready|disabled`. Индекс включается для `ready`. Выключение удаляет фрагменты этого документа в той же транзакции.
- Errors: `404 NOT_FOUND`, `409 DOCUMENT_NOT_READY`, `409 STORAGE_READ_ONLY`, `429 RATE_LIMITED`.

## GET /api/v1/storage/documents/{document_id}/chunks

- Auth, только владелец, только сохранённый индекс документа в статусе `ready`. Для исключённого документа список пуст, для чужого или удалённого — `404`.
- Query: `after` — последний просмотренный порядковый номер, `limit` — 1–100. Ответ `{chunks,next_cursor}`. Фрагмент содержит `id,document_id,ordinal,content,tainted`. Загруженный текст остаётся недоверенным.

## GET /api/v1/storage/quota

- Auth; response `plan`, `limit_bytes`, `used_bytes`, `reserved_bytes`, `upload_allowed`.
- Plans `free|plus|pro`; effective limits in bytes are 104857600, 314572800, 2147483648 respectively (100 MiB, 300 MiB, 2 GiB; stub, analyst-controlled).
- После понижения тарифа выше квоты работают чтение и удаление. Новые загрузки возвращают `413 QUOTA_EXCEEDED`, изменения узлов и заметок возвращают `409 STORAGE_READ_ONLY`. Тариф повторно проверяется при сохранении зарезервированной загрузки.

## GET /api/v1/storage/system

- Auth; response list of virtual system files `id`, `file_name`, `kind`, `name_key`, `version`, `locale`, `updated_at`. `student-type.md` has `file_name="student-type.md"` and localized display key; no physical paths. Listing contains only the session owner's files.
- Ответ обёрнут в `{files}`, язык определяется по `Accept-Language`. Виртуальная папка дерева возвращает те же файлы с `system_file_id`. Переименование, перемещение и удаление системных файлов возвращают `409 SYSTEM_NODE_READONLY`.

## GET /api/v1/storage/system/{file_id}

- Auth owner only; response `{id,file_name,kind,version,content,locale,updated_at}` with `Cache-Control: no-store`; no physical paths.
- `content` is read-only and sanitized for the UI renderer.
- Owner may read/download `/system/student-type.md`; access remains through opaque file ID and owner scope, not a filesystem path. The file body is a localized soft-description and is not included in profile DTOs.
- Errors: `404 NOT_FOUND`.

## GET /api/v1/storage/system/{file_id}/download

- Auth owner only; attachment + nosniff. System files are read-only.
- Errors: `404 NOT_FOUND`.

## POST /api/v1/storage/export

- Auth + CSRF; one job per user per hour (`STORAGE_EXPORT_RATE_PER_HOUR=1`); response `202 {"export_id":"uuid","status":"queued"}`.
- ZIP contains `/notes/**/*.md` preserving folders, downloadable original `/documents`, `chats.json`, `profile.json`, `plan.json`, `achievements.json`, and `/system/*.md`.
- `metadata.json` содержит коды пропуска документов. Пока данные достижений отсутствуют, `achievements.json` содержит пустой массив. Имена в архиве формируются сервером с сохранением вложенности.
- No API keys, DEK/ciphertext, password hashes, session tokens, embeddings or raw chunks. Quarantined/non-downloadable documents are excluded and reported by safe reason code; no partial ZIP is marked ready.
- Archive size is limited by `STORAGE_EXPORT_MAX_BYTES` and plan-specific export maximum; TTL is `STORAGE_EXPORT_TTL`.
- Задачу обрабатывает фоновый цикл API. Он повторно забирает незавершённое задание после истечения аренды обработки. Только полностью сформированный ZIP переводит задачу в `ready`. Превышение лимита даёт `failed` с `failure_code=EXPORT_TOO_LARGE`.
- Errors: `429 RATE_LIMITED`, `413 EXPORT_TOO_LARGE`, `404 NOT_FOUND`.

## GET /api/v1/storage/export/{export_id}

- Auth; status only: `{export_id,status,size_bytes,created_at,expires_at,failure_code}`. Owner only.
- Errors: `404 NOT_FOUND`, `409 EXPORT_NOT_READY`, `410 EXPORT_EXPIRED`.

## POST /api/v1/storage/export/{export_id}/download-link

- Auth + CSRF; requires `current_password` re-entry and `RATE_EXPORT_LINK`.
- Returns `200 {"download_url":"/api/v1/storage/export/download/{one_time_token}","expires_at":"..."}`; TTL exactly 24h; token is random, stored hash-only and consumed atomically on download start.
- A new link requires a new password entry; download token/URL never appears in logs, analytics or persistent browser storage.
- Новая ссылка отзывает прежнюю. Архив хранится как минимум до истечения выданной ссылки.
- Errors: `404 NOT_FOUND`, `409 EXPORT_NOT_READY`, `410 EXPORT_EXPIRED`, `403 REAUTH_REQUIRED`, `429 RATE_LIMITED`.

## GET /api/v1/storage/export/download/{one_time_token}

- Access: possession of one-time token; no session cookie required after authenticated issuance.
- Streams ZIP as attachment with `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`; no inline rendering or redirects.
- Token is single-use; token consumption is atomic. Errors: `404 NOT_FOUND`, `410 EXPORT_LINK_EXPIRED`, `409 EXPORT_LINK_USED`.
- Для этого префикса отключены журналы запросов в Uvicorn и nginx фронтенда. Внешний reverse proxy при деплое должен отключать access log и подавлять request URI в error log для `/api/v1/storage/export/download/`.

## Error codes

`NOT_FOUND(404)`, `VALIDATION_ERROR(422)`, `FILE_TOO_LARGE(413)`, `QUOTA_EXCEEDED(413)`, `FILE_TYPE_FORBIDDEN(415)`, `DOCUMENT_QUARANTINED(409)`, `DOCUMENT_NOT_READY(409)`, `DOCUMENT_PROCESSING_FAILED` (terminal status code in metadata), `SYSTEM_NODE_READONLY(409)`, `STORAGE_CYCLE(409)`, `STORAGE_VERSION_CONFLICT(409)`, `EXPORT_TOO_LARGE(413)`, `EXPORT_NOT_READY(409)`, `EXPORT_EXPIRED(410)`, `EXPORT_LINK_EXPIRED(410)`, `EXPORT_LINK_USED(409)`, `REAUTH_REQUIRED(403)`, `RATE_LIMITED(429)`.

## Лимиты

`RATE_STORAGE_READ`, `RATE_STORAGE_WRITE`, `RATE_STORAGE_UPLOAD`, `RATE_EXPORT_LINK`, `STORAGE_EXPORT_RATE_PER_HOUR=1`, `STORAGE_EXPORT_LINK_TTL_HOURS=24`, `STORAGE_MAX_FILE_BYTES`, `STORAGE_NODE_NAME_MAX`, `STORAGE_MAX_DEPTH`, `STORAGE_NODE_COUNT_MAX`, `STORAGE_MAX_IMAGE_BYTES`, `STORAGE_ARCHIVE_MAX_FILES`, `STORAGE_MAX_UNPACKED_BYTES`, `STORAGE_MAX_COMPRESSION_RATIO`, `DOCUMENT_PARSE_TIMEOUT_SECONDS`, `DOCUMENT_PARSE_MEMORY_MB`, `DOCUMENT_PARSE_CPU_SECONDS`, `STORAGE_EXPORT_MAX_BYTES`, `STORAGE_EXPORT_TTL`, `STORAGE_EXPORT_FORMAT`, and quota values are configuration; see study-base and billing.

## Трассировка

`study-base.md`; `curriculum-upload.md`; `CRITERIA.md` MVP-02, MVP-09, MVP-11.
