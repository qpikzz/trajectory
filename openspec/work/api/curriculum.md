# API curriculum — предметы, темы и импорт

## Общие конвенции

`/api/v1`, JSON; auth + CSRF mutations; user_id from session; RLS; foreign resources `404 NOT_FOUND`; errors common envelope. Upload via storage API.

## POST /api/v1/curriculum/imports

- Auth + CSRF; limit `RATE_CURRICULUM_IMPORT`.
- Body `{document_id:UUID, type:plan|rpd|textbook|other}`. Document must belong to user and be successfully scanned.
- Response `202`: `{import_id,status:"queued"}`.
- Errors: `404 NOT_FOUND`, `409 DOCUMENT_NOT_READY`, `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## GET /api/v1/curriculum/imports/{import_id}

- Auth; returns `status`, `proposals`, `parser_version`, `from_cache`, `failure_code`.
- Proposal fields: `proposal_id`, `subject_name`, `hours:number|null`, `assessment:string|null`, `semester_label:string|null`, `topics:[{proposal_topic_id,parent_proposal_topic_id,name,source_fragment_id}]`, `source_fragment_ids`.
- No commit occurs on GET.

## PATCH /api/v1/curriculum/imports/{import_id}/proposal

- Auth + CSRF; body `items` updates accepted/rejected/edited proposal values, with `If-Match` version.
- Response `200`: updated proposal.
- Errors `404 NOT_FOUND`, `409 CURRICULUM_VERSION_CONFLICT`, `422 CURRICULUM_VALIDATION_ERROR`.

## POST /api/v1/curriculum/imports/{import_id}/confirm

- Auth + CSRF; body `{accepted_proposal_ids:[UUID], rejected_proposal_ids:[UUID], priority_weights:{proposal_id:number}}`.
- All unresolved proposals must be explicitly resolved; accepted values are revalidated. Transaction creates subjects/topics only on this endpoint.
- Response `201`: `{subjects:[{id,name,priority_weight,topic_count,status}]}`.
- Errors `404 NOT_FOUND`, `409 CURRICULUM_CONFIRMATION_REQUIRED`, `409 CURRICULUM_SUBJECT_LIMIT`, `409 CURRICULUM_VERSION_CONFLICT`, `422 CURRICULUM_VALIDATION_ERROR`.

## DELETE /api/v1/curriculum/imports/{import_id}

- Auth + CSRF; deletes proposal, not source document. Response `204`.

## GET /api/v1/curriculum/subjects

- Auth; `limit` bounded by `CURRICULUM_PAGE_SIZE`, `cursor?`.
- Response `200`: `{subjects:[{id,name,priority_weight,status,source_ids}],next_cursor}`.

## POST /api/v1/curriculum/subjects

- Auth + CSRF; body `name`, `priority_weight`, optional `source_ids`.
- Response `201`: subject.
- Errors `409 CURRICULUM_SUBJECT_LIMIT`, `422 CURRICULUM_VALIDATION_ERROR`.

## PATCH /api/v1/curriculum/subjects/{subject_id}

- Auth + CSRF; body `name?`, `priority_weight?`, `status?`, `If-Match`.
- Response `200`.
- Errors `404 NOT_FOUND`, `409 CURRICULUM_VERSION_CONFLICT`, `422 CURRICULUM_VALIDATION_ERROR`.

В ручном минимуме DEV-08-11-001 доступны `name` и целочисленный `priority_weight` 1–5. Результат включает `version`. Для PATCH передаётся `If-Match: "<version>"`, при устаревшей версии возвращается `409 SCHEDULE_VERSION_CONFLICT`.

## DELETE /api/v1/curriculum/subjects/{subject_id}

- Auth + CSRF. Ответ `204`, если на предмет нет ссылок из занятий и дедлайнов. Иначе `409 SUBJECT_IN_USE`. Чужой предмет возвращает `404 NOT_FOUND`.

## POST /api/v1/curriculum/subjects/{subject_id}/topics

- Auth + CSRF; body `{name,parent_id?,source_fragment_id?}`; parent must be same subject.
- Response `201`: topic.
- Errors `404 NOT_FOUND`, `422 CURRICULUM_VALIDATION_ERROR`.

## GET /api/v1/curriculum/subjects/{subject_id}/topics

- Auth; response `{topics:[{id,subject_id,parent_id,name,source_fragment_id,sort_order,version}]}`.
- Errors `404 NOT_FOUND`.

## PATCH /api/v1/curriculum/topics/{topic_id}

- Auth + CSRF; patch `name?`, `parent_id?`, `If-Match`.
- Errors `404 NOT_FOUND`, `409 CURRICULUM_VERSION_CONFLICT`, `422 CURRICULUM_VALIDATION_ERROR`.

## Ошибки и лимиты

`NOT_FOUND(404)`, `DOCUMENT_NOT_READY(409)`, `CURRICULUM_CONFIRMATION_REQUIRED(409)`, `CURRICULUM_SUBJECT_LIMIT(409)`, `CURRICULUM_VERSION_CONFLICT(409)`, `CURRICULUM_VALIDATION_ERROR(422)`, `CURRICULUM_IMPORT_FAILED` (terminal import failure in GET status), `RATE_LIMITED(429)`.

Config: `RATE_CURRICULUM_IMPORT`, `CURRICULUM_SUBJECT_LIMIT` (minimum 3), `CURRICULUM_SUBJECT_NAME_MAX`, `CURRICULUM_TOPIC_NAME_MAX`, `CURRICULUM_PRIORITY_MIN`, `CURRICULUM_PRIORITY_MAX`, `CURRICULUM_PRIORITY_DEFAULT`, `CURRICULUM_PAGE_SIZE`, `CURRICULUM_MAX_NODES`, `CURRICULUM_IMPORT_CACHE_TTL`. Parsing LLM max 1/doc (`validation_retries=0`), private cache by content hash + parser/schema version; deterministic parser/manual entry fallback.

## Трассировка

`work/modules/curriculum-upload.md`, `study-base.md`; `CRITERIA.md` MVP-02, MVP-09, MVP-11.
