# API schedule — календарь и импорт расписания

## Общие конвенции

`/api/v1`, JSON; auth + CSRF mutations; user_id only from session; RLS; foreign resource `404 NOT_FOUND`. UI APIs are owner-scoped. Internal study-plan read port has no write methods.

## GET /api/v1/schedule

- Auth; query `from`, `to` ISO dates, `view=week|month`.
- Max range `SCHEDULE_MAX_RANGE_DAYS`; response `{timezone,patterns:[],events:[],deadlines:[],conflicts:[]}`.
- В DEV-08-11-001 границы `from` и `to` включены. В `patterns` возвращаются занятия диапазона с `date`, `week_parity` и `conflict`, в `semesters` — диапазоны семестров владельца, в `today` — текущая дата в часовом поясе расписания.

## Семестры

`POST /api/v1/schedule/semesters`: body `start_date`, `end_date`, `first_week_parity`; response `201` semester.
`PUT /api/v1/schedule/semesters/{semester_id}`: update same fields, `If-Match`; response `200`.
`DELETE /api/v1/schedule/semesters/{semester_id}`: reject if patterns reference (`409 SEMESTER_IN_USE`); otherwise `204`.

## Повторяющиеся слоты

`POST /api/v1/schedule/patterns`: `weekday` 1..7, `start_time`, `end_time`, `subject_id`, `place?`, `parity=every|even|odd`, `semester_id`; response `201`.
`PATCH /api/v1/schedule/patterns/{pattern_id}`: patch fields and `If-Match`; `200`.
`DELETE /api/v1/schedule/patterns/{pattern_id}`: `204`.

`GET /api/v1/schedule/patterns`: список правил повторения владельца для редактирования, включая правила вне выбранной недели.

## Разовые события

`POST /api/v1/schedule/events`: `starts_at`, `ends_at`, `subject_id?`, `title`, `place?`; response `201`.
`PATCH /api/v1/schedule/events/{event_id}`: partial update with ETag.
`DELETE /api/v1/schedule/events/{event_id}`: `204`.

## Дедлайны

`POST /api/v1/schedule/deadlines`: `due_at`, `subject_id`, `title`, `weight`; response `201`.
`PATCH /api/v1/schedule/deadlines/{deadline_id}` and `DELETE /api/v1/schedule/deadlines/{deadline_id}` update/delete own deadline.

Дедлайн принимает дату и время ISO с явным смещением или местное время в `SCHEDULE_TIMEZONE` (по умолчанию `Europe/Moscow`). Хранится UTC. Поле `local_due_at` предназначено для отображения и редактирования в выбранной зоне. Вес в ручном минимуме от 1 до 5.

All writes: CSRF, `RATE_SCHEDULE_WRITE`, strict config field limits; responses include version and ETag. Overlap is returned as conflict metadata, never silently mutates entries.

## Import

`POST /api/v1/schedule/imports`: body either `{text:string}` up to `SCHEDULE_IMPORT_TEXT_MAX_CHARS` or `{document_id:UUID}` for owned scanned `schedule_image`; mutually exclusive. Response `202 {import_id,status}`.
`GET /api/v1/schedule/imports/{import_id}`: status and proposed slots `{proposal_id,weekday,start_time,end_time,subject_id?,place?,source_fragment_id,confidence}`. OCR/vision cannot authoritatively set week parity or one-off occurrence.
`PATCH /api/v1/schedule/imports/{import_id}/proposal`: corrected proposal, optimistic `If-Match`; each row includes `slot_type=pattern|event`, interval, subject, place, and user-entered parity/one-off date when applicable.
`POST /api/v1/schedule/imports/{import_id}/confirm`: body `{accepted_proposal_ids:[UUID],rejected_proposal_ids:[UUID],semester_id?:UUID}`; all proposals must be explicitly resolved. Response `201 {created_patterns:[...],created_events:[...]}`. Creates only selected rows.
`DELETE /api/v1/schedule/imports/{import_id}`: discard proposal; response `204`.

Imports require `RATE_SCHEDULE_IMPORT`; image parser interface is architecture-selected. LLM, if selected by architecture, is limited to 1 call per image, private hash cache, deterministic/manual fallback.

## GET /api/v1/schedule/busy-intervals (internal)

- Service-only, no public user-controlled user_id parameter; trusted session service context.
- Args `from`, `to`; returns `{start,end,source_type}` for plan range.
- Read-only; no event title/place or mutation method.

## Ошибки и лимиты

`NOT_FOUND(404)`, `VALIDATION_ERROR(422)`, `SCHEDULE_INVALID_INTERVAL(422)`, `SCHEDULE_TIME_AMBIGUOUS(422)`, `SCHEDULE_SUBJECT_INVALID(422)`, `SCHEDULE_VERSION_CONFLICT(409)`, `SCHEDULE_IMAGE_PARSER_UNAVAILABLE(503)`, `SCHEDULE_IMPORT_CONFIRMATION_REQUIRED(409)`, `SEMESTER_IN_USE(409)`, `RATE_LIMITED(429)`.

Config: `RATE_SCHEDULE_READ`, `RATE_SCHEDULE_WRITE`, `RATE_SCHEDULE_IMPORT`, `SCHEDULE_MAX_RANGE_DAYS`, `SCHEDULE_IMPORT_TEXT_MAX_CHARS`, `SCHEDULE_IMPORT_CACHE_TTL`, `SCHEDULE_TITLE_MAX_CHARS`, `SCHEDULE_PLACE_MAX_CHARS`, `SCHEDULE_WEIGHT_MIN/MAX`, `SCHEDULE_SEMESTER_LIMIT`.

## Трассировка

`work/modules/schedule.md`, `curriculum-upload.md`; `CRITERIA.md` MVP-06, MVP-11.
