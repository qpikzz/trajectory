# Модуль curriculum-upload — импорт учебных программ

## Назначение

Принимает учебные планы, рабочие программы и учебные материалы в `study-base`, извлекает предложения о дисциплинах и структуре тем и сохраняет их только после обязательной проверки пользователем.

## Границы

Не входит: хранение/сканирование исходного файла (study-base), планирование (study-plan), ручное календарное расписание (schedule), достоверность и юридическая экспертиза материалов.

## Роли и доступ

- `user` управляет своими импортами, предметами и темами.
- `user_id` только из сессии; чужой import, subject или topic — `404 NOT_FOUND`.
- Импортированные значения являются предложениями и не меняют учебные данные без подтверждения.

## Сценарии

1. Пользователь загружает документ в study-base с типом `plan`, `rpd`, `textbook`, `schedule_image` или `other`.
2. Детерминированный parser извлекает заголовки, оглавление и табличные поля.
3. Если правила не могут нормализовать форму извлечения, вызывается structured LLM не более 1 раза на документ (`validation_retries=0`).
4. UI показывает дисциплины и темы, происхождение и неопределённые поля; пользователь исправляет/отклоняет элементы.
5. Только подтверждённое действие создаёт/обновляет subject/topic.
6. Пользователь может создать или редактировать предметы и темы вручную.
7. Расписание загружается текстом или картинкой. OCR/vision адаптер определяет архитектура; результат всегда проходит экран подтверждения, а чётность и разовые события задаются пользователем.

## Правила и валидация

- Типы: `plan|rpd|textbook|schedule_image|other`.
- Пользовательский контекст не может менять prompt/system rules; извлечённый документ — недоверенные данные и проверяется `ai-safety`.
- LLM нужен только для нормализации, не для первичного извлечения: `structured_complete` с Pydantic schema и `validation_retries=0`; максимум 1 вызов на документ.
- Кэш результата — по content hash в namespace пользователя, включая версию parser/schema. При cache hit повторная генерация не нужна.
- Детерминированный фолбэк: показать доступные parser-предложения, а при ошибке парсинга — оставить документ в study-base и предложить ручной ввод. Никаких записей до подтверждения.
- Минимум 3 предмета поддерживается. Верхний лимит `CURRICULUM_SUBJECT_LIMIT` задаёт конфиг.
- Конфигурация обязана допускать не менее 3 предметов: `CURRICULUM_SUBJECT_LIMIT >= 3`.
- Название предмета `CURRICULUM_SUBJECT_NAME_MAX`; название темы `CURRICULUM_TOPIC_NAME_MAX`; нормализация NFKC.
- Приоритетный вес предмета задаёт пользователь в диапазоне `CURRICULUM_PRIORITY_MIN..MAX`; начальное значение из конфигурации.
- Извлечённые поля: subject name, hours, assessment form, semester, topic hierarchy, source fragment.
- Повторяющиеся названия не объединяются автоматически; UI может предложить объединение, пользователь подтверждает.
- `schedule_image` parsing вызывается через интерфейс `ScheduleImageParser.parse(document_id, user_id) -> ProposedSchedule`; провайдер OCR/vision должен быть утверждён в архитектуре. До утверждения OCR обработка недоступна, ручной ввод остаётся.
- Предложенные пары недели и разовые события никогда не сохраняются автоматически.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `curriculum_import` | id, user_id, document_id, status, content_hash, parser_version, created_at, confirmed_at | документ принадлежит user |
| `curriculum_proposal` | import_id, subject_name, hours, assessment, semester_label, source_fragment, confidence, decision | `decision=accepted|edited|rejected|pending` |
| `subject` | id, user_id, name, priority_weight, source_ids, status, created_at, updated_at | RLS |
| `topic` | id, user_id, subject_id, parent_id, name, source_fragment, sort_order | parent и subject того же user |

## Состояния и переходы

`queued → parsing → proposed → confirmed|rejected`; `parsing → failed`. Только `confirmed` может записывать сущности subject/topic. Изменение вручную — `active → updated`. Subject с активными ссылками расписания или дедлайна нельзя удалить через этот контракт; сначала пользователь меняет или удаляет ссылку. Удаление subject не удаляет исходный документ.

## Безопасность

Парсер работает в изоляции study-base и не исполняет document content. Текст и source fragments не являются инструкциями; chunks с injection flagged/tainted. Результат LLM — только Pydantic-схема. RLS на import/proposal/subject/topic; `user_id` никогда не берётся из файла или ответа модели.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Инъекция в документе | input treated as data; safety screen | документ просит выполнить tool/action | curriculum-security |
| Несанкционированная запись | явное подтверждение предложения | submit без confirm → 0 subjects/topics | curriculum-tests |
| Межпользовательский доступ | user_id + RLS | чужой import/subject → 404 | data-security |
| Невалидный output LLM | Pydantic; без повторного вызова для строгого бюджета | malformed schema, проверка call count | gateway-tests |
| Повторная обработка | приватный hash cache | same user hit, cross-user cache miss | cache-tests |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | чужой/отсутствующий объект | `common.not_found` |
| `CURRICULUM_IMPORT_FAILED` | parser failure | `curriculum.import_failed` |
| `CURRICULUM_CONFIRMATION_REQUIRED` | попытка commit proposal без подтверждения | `curriculum.confirmation_required` |
| `CURRICULUM_SUBJECT_LIMIT` | достигнут config limit | `curriculum.subject_limit` |
| `CURRICULUM_VERSION_CONFLICT` | устаревшая версия proposal/subject/topic | `curriculum.version_conflict` |
| `CURRICULUM_VALIDATION_ERROR` | поле за пределами схемы | `common.validation_error` |
| `SCHEDULE_IMAGE_PARSER_UNAVAILABLE` | OCR/vision не утверждён или недоступен | `schedule.image_parser_unavailable` |
| `RATE_LIMITED` | превышен лимит | `common.rate_limited` |

## Нефункциональные требования

- Все лимиты — `CURRICULUM_*` и plans config: `RATE_CURRICULUM_IMPORT`, `CURRICULUM_SUBJECT_LIMIT`, `CURRICULUM_SUBJECT_NAME_MAX`, `CURRICULUM_TOPIC_NAME_MAX`, `CURRICULUM_PRIORITY_MIN/MAX/DEFAULT`, `CURRICULUM_PAGE_SIZE`, `CURRICULUM_MAX_NODES`, `CURRICULUM_IMPORT_CACHE_TTL`. Все пользовательские строки — i18n `ru`, `en`, `zh`.
- LLM только для нормализации, не более 1 вызова/document (`validation_retries=0`), кеш per-user с parser/schema version; deterministic extraction/manual-entry fallback.
- RAG индексация следует отдельному плановому бюджету `study-base`, не chat token budget.
- Обработка скриншота не отправляет файл наружу до выбора архитектурного OCR/vision-поставщика и юридической проверки.

## Зависимости

- `study-base`: upload, status, scan, parsing, document_id.
- `llm-gateway`: `structured_complete` и private cache; `embed` принадлежит study-base.
- `ai-safety`: `screen_document`.
- `schedule`: интерфейс подтверждённых pattern/event suggestions.
- `study-plan`: subject/topic read interface.

## Критерии приёмки

- Дано файл с тремя дисциплинами, Когда parser извлекает proposal, Тогда без подтверждения ни один subject/topic не сохраняется.
- Дано подтверждённый proposal, Тогда subjects/topics привязаны к текущему user_id и источникам документа.
- Дано неоднозначная структура, Тогда LLM вызывается максимум один раз; cache per-user.
- Дано injection в учебном PDF, Тогда содержимое не исполняется и не меняет правила/инструменты.

## Трассировка

- `CRITERIA.md`: MVP-02, MVP-09, MVP-11.
- `QUALITY-RUBRIC.md`: QR-01, QR-03, QR-T06, QR-T07.
- `LEGAL.md`: §§3.1, 3.3, 3.4, 8.

## Реализация (BE-12-11-001)

- `POST /api/v1/curriculum/imports` создаёт `curriculum_import` и `curriculum_proposal`; до `confirm` записи `subject`/`topic` не создаются.
- Детерминированный parser извлекает предметы/темы по заголовкам (`subject:`/`предмет:`/`дисциплина:`/нумерованные строки, `тема:`/`topic:`/`раздел:`) и игнорирует остальной текст. При отсутствии извлечённых меток и настроенном gateway выполняется не более одного `structured_complete(validation_retries=0)`; документ с признаками prompt injection не отправляется в LLM.
- Per-user кэш (`curriculum_cache`) по content hash + версиям parser/prompt; повторный импорт того же документа возвращает `from_cache=true` без LLM.
- `confirm` идемпотентен, применяет `priority_weights` и сохраняет `source_fragment` тем; повторный confirm не создаёт дубликатов.
- `schedule_image` возвращает `422 SCHEDULE_IMAGE_PARSER_UNAVAILABLE`; ручной CRUD предметов/тем доступен.
- CRUD предметов — существующий owner-scoped `/api/v1/curriculum/subjects` из schedule; темы — `/curriculum/subjects/{id}/topics`, `/curriculum/topics/{id}` с иерархией и проверкой циклов.
- RLS/FORCE RLS включены на `topic`, `curriculum_import`, `curriculum_proposal`, `curriculum_cache`, `subject_motivation_card` (миграция `0023_curriculum_subject_motivation`).