# API knowledge-check — сессии, вопросы и mastery

## Общие конвенции

`/api/v1`, JSON/error envelope, auth + CSRF mutations, user_id from session, RLS; чужой resource → `404 NOT_FOUND`; private no-store. Answer keys доступны только серверу.

## GET /api/v1/knowledge-check/topics

- Query: `subject_id?`, `due_only?`, `limit` ≤ `KNOWLEDGE_PAGE_SIZE`, cursor.
- Response: `{topics:[{topic_id,subject_id,name,mastery|null,coverage,next_review_at|null,source_available}],next_cursor}`.
- Rate `RATE_KNOWLEDGE_READ`.
- Пока импорт тем отсутствует, topic_id стабилен для пары «предмет + прикреплённый документ». Источник доступен после индексации документа. `coverage` для темы равен 1, если есть результат проверки, иначе 0.

## GET /api/v1/knowledge-check/mastery

- Query: `subject_id?`, `topic_ids?` bounded by `KNOWLEDGE_TOPIC_IDS_MAX`.
- Response: `{subjects:[{subject_id,mastery|null,assessed_topics,total_topics}],topics:[{topic_id,mastery|null,qualified_checks,last_checked_at,next_review_at,review_step}]}`.

## POST /api/v1/knowledge-check/sessions

- CSRF; `RATE_KNOWLEDGE_WRITE`; body `{topic_ids:[UUID], source:"manual|review|plan|plan_mini_check", plan_task_id?}`; owned topics only. `plan_mini_check` accepts 2–3 questions, uses only cache/deterministic question construction, and never invokes LLM.
- If no indexed source, return `409 KNOWLEDGE_SOURCE_REQUIRED`; requested topics must be bounded by `KNOWLEDGE_TOPICS_PER_SESSION_MAX`.
- Response `201`: `{session_id,status,question_count,version,etag}`; questions later returned without answer keys.
- При пустом `topic_ids` выбирается доступная тема к повторению или с низким mastery. Для задачи плана используется её тема или материал её предмета.
- Errors: `404 NOT_FOUND`, `409 KNOWLEDGE_SOURCE_REQUIRED`, `422 VALIDATION_ERROR`, `429 RATE_LIMITED`.

## GET /api/v1/knowledge-check/sessions/{session_id}

- Response `{session_id,status,version,questions:[{question_id,topic_id,format,prompt,options,source_quote,source_document_id}],expires_at}`.
- Never returns expected answers, hidden rubric key or another user's source fragment.
- Errors `404 NOT_FOUND`, `409 KNOWLEDGE_SESSION_UNAVAILABLE`.

## POST /api/v1/knowledge-check/sessions/{session_id}/answers

- CSRF; `If-Match`; body `{answers:[{question_id,answer:oneOf(option_ids|string)}]}`; max answer length `KNOWLEDGE_ANSWER_MAX_CHARS`.
- Returns scored submitted questions `{question_id,score,covered_points,missed_points,misconceptions}`; `check_attempt` and `question_attempt` rows append-only.
- Сохранённый ответ можно повторно отправить без дублирования. Для другого ответа на тот же вопрос нужна новая сессия. Актуальный ETag возвращается в заголовке.
- Explain answer spends one daily evaluation slot; choice/short answer is deterministic.
- Errors: `404 NOT_FOUND`, `409 KNOWLEDGE_VERSION_CONFLICT`, `422 VALIDATION_ERROR`, `429 KNOWLEDGE_EVAL_LIMIT`, `503 LLM_UNAVAILABLE`, `429 RATE_LIMITED`.

## POST /api/v1/knowledge-check/sessions/{session_id}/complete

- CSRF; `If-Match`; completes only when required answers submitted.
- Response `{attempt_id,score,mastery_updates:[...],next_review_at,mastered:boolean,confirmed_plan_task_id|null}`. Task becomes confirmed only if its configured check passes; duplicate complete is idempotent.
- Errors: `404 NOT_FOUND`, `409 KNOWLEDGE_VERSION_CONFLICT`, `409 KNOWLEDGE_SESSION_UNAVAILABLE`, `422 VALIDATION_ERROR`.

## GET /api/v1/knowledge-check/attempts

- Query `topic_id?`, cursor, limit; returns owner-visible immutable attempt summary without raw answer unless current user requests own detail.
- Rate `RATE_KNOWLEDGE_READ`.

## GET /api/v1/knowledge-check/attempts/{attempt_id}

- Возвращает владельцу сохранённый результат и собственные ответы с оценкой и обратной связью. Чужая попытка возвращает `404 NOT_FOUND`.

## Ошибки и лимиты

`NOT_FOUND(404)`, `KNOWLEDGE_SOURCE_REQUIRED(409)`, `KNOWLEDGE_SESSION_UNAVAILABLE(409)`, `KNOWLEDGE_QUESTION_INVALID` (generation result rejected; session fails explicitly), `KNOWLEDGE_EVAL_LIMIT(429)`, `KNOWLEDGE_VERSION_CONFLICT(409)`, `VALIDATION_ERROR(422)`, `LLM_UNAVAILABLE(503)`, `RATE_LIMITED(429)`.

Config: `RATE_KNOWLEDGE_READ`, `RATE_KNOWLEDGE_WRITE`, `KNOWLEDGE_SESSION_QUESTIONS_MIN/MAX`, `KNOWLEDGE_TOPICS_PER_SESSION_MAX`, `KNOWLEDGE_TOPIC_IDS_MAX`, `KNOWLEDGE_ANSWER_MAX_CHARS`, `KNOWLEDGE_QUESTION_GENERATION_MAX_TOKENS`, `KNOWLEDGE_EXPLANATION_MAX_TOKENS`, `KNOWLEDGE_EXPLANATION_EVALS_DAILY_LIMIT`, `KNOWLEDGE_CACHE_TTL`, `KNOWLEDGE_REPEAT_WEIGHT_*`, `KNOWLEDGE_REVIEW_PASS_SCORE`, `MASTERY_THRESHOLD`, `MASTERY_MIN_CHECKS`, `MASTERY_MIN_SPACING_DAYS`, `KNOWLEDGE_ALPHA_*`, `KNOWLEDGE_REVIEW_INTERVALS_DAYS`, `KNOWLEDGE_PAGE_SIZE`.

## Трассировка

`work/modules/knowledge-check.md`, `study-base.md`, `study-plan.md`; `CRITERIA.md` MVP-02, MVP-07, MVP-08.
