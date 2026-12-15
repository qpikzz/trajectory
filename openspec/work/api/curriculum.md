# API curriculum — предметы, темы и импорт

## Общие конвенции

`/api/v1`, JSON; auth + CSRF для mutations; `user_id` только из сессии; RLS; чужие ресурсы — `404 NOT_FOUND`; единый error envelope. Загрузка файла — через storage API. Текст документа считается недоверенными данными: parser извлекает только метки заголовков, LLM (если включён) получает документ как поле данных и не исполняет его инструкции.

## Импорт

### POST /api/v1/curriculum/imports

- Auth + CSRF; лимит `RATE_CURRICULUM_IMPORT`.
- Body `{document_id:UUID, type:plan|rpd|textbook|schedule_image|other}`.
- Документ должен принадлежать пользователю и иметь статус `ready`.
- Ответ `202`: `{import_id, status:"proposed"|"failed", from_cache:bool}`.
- `from_cache=true` — результаты взяты из per-user кэша; LLM повторно не вызывается.
- Для `type=schedule_image` без утверждённого OCR возвращается `422 SCHEDULE_IMAGE_PARSER_UNAVAILABLE`; ручной CRUD предметов/тем остаётся доступен.
- Ошибки: `404 NOT_FOUND`, `409 DOCUMENT_NOT_READY`, `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

### GET /api/v1/curriculum/imports/{import_id}

- Auth; `404` для чужого/отсутствующего импорта.
- Ответ: `{import_id,status,parser_version,from_cache,failure_code,proposals}`.
- Proposal: `{proposal_id,subject_name,hours,assessment,semester_label,source_fragment,source_fragment_ids,confidence,priority_weight,decision,version,topics:[{name,source_fragment}]}`.
- GET ничего не создаёт.

### PATCH /api/v1/curriculum/imports/{import_id}/proposal

- Auth + CSRF; body `{proposal_id, subject_name?, decision?, priority_weight?, topics?}`; `If-Match` версии proposal.
- Ответ `200`: обновлённый proposal.
- Ошибки `404 NOT_FOUND`, `409 CURRICULUM_VERSION_CONFLICT`, `422 CURRICULUM_VALIDATION_ERROR`.

### POST /api/v1/curriculum/imports/{import_id}/confirm

- Auth + CSRF; body `{accepted_proposal_ids:[UUID], rejected_proposal_ids:[UUID], priority_weights:{proposal_id:number}}`.
- Все неразрешённые proposals должны быть явно приняты или отклонены.
- Только этот endpoint создаёт subject/topic; выполняется в транзакции.
- Повторный confirm не создаёт дубликатов и возвращает `already_confirmed=true`.
- Ответ `201`: `{subjects:[{id,name,priority_weight,status,source_ids,version}], already_confirmed:bool}`.
- Ошибки `404 NOT_FOUND`, `409 CURRICULUM_CONFIRMATION_REQUIRED`, `409 CURRICULUM_SUBJECT_LIMIT`, `422 CURRICULUM_VALIDATION_ERROR`.

### DELETE /api/v1/curriculum/imports/{import_id}

- Auth + CSRF; удаляет proposals/import, не удаляет исходный документ. Ответ `204`.

## Предметы

CRUD предметов реализован в schedule-контракте (owner-scoped, optimistic version, ETag) и используется curriculum:

- `GET /api/v1/curriculum/subjects` — список `{subjects:[{id,name,priority_weight,status,source_ids,version}],next_cursor}`.
- `POST /api/v1/curriculum/subjects` — `{name,priority_weight}`; `201`.
- `PATCH /api/v1/curriculum/subjects/{subject_id}` — `name?`, `priority_weight?`, `If-Match`.
- `DELETE /api/v1/curriculum/subjects/{subject_id}` — `204`, если нет ссылок; иначе `409 SUBJECT_IN_USE` (сначала изменить/удалить расписание или дедлайн).

## Темы

### POST /api/v1/curriculum/subjects/{subject_id}/topics

- Auth + CSRF; body `{name,parent_id?,source_fragment?,sort_order?}`; `parent_id` должен принадлежать тому же предмету.
- Ответ `201`: `{id,subject_id,parent_id,name,source_fragment,sort_order,version}`.
- Ошибки `404 NOT_FOUND`, `422 CURRICULUM_VALIDATION_ERROR`, `409` при превышении `CURRICULUM_MAX_NODES`.

### GET /api/v1/curriculum/subjects/{subject_id}/topics

- Auth; `{topics:[...]}`; `404` для чужого предмета.

### PATCH /api/v1/curriculum/topics/{topic_id}

- Auth + CSRF; `name?`, `parent_id?`, `sort_order?`, `If-Match`.
- Циклы в иерархии и чужой `parent_id` отклоняются (`422`/`404`); устаревший `If-Match` → `409 CURRICULUM_VERSION_CONFLICT`.

### DELETE /api/v1/curriculum/topics/{topic_id}

- Auth + CSRF; `204`; `409 TOPIC_IN_USE`, если есть дочерние темы.

## Ошибки и лимиты

`NOT_FOUND(404)`, `DOCUMENT_NOT_READY(409)`, `CURRICULUM_CONFIRMATION_REQUIRED(409)`, `CURRICULUM_SUBJECT_LIMIT(409)`, `CURRICULUM_VERSION_CONFLICT(409)`, `SUBJECT_IN_USE(409)`, `TOPIC_IN_USE(409)`, `CURRICULUM_VALIDATION_ERROR(422)`, `SCHEDULE_IMAGE_PARSER_UNAVAILABLE(422)`, `CURRICULUM_IMPORT_FAILED` (status failed в GET), `RATE_LIMITED(429)`.

Config: `RATE_CURRICULUM_IMPORT`, `CURRICULUM_SUBJECT_LIMIT` (минимум 3), `CURRICULUM_SUBJECT_NAME_MAX`, `CURRICULUM_TOPIC_NAME_MAX`, `CURRICULUM_PRIORITY_MIN`, `CURRICULUM_PRIORITY_MAX`, `CURRICULUM_PRIORITY_DEFAULT`, `CURRICULUM_PAGE_SIZE`, `CURRICULUM_MAX_NODES`, `CURRICULUM_IMPORT_CACHE_TTL`. Parser — детерминированный, LLM не более 1/doc (`validation_retries=0`), per-user кэш по content hash + версиям parser/prompt; deterministic/manual fallback.

## Трассировка

`work/modules/curriculum-upload.md`, `work/modules/subject-motivation.md`, `study-base.md`; `CRITERIA.md` MVP-02, MVP-09, MVP-11.
