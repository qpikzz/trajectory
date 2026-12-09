# API onboarding — контракты

## Общие конвенции

- Префикс `/api/v1`; JSON; формат ошибки `{"error": {"code", "message", "fields"}}`; `message` содержит i18n key, перевод выполняется по locale catalog.
- Изменяющие методы требуют `X-CSRF-Token` и проверку Origin/Referer.
- `user_id` — только из сессии; прогресс и ответы доступны только владельцу, чужой ресурс — `404`.
- Схемы `extra=forbid`. Поля `user_id`, `role`, `plan`, `type_id`, `student_type`, `birth_date` запрещены.
- Любой ответ API анкеты не содержит тип студента, `rationale`, `confidence` и `birth_date`.
- Справочники отдаются с ETag и `Cache-Control: public, max-age=3600`.
- Лимиты — из `security-baseline.md`; сохранение шага — `RATE_ONBOARDING_SAVE` (60/мин на пользователя); LLM — `RATE_LLM_ONBOARDING` (20/сутки на пользователя).

## GET /api/v1/onboarding/catalogs

- Доступ: anonymous.
- Кэш: ETag; `If-None-Match` → `304`.
- Ответ `200`:

```json
{
  "interest_areas": [{"id": "uuid", "slug": "math", "name_key": "catalog.interest.math", "group": "stem", "sort_order": 10}],
  "who_types": [{"id": "school_middle", "name_key": "onboarding.who.school_middle"}, {"id": "school_senior", "name_key": "onboarding.who.school_senior"}, {"id": "uni_first", "name_key": "onboarding.who.uni_first"}, {"id": "uni_senior", "name_key": "onboarding.who.uni_senior"}, {"id": "other", "name_key": "onboarding.who.other"}],
  "study_times": [{"id": "lt_1h", "label_key": "onboarding.study_time.lt_1h", "min_minutes": 15, "max_minutes": 60, "target_minutes": 45}],
  "study_statuses": [{"id": "excellent", "label_key": "onboarding.study_status.excellent"}],
  "tones": [{"id": "supportive", "label_key": "onboarding.tone.supportive"}]
}
```

- Значения каталога — только стабильные ID/slug и i18n keys, без локализованного текста; клиент выбирает перевод по locale.
- Публичный каталог не содержит `student_types`, записи `group=custom`, `rationale`, `birth_date`.
- Ошибки: `429 RATE_LIMITED`.

## GET /api/v1/onboarding/state

- Доступ: `user` (admin также может пройти для собственного профиля).
- Ответ `200`:

| Поле | Тип | Описание |
|---|---|---|
| `status` | string | `not_started`, `in_progress`, `completed` |
| `attempt` | integer | номер попытки |
| `current_step` | integer | 1..9 |
| `answers` | object | сохранённые ответы без типа студента |
| `clarification_count` | integer | 0..2 |
| `can_complete` | boolean | заполнены обязательные шаги |
| `completed_at` | string \| null | ISO-8601 |
| `last_restart_at` | string \| null | ISO-8601 |

- `answers` содержит: `who_type`, `who_other`, `interest_area_ids`, `custom_interest`, `primary_interest_area_id`, `goal_text`, `goal_status`, `goal_source`, `study_time`, `study_status`, `study_comment`, `tone`, `extra_info`.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## PUT /api/v1/onboarding/answers

- Доступ: `user`.
- CSRF: обязателен.
- Лимит: `RATE_ONBOARDING_SAVE` (60/мин).
- Назначение: идемпотентное сохранение шага.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `step` | integer | 1..8 |
| `data` | object | схема шага ниже |

- `data` по шагам:

**Шаг 1**

| Поле | Тип | Ограничения |
|---|---|---|
| `who_type` | string | `school_middle`, `school_senior`, `uni_first`, `uni_senior`, `other` |
| `who_other` | string \| null | обязателен при `other`; 1–60 |

**Шаг 2**

| Поле | Тип | Ограничения |
|---|---|---|
| `interest_area_ids` | array[string] | 1–5, только активные `id` справочника |
| `custom_interest` | string \| null | ≤40; считается в лимите 5 |

**Шаг 3**

| Поле | Тип | Ограничения |
|---|---|---|
| `primary_interest_area_id` | string | входит в выбранные; при единственной — автоматически |

**Шаг 4**

| Поле | Тип | Ограничения |
|---|---|---|
| `goal_text` | string \| null | ≤500; пусто допустимо |
| `goal_source` | string \| null | `user` или `suggestion` |

**Шаг 5**

| Поле | Тип | Ограничения |
|---|---|---|
| `study_time` | string | `lt_1h`, `h1_2`, `h3_4`, `h5_6`, `h7_8`, `h8_plus` |

**Шаг 6**

| Поле | Тип | Ограничения |
|---|---|---|
| `study_status` | string | `excellent`, `ok`, `formal`, `behind`, `failing` |
| `study_comment` | string \| null | ≤300 |

**Шаг 7**

| Поле | Тип | Ограничения |
|---|---|---|
| `tone` | string | `supportive`, `motivational`, `factual` |

**Шаг 8**

| Поле | Тип | Ограничения |
|---|---|---|
| `extra_info` | string \| null | ≤1000 |

- Ответ `200`: `{"status": "saved", "current_step": 5, "can_complete": false}`.
- Ошибки: `422 VALIDATION_ERROR`, `422 WHO_REQUIRED`, `422 WHO_OTHER_TOO_LONG`, `422 INTEREST_REQUIRED`, `422 INTEREST_LIMIT_EXCEEDED`, `422 INTEREST_INVALID`, `422 CUSTOM_INTEREST_TOO_LONG`, `422 PRIMARY_INTEREST_INVALID`, `422 GOAL_TOO_LONG`, `422 STUDY_TIME_REQUIRED`, `422 STUDY_STATUS_REQUIRED`, `422 STUDY_COMMENT_TOO_LONG`, `422 TONE_REQUIRED`, `422 EXTRA_INFO_TOO_LONG`, `422 TEXT_REJECTED`, `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## POST /api/v1/onboarding/goal-suggestions

- Доступ: `user`.
- CSRF: обязателен.
- Лимит: `RATE_LLM_ONBOARDING` (20/сутки).
- Назначение: 3 варианта цели по областям, главной области и группе «Кто ты»; результат кэшируется.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `force_refresh` | boolean | по умолчанию `false`; игнорирует кэш |
| `locale` | string | `ru`, `en`, `zh`; по умолчанию `ru` |

- Ответ `200`:

```json
{"suggestions": [{"id": "s1", "text": "Стать инженером-разработчиком..."}], "from_cache": true}
```

- Ровно 3 варианта; тексты ≤500 символов; ответ LLM провалидирован схемой.
- При недоступном провайдере, отсутствующем согласии или исчерпанном бюджете текущего прохождения возвращаются локальные варианты с `from_cache=false`.
- Ошибки: `422 VALIDATION_ERROR`, `422 ONBOARDING_INCOMPLETE`, `429 RATE_LIMITED`, `401 UNAUTHENTICATED`, `403 CSRF_INVALID`.

## POST /api/v1/onboarding/clarifications

- Доступ: `user`.
- CSRF: обязателен.
- Лимит: `RATE_LLM_ONBOARDING`.
- Назначение: проверить свободный текст эвристикой и при необходимости вернуть один уточняющий вопрос.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `field` | string | `goal`, `custom_interest`, `extra_info`, `study_comment` |
| `text` | string | длина по полю |
| `locale` | string | `ru`, `en`, `zh`; по умолчанию `ru` |

- Ответ `200`:

```json
{"needs_clarification": true, "clarification_id": "uuid", "question": "Уточните, что для вас важнее...", "allowed_to_skip": true}
```

- Если эвристика не сработала: `{"needs_clarification": false, "clarification_id": null, "question": null, "allowed_to_skip": true}`.
- Максимум 2 уточнения за прохождение; при исчерпании — `needs_clarification=false`.
- Текст сверяется с сохранённым полем. При отсутствии доступа к провайдеру вопрос формируется локально. Незакрытый вопрос возвращается в `pending_clarification` в состоянии анкеты на девятом шаге.
- Ошибки: `422 VALIDATION_ERROR`, `422 ONBOARDING_INCOMPLETE`, `422 TEXT_REJECTED`, `429 RATE_LIMITED`, `401 UNAUTHENTICATED`, `403 CSRF_INVALID`.

## POST /api/v1/onboarding/clarifications/answer

- Доступ: `user`.
- CSRF: обязателен.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `clarification_id` | string | UUID, принадлежит пользователю |
| `answer` | string \| null | ≤300; `null` означает «Пропустить» |

- Ответ `200`: `{"status": "accepted"}`.
- Ошибки: `422 VALIDATION_ERROR`, `422 TEXT_REJECTED`, `404 NOT_FOUND` (чужая/несуществующая), `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## POST /api/v1/onboarding/complete

- Доступ: `user`.
- CSRF: обязателен.
- Назначение: завершить анкету, зафиксировать `onboarding_completed_at`, запустить классификацию при необходимости.
- Запрос: пустое тело `{}`.
- Ответ `200`:

```json
{"status": "completed", "onboarding_completed_at": "2026-12-04T10:00:00Z"}
```

- Тип студента в ответе отсутствует.
- Ошибки: `422 ONBOARDING_INCOMPLETE`, `409 ONBOARDING_ALREADY_COMPLETED` (без правок), `503 LLM_UNAVAILABLE` (не блокирует завершение при сработавшем фолбэке), `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## POST /api/v1/onboarding/restart

- Доступ: `user`.
- CSRF: обязателен.
- Назначение: перепрохождение или правка после завершения; запускает повторную классификацию.
- Лимит: не чаще 1 раза в 24 часа (`ONBOARDING_RESTART_HOURS=24`).
- Ответ `200`: `{"status": "in_progress", "attempt": 2, "last_restart_at": "2026-12-04T10:00:00Z"}`.
- Ошибки: `429 ONBOARDING_RESTART_TOO_SOON`, `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## GET /api/v1/onboarding/summary

- Доступ: `user`.
- Назначение: экран результата.
- Ответ `200`:

```json
{
  "goal": {"status": "defined", "text": "Стать инженером-разработчиком", "source": "suggestion"},
  "interests": [{"interest_area_id": "uuid", "slug": "math", "name_key": "catalog.interest.math", "is_primary": true}],
  "primary_interest_area_id": "uuid",
  "study_time": "h3_4",
  "study_status": "ok",
  "tone": "supportive",
  "completed_at": "2026-12-04T10:00:00Z"
}
```

- Не содержит: `type_id`, `student_type`, `rationale`, `confidence`, `birth_date`.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## Сводная таблица ошибок

| Код | HTTP | Где |
|---|---:|---|
| `VALIDATION_ERROR` | 422 | все |
| `WHO_REQUIRED` | 422 | answers |
| `WHO_OTHER_TOO_LONG` | 422 | answers |
| `INTEREST_REQUIRED` | 422 | answers |
| `INTEREST_LIMIT_EXCEEDED` | 422 | answers |
| `INTEREST_INVALID` | 422 | answers |
| `CUSTOM_INTEREST_TOO_LONG` | 422 | answers |
| `PRIMARY_INTEREST_INVALID` | 422 | answers |
| `GOAL_TOO_LONG` | 422 | answers |
| `STUDY_TIME_REQUIRED` | 422 | answers |
| `STUDY_STATUS_REQUIRED` | 422 | answers |
| `STUDY_COMMENT_TOO_LONG` | 422 | answers |
| `TONE_REQUIRED` | 422 | answers |
| `EXTRA_INFO_TOO_LONG` | 422 | answers |
| `TEXT_REJECTED` | 422 | answers, suggestions, clarifications |
| `ONBOARDING_INCOMPLETE` | 422 | complete |
| `ONBOARDING_ALREADY_COMPLETED` | 409 | complete |
| `ONBOARDING_RESTART_TOO_SOON` | 429 | restart |
| `LLM_UNAVAILABLE` | 503 | suggestions, clarifications, complete |
| `LLM_BUDGET_EXCEEDED` | 429 | suggestions, clarifications |
| `RATE_LIMITED` | 429 | все |
| `CSRF_INVALID` | 403 | изменяющие |
| `UNAUTHENTICATED` | 401 | защищённые |
| `NOT_FOUND` | 404 | чужие ресурсы |
| `INTERNAL_ERROR` | 500 | все |

## Трассировка

- `work/modules/goals-onboarding.md` — источник поведения и ограничений.
- `security-baseline.md` — формат ошибок, CSRF, лимиты, промпт-инъекции.
- `CRITERIA.md` MVP-03, MVP-04, MVP-06, MVP-11.
- `QUALITY-RUBRIC.md` QR-02, QR-03, QR-05.
