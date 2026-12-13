# API notes — Markdown-заметки

## Общие конвенции

`/api/v1`, JSON; errors common envelope. Auth + CSRF for mutations; `user_id` from session; RLS. Foreign/missing IDs return `404 NOT_FOUND`. Private responses `no-store`.

## GET /api/v1/notes

- Auth; limit `RATE_NOTES_READ`.
- Query `parent_id?`, `cursor?`, `limit` bounded by `NOTES_PAGE_SIZE`.
- Response `200`: items `{id,title,parent_id,version,updated_at,broken_links_count,storage_node_id,storage_version,tags,subject_ids}`. `storage_node_id`/`storage_version` нужны для `PATCH /storage/nodes/{id}` при изменении метаданных заметки; `tags`/`subject_ids` — метаданные её storage-узла.

## POST /api/v1/notes

- Auth + CSRF; `RATE_NOTES_WRITE`.
- Body `title` 1..`NOTE_TITLE_MAX_CHARS`, `markdown` up to `NOTE_MAX_BYTES`, `parent_id?`.
- Creates the linked `storage_node` kind `note` transactionally.
- Response `201`: `{id,title,parent_id,version,etag,created_at}`.
- Errors: `422 VALIDATION_ERROR`, `413 NOTE_TOO_LARGE`, `404 NOT_FOUND`, `429 RATE_LIMITED`.

## GET /api/v1/notes/{note_id}

- Auth; response `id,title,markdown,version,etag,links,updated_at`.
- `etag` — сильный ETag вида `"{note_id}:{version}"`; тот же значение в заголовке `ETag`.
- `links` — массив `{target_id,target_type,status}`; `target_type` `note|document`, `status` `ok|broken`; `target_id` равен `null` для неразрешённой ссылки.
- Renders source Markdown only; client renders sanitized. Сервер сохраняет Markdown без raw HTML и с проверенными схемами ссылок.
- Errors `404 NOT_FOUND`.

## PUT /api/v1/notes/{note_id}

- Auth + CSRF; `If-Match` required (сильный ETag из `GET`); `RATE_NOTES_WRITE`.
- Body `title?`, `markdown?`, `parent_id?`; at least one.
- Response `200`: updated note with new `version` and `etag`.
- Errors: `404 NOT_FOUND`, `409 NOTE_VERSION_CONFLICT`, `409 NOTE_SYSTEM_READONLY`, `413 NOTE_TOO_LARGE`, `422 NOTE_LINK_INVALID`, `429 RATE_LIMITED`.

## DELETE /api/v1/notes/{note_id}

- Auth + CSRF; deletes node and marks inbound links broken; response `202 {"status":"queued"}`.
- Errors: `404 NOT_FOUND`, `409 NOTE_SYSTEM_READONLY`, `429 RATE_LIMITED`.

## POST /api/v1/notes/{note_id}/links/resolve

- Auth + CSRF; body `references` array up to `NOTE_LINKS_PER_NOTE` of `{syntax, query}`.
- Resolves title in user's own node set. Response `200`: entries `{syntax,target_id,target_type,status}`; unresolved entries have `target_id:null,status:"broken"`.
- Foreign targets are never reported as existing.

## GET /api/v1/notes/{note_id}/backlinks

- Auth; returns `{links:[{source_note_id,title,target_type}]}` for owner-visible links only.
- Error `404 NOT_FOUND`.

## GET /api/v1/notes/{note_id}/versions

- Auth; response last `NOTE_VERSION_COUNT` entries `{version,editor,created_at,etag}`.

## POST /api/v1/notes/{note_id}/versions/{version}/restore

- Auth + CSRF; body requires `If-Match`.
- Restore creates a new version, not destructive history rewrite.
- Errors `404 NOT_FOUND`, `409 NOTE_VERSION_CONFLICT`, `409 NOTE_VERSION_NOT_FOUND`.

## GET /api/v1/notes/search

- Auth; query `q` 1..`NOTE_SEARCH_QUERY_MAX`; `limit` bounded by `NOTES_PAGE_SIZE`.
- Search only owner's title/content; deterministic. Response `items` with snippets not including other users.

## Ошибки и лимиты

`NOT_FOUND(404)`, `VALIDATION_ERROR(422)`, `NOTE_VERSION_CONFLICT(409)`, `NOTE_VERSION_NOT_FOUND(404)`, `NOTE_SYSTEM_READONLY(409)`, `NOTE_TOO_LARGE(413)`, `NOTE_LINK_INVALID(422)`, `RATE_LIMITED(429)`.

Limits: `RATE_NOTES_READ`, `RATE_NOTES_WRITE`, `NOTE_TITLE_MAX_CHARS`, `NOTE_MAX_BYTES`, `NOTE_LINKS_PER_NOTE`, `NOTE_VERSION_COUNT`, `NOTE_SEARCH_QUERY_MAX`, `NOTES_PAGE_SIZE`.

## Трассировка

`work/modules/notes.md`, `study-base.md`, `agent-tools.md`; `CRITERIA.md` MVP-07, MVP-11.
