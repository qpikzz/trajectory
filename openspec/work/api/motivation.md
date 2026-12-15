# API motivation — карточки ценности предмета

## Общие конвенции

`/api/v1`, JSON, error envelope `{"error":{"code","message","fields"}}`; auth + CSRF для mutations; `user_id` only from session; RLS; foreign resource `404 NOT_FOUND`; `Cache-Control: no-store`.

## GET /api/v1/motivation/subjects/{subject_id}

- Доступ: owner; limit `RATE_SUBJECT_MOTIVATION`.
- Ответ `200`: `{subject_id, subject_version, goal_version|null, facts, match_result, content, source, status, cached_until}`.
- `facts`: `planned_hours_per_week|null`, `load_share|null`, `nearest_deadline|null`, `assessment_form|null`, `mastery_average|null`, `days_to_assessment|null`; unknown fields remain null with i18n state.
- `content`: `{why_for_goal, skills_gained[], minimal_level, target_level, micro_win, message_i18n_key, message_params}`; `source=template|cache|llm`; `status=ready|template_fallback|overloaded|goal_undefined`.
- LLM вызывается только при определённой цели и cache miss; ответ проходит Pydantic-схему и проверку чисел (числа должны присутствовать в фактах/цели) и denylist обещаний; иначе возвращается шаблон (`source=template`, `status=template_fallback`).
- Кэш per-user по ключу `(subject_id, subject_version, goal_version, prompt_version, language)`; повторный GET возвращает `source=cache` без вызова gateway.
- Never includes `student_type`, rationale, full onboarding profile or source document content.
- Errors: `404 NOT_FOUND`, `429 RATE_LIMITED`.

## POST /api/v1/motivation/subjects/{subject_id}/refresh

- Доступ: owner; CSRF; limit `RATE_SUBJECT_MOTIVATION`.
- Body: `{force_refresh:true}` only; no goal/version/user input.
- Behavior: force refresh can make at most one gateway call with `validation_retries=0`; code facts/mapping are recomputed server-side. If no defined goal or LLM unavailable, returns template fallback.
- Response `200`: same schema as GET, plus `refresh_status=generated|template_fallback`.
- Errors: `404 NOT_FOUND`, `422 MOTIVATION_INVALID` only for invalid request schema, `429 MOTIVATION_RATE_LIMITED`.

## Errors and limits

`NOT_FOUND(404)`, `MOTIVATION_INVALID(422)`, `MOTIVATION_LLM_UNAVAILABLE` (represented as template fallback in a 200 response), `MOTIVATION_RATE_LIMITED(429)`.

Config: `RATE_SUBJECT_MOTIVATION`, `SUBJECT_MOTIVATION_CACHE_TTL`, `SUBJECT_MOTIVATION_MAX_TOKENS`, `SUBJECT_MOTIVATION_TEXT_MAX_CHARS`, `SUBJECT_MOTIVATION_SKILLS_MAX`, `SUBJECT_MOTIVATION_FACTS_MAX_AGE`, mapping/denylist/schema/prompt versions.

## Трассировка

`work/modules/subject-motivation.md`; `curriculum.md`; `CRITERIA.md` MVP-04, MVP-05.
