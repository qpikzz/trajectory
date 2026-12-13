# Модуль study-base — виртуальная файловая система пользователя

## Назначение

Предоставляет пользователю единое хранилище файлов в виде виртуального диска. Дерево папок и узлов реализуется в MVP; содержимое и метаданные хранятся в PostgreSQL и на томе сервера.

## Границы

Не входит: извлечение учебной структуры (curriculum-upload), редактирование заметок (notes), планирование (schedule), конкретный поставщик OCR/антивируса и инфраструктурная конфигурация.

## Роли и доступ

- `user`: доступ только к своим папкам, документам и системным узлам.
- `admin`: не получает доступ к контенту пользователя по обычным маршрутам.
- `user_id` извлекается только из сессии. Чужой или отсутствующий узел отвечает `404 NOT_FOUND`.
- `/system` — виртуальная read-only папка владельца; не является реальным путём файловой системы и не принимает запись/удаление.

## Сценарии

1. Создать папку/узел в дереве пользователя.
2. Загрузить разрешённый документ; записать его под случайным UUID-именем.
3. Выполнить проверку, изолированный парсинг и индексацию; пользователь видит статус и причину безопасного отказа.
4. Исключить узел из поиска и RAG, не удаляя оригинал.
5. Скачать оригинал только через авторизованный обработчик.
6. Удалить узел и каскадно удалить файл, чанки и эмбеддинги.
7. Понижение тарифа при превышении квоты блокирует новые загрузки, но не чтение или удаление.
8. В разделе «Мои данные» прочитать и скачать системные сведения: краткое описание, мягко сформулированный тип студента из `/system/student-type.md`, персонализацию и снимки планов. Файл принадлежит владельцу и не передаётся в профильные или публичные API.
9. Запустить асинхронный экспорт в ZIP; после повторного ввода пароля получить одноразовую ссылку, доступную не более 24 часов.

## Правила и валидация

### Узлы и файлы

- Виды узла: `folder`, `note`, `document`.
- Разрешённые документы: `.pdf`, `.docx`, `.md`, `.txt`, изображения для скриншотов расписания; точные MIME и расширения задаёт allowlist конфигурации.
- Имя оригинала очищается и хранится только как метаданные; оно никогда не используется для построения пути.
- Имя объекта на томе — случайный UUID, генерируемый сервером. Ввод пользователя не конкатенируется с путём.
- Максимальный размер `STORAGE_MAX_FILE_BYTES` — параметр конфигурации; при превышении `413 FILE_TOO_LARGE`.
- Квоты по планам — стартовые значения, заглушка, задаёт аналитик:

| План | Хранилище |
|---|---:|
| `free` | 100 MiB (104,857,600 bytes) |
| `plus` | 300 MiB (314,572,800 bytes) |
| `pro` | 2 GiB (2,147,483,648 bytes) |

- Проверка и резервирование квоты транзакционные. Учитывается фактический размер файла; конкурентные загрузки не могут превысить квоту.
- При уменьшении квоты ниже использования новые загрузки блокируются; чтение, экспорт и удаление доступны.
- Конфигурационные лимиты: `STORAGE_MAX_FILE_BYTES`, `STORAGE_NODE_NAME_MAX`, `STORAGE_MAX_DEPTH`, `STORAGE_NODE_COUNT_MAX`, `STORAGE_MAX_IMAGE_BYTES`, `STORAGE_ARCHIVE_MAX_FILES`, `STORAGE_MAX_UNPACKED_BYTES`, `STORAGE_MAX_COMPRESSION_RATIO`, `DOCUMENT_PARSE_TIMEOUT_SECONDS`, `DOCUMENT_PARSE_MEMORY_MB`, `DOCUMENT_PARSE_CPU_SECONDS`.

### Проверки и обработка

Переходы документа при загрузке: `uploaded → scanning → parsing → ready`; альтернативы `failed`, `quarantined`. Статус `ready` означает, что текст извлечён и оригинал доступен владельцу. Индексация следует отдельным этапом.

- Проверяются сигнатура, расширение и соответствие MIME; отклоняются зашифрованные PDF, PDF с JavaScript или Launch action, DOCX с макросами, исполняемые вложения и zip-bombs.
- Распаковка архивных контейнеров ограничена количеством файлов, суммарным распакованным размером, коэффициентом сжатия, временем и памятью.
- Парсер запускается в изолированном worker без сетевого доступа и с ограничениями времени/памяти. Лимиты — конфигурация.
- Антивирус выполняется только если архитектура и инфраструктура явно разрешают его; неизвестный/недоступный scanner не считается успешной проверкой и не снимает quarantine.
- Внешние файлы выдаются только авторизованным обработчиком с `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, без inline.
- Парсер никогда не исполняет содержимое документа.

### Индексация

- Chunking: `STORAGE_CHUNK_TARGET_TOKENS`, `STORAGE_CHUNK_OVERLAP_TOKENS`; параметры конфигурации.
- Эмбеддинги вызываются только `llm-gateway.embed`; бюджет индексации отдельный и плановый (`INDEXING_BUDGET_*`), не расходует суточный чат-лимит.
- Кэш эмбеддинга использует namespace владельца; общий кэш персональный контент не содержит.
- RAG всегда фильтрует `user_id` в запросе репозитория и PostgreSQL RLS.
- Пользователь может исключить конкретный узел из индекса; дерево остаётся доступным.
- Агенту доступны извлечённые данные всех индексируемых файлов пользователя через RAG; исключённые, quarantined и неразобранные документы автоматически в контекст не попадают. Tainted-фрагменты передаются как недоверенные данные и обрабатываются по правилам `ai-safety`.
- При недоступности embeddings детерминированный поиск по имени/извлечённому тексту остаётся доступен, если parsing завершён.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `storage_node` | id, user_id, parent_id, kind, display_name, tags, subject_ids, version, created_at, updated_at, deleted_at | parent принадлежит тому же user; `/system` виртуален; `version` используется для оптимистичного `PATCH`; `tags` — до 20 строк, `subject_ids` — до 20 UUID предметов владельца |
| `stored_document` | node_id, user_id, document_type, random_object_id, original_name_clean, media_type, size_bytes, checksum, status, indexed, created_at | document_type `plan|rpd|textbook|schedule_image|other`; уникальный случайный объект; без пользовательского пути |
| `document_scan` | document_id, scanner, verdict, reason_code, created_at | никаких сырых payload в логе |
| `document_chunk` | id, document_id, user_id, ordinal, content, tainted, embedding_ref | RLS по user_id |
| `storage_quota` | user_id, plan, limit_bytes, used_bytes, reserved_bytes, version | атомарное обновление |
| `system_file` | id, user_id, file_name, kind, content_key, version, content, locale, updated_at | виртуальный read-only файл; RLS по user_id; запись/обновление только через system-file service, чтение владельцу |
| `storage_export` | id, user_id, status, format, size_bytes, created_at, expires_at, completed_at, failure_code | owner-scoped; одно создание в час; архив и ссылка удаляются после TTL |
| `storage_export_link` | token_hash, export_id, user_id, issued_at, expires_at, consumed_at | одноразовая, token хранится только как hash; привязана к владельцу и одному export |

Удаление `storage_node` удаляет дочерние узлы, исходник, chunks и embeddings; операция транзакционно помечает storage deletion job, физическое удаление — повторяемый worker.

### Экспорт

- ZIP-структура: `notes/` с Markdown-файлами и исходными папками; `documents/` с оригиналами доступных к выдаче документов; `chats.json` с user-owned conversation history; `profile.json` с account email/username/display name, визуальными и locale settings; `plan.json` с планом, расписанием и дедлайнами; `achievements.json`; `system/*.md`.
- Архив не содержит API-ключей, DEK/ciphertext, password hash, сессионных секретов, внутренних embeddings или raw chunks. Quarantined/непрошедшие проверку документы не экспортируются; в metadata summary указывается пропуск только по безопасному reason code.
- Создание асинхронное, одна заявка в час (`STORAGE_EXPORT_RATE_PER_HOUR=1`); суммарный размер ограничен `STORAGE_EXPORT_MAX_BYTES` и лимитом тарифа. Превышение даёт явный failed job, успешный ZIP не формируется частично.
- Для скачивания пользователь повторно вводит пароль; пароль не сохраняется. Ссылка выдаётся на 24 часа (`STORAGE_EXPORT_LINK_TTL_HOURS=24`), одна успешная попытка скачивания, token random и хранится hash-only.
- Download endpoint не требует cookie после выдачи one-time token, но атомарно связывает его только с владельцем/export, потребляет при старте передачи, не делает redirect, пишет `Content-Disposition: attachment`, `nosniff`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`. Token и URL исключены из access logs/analytics.
- ZIP формируется с серверными именами/ID, без пользовательского пути; размер/время/память ограничены, архив не загружает и не исполняет включённые файлы.

## Состояния и переходы

Документ: `uploaded → scanning → parsing → ready|failed|quarantined`. `quarantined` можно освободить только успешной повторной проверкой или административным безопасным процессом; выдача/индексация запрещены. До включения индексации API возвращает `indexed=false`. В дальнейшем исключение из индекса задаёт `indexed=false` без изменения статуса обработки оригинала.

## Безопасность

- RLS обязательна для `storage_node`, `stored_document`, `document_chunk` и всех связанных данных; запрос без user context возвращает 0 строк.
- API принимает только ID, никогда путь. Канонизация любых виртуальных имён отклоняет `..`, абсолютные пути, null bytes и Unicode separator/confusable обходы.
- Загруженный текст считается недоверенным и проходит правила `ai-safety`; tainted chunks маркируются для `agent-tools`.
- Содержимое системных узлов доступно владельцу и его агенту через ID, физические пути и произвольная запись запрещены.
- `system_file` создаётся доменными владельцами данных через `upsert_system_file(user_id, file_name, content_key, locale, version)`; выдача выполняется только владельцу. Для `student-type.md` передаются soft-description i18n key и locale, а не поля типа в профиле.
- Файловые ссылки нельзя публиковать или кэшировать между пользователями.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| IDOR по узлам/файлам | session user_id, RLS | запрос узла пользователя A от B → 404 | storage-security |
| Path traversal | ID-only API и серверный UUID | `../`, абсолютный путь, null-byte, Unicode confusables | storage-security |
| Вредоносный файл | signature/type checks, quarantine, изолированный parser | EICAR, PDF JS/Launch, DOCX macros, zip bomb | upload-security |
| Гонка квоты | транзакционный reserve | параллельные загрузки суммарно выше остатка | storage-concurrency |
| RAG утечка | repository filter + RLS | два пользователя, уникальные canary markers | rag-isolation |
| Небезопасная выдача | attachment, nosniff, auth | заголовки и cross-user download | api-security |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | отсутствующий или чужой узел | `storage.not_found` |
| `VALIDATION_ERROR` | невалидное имя/тип/родитель | `common.validation_error` |
| `FILE_TOO_LARGE` | превышен максимальный размер | `storage.file_too_large` |
| `QUOTA_EXCEEDED` | не хватает места/квота снижена | `storage.quota_exceeded` |
| `FILE_TYPE_FORBIDDEN` | расширение/сигнатура не разрешены | `storage.file_type_forbidden` |
| `DOCUMENT_QUARANTINED` | файл изолирован scanner/parser | `storage.document_quarantined` |
| `DOCUMENT_PROCESSING_FAILED` | парсинг не удался | `storage.processing_failed` |
| `SYSTEM_NODE_READONLY` | попытка изменения `/system` | `storage.system_readonly` |
| `STORAGE_VERSION_CONFLICT` | устаревшая версия перемещаемого узла | `storage.version_conflict` |
| `STORAGE_CYCLE` | перемещение папки внутрь потомка | `storage.invalid_move` |
| `EXPORT_TOO_LARGE` | экспорт превышает параметр размера | `storage.export_too_large` |
| `EXPORT_NOT_READY` | экспорт ещё формируется | `storage.export_not_ready` |
| `EXPORT_EXPIRED` | ссылка экспорта истекла | `storage.export_expired` |
| `RATE_LIMITED` | превышена частота | `common.rate_limited` |

## Нефункциональные требования

- Все параметры перечислены конфигом: `STORAGE_PLAN_FREE_BYTES`, `STORAGE_PLAN_PLUS_BYTES`, `STORAGE_PLAN_PRO_BYTES`, `STORAGE_MAX_FILE_BYTES`, `STORAGE_NODE_NAME_MAX`, `STORAGE_MAX_DEPTH`, `STORAGE_NODE_COUNT_MAX`, `STORAGE_MAX_IMAGE_BYTES`, `STORAGE_ARCHIVE_MAX_FILES`, `STORAGE_MAX_UNPACKED_BYTES`, `STORAGE_MAX_COMPRESSION_RATIO`, `DOCUMENT_PARSE_TIMEOUT_SECONDS`, `DOCUMENT_PARSE_MEMORY_MB`, `DOCUMENT_PARSE_CPU_SECONDS`, `STORAGE_EXPORT_MAX_BYTES`, `STORAGE_EXPORT_TTL`, `STORAGE_EXPORT_LINK_TTL_HOURS`, `STORAGE_EXPORT_RATE_PER_HOUR`, `STORAGE_EXPORT_FORMAT`, `RATE_STORAGE_READ`, `RATE_STORAGE_WRITE`, `RATE_STORAGE_UPLOAD`, `STORAGE_CHUNK_TARGET_TOKENS`, `STORAGE_CHUNK_OVERLAP_TOKENS`, `INDEXING_BUDGET_FREE`, `INDEXING_BUDGET_PLUS`, `INDEXING_BUDGET_PRO`, `INDEXING_CONCURRENCY`. Export link TTL — 24 часа, rate — 1/час. Квоты: free 100 MiB, plus 300 MiB, pro 2 GiB — заглушка, задаёт аналитик. Все прочие числовые значения задаёт аналитик через конфиг.
- Файлы не включаются в резервный общий кэш приложения.
- Удаление и квотный reserve атомарны на уровне БД; внешнее object deletion идемпотентно.
- LLM: embeddings вызываются только при индексации; ограничение бюджета по плану, namespace owner, deterministic lexical-search fallback.

## Зависимости

- `auth`: session user_id и plan.
- `llm-gateway`: `embed(user_id, text, purpose="indexing")`.
- `ai-safety`: `screen_document`, маркировка tainted.
- `agent-tools`: чтение/поиск через ID и tainted-ограничения.
- `goals-onboarding`: вызывает `upsert_system_file(...)` только после успешной классификации; `study-base` не читает анкеты и типы.
- Архитектурный документ: допустимость scanner, object storage, worker и OCR provider.

## Критерии приёмки

- Дано документ пользователя A, Когда пользователь B читает, скачивает или удаляет его ID, Тогда все ответы одинаковы `404 NOT_FOUND`.
- Дано загрузки с общим размером выше остатка, Когда они идут параллельно, Тогда committed bytes не превышают квоту.
- Дано файл с запрещённой сигнатурой/структурой, Когда он проверяется, Тогда статус `quarantined` или отказ, без парсинга и выдачи.
- Дано пользовательский файл, Когда он скачивается, Тогда ответ attachment + nosniff и не inline.
- Дано приложение без RLS user context, Когда запрашиваются storage rows, Тогда возвращено 0 строк.
- Дано классификация типа студента завершена, Когда владелец открывает `Мои данные`, Тогда он читает/выгружает мягкое описание из `/system/student-type.md`, а профильные и публичные profile DTO его не содержат.

## Трассировка

- `CRITERIA.md`: MVP-02, MVP-09, MVP-11.
- `LEGAL.md`: §§3.1, 3.3, 3.4, 8 (персональные данные, локализация, защита и пользовательские материалы).
