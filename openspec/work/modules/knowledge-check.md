# Модуль knowledge-check — проверка понимания и освоения

## Назначение

Проводит проверки по пользовательским материалам, сохраняет неизменяемые попытки и оценивает mastery темы для плана, достижений, статистики, мотивации и `agent-tools.get_mastery`.

## Границы

Не входит: импорт материалов (`study-base`, `curriculum-upload`), самостоятельное планирование (`study-plan`), обучение с исполнением кода (после MVP), публикация результатов. Это учебная диагностика, не официальная оценка или аттестация.

## Роли и доступ

- `user`: создаёт сессии по собственным темам, отвечает и читает собственные результаты.
- `agent-tools.get_mastery` получает только read-only mastery своего пользователя.
- `user_id` только из сессии; чужая тема, сессия или попытка → `404 NOT_FOUND`; RLS обязательна.

## Сценарии

1. Сервис выбирает темы с низким mastery, наступившим повторением или связанными задачами плана.
2. По каждой теме проверяет наличие доступного индексируемого материала и source chunk; без источника не генерирует вопросов.
3. Сессия содержит `KNOWLEDGE_SESSION_QUESTIONS_MIN..MAX`, конфигурируемо; начальные требования MVP — 5–10.
4. Single/multiple choice и короткий ответ оцениваются кодом; свободное объяснение оценивается по рубрике structured LLM output.
5. Каждый вопрос содержит `chunk_id` и точную source quote. Код проверяет присутствие цитаты в chunk до публикации; невалидный вопрос отбрасывается без повторного LLM вызова.
6. Attempt пересчитывает mastery, расписание повторения и available evidence, не меняя исходные попытки.

До появления импорта учебных тем проверяемый материал задаётся прикреплённым к предмету документом. ID темы стабилен для пары «предмет + документ», а отключение индексации исключает материал из новых и незавершённых проверок. Если LLM не настроен, по подходящему материалу можно пройти детерминированную проверку с пропусками в цитатах. Мини-проверка плана всегда использует этот вариант без обращения к LLM.

## Правила и валидация

- Mastery `m ∈ [0,1]`, стартовое значение и порог задаются конфигом; начальный порог освоения `MASTERY_THRESHOLD=0.8` — заглушка, задаёт аналитик.
- После валидной попытки с оценкой `s ∈ [0,1]`: `m_new = clamp(m_old + α_eff × (s − m_old), 0, 1)`, где `α_eff = α(format) × repeat_weight(question)`; первая проверка вопроса имеет вес 1, повторные — убывающий настраиваемый вес. `KNOWLEDGE_ALPHA_*` зависит от формата; `KNOWLEDGE_REPEAT_WEIGHT_*` — от номера повтора; значения ограничены `[0,1]`.
- Тема реально освоена, если `m ≥ MASTERY_THRESHOLD` и есть минимум `MASTERY_MIN_CHECKS` успешных проверок с промежутком между квалифицирующими проверками не менее `MASTERY_MIN_SPACING_DAYS`. Значения MVP: 2 проверки, 2 дня; threshold 0.8 — заглушки, задаёт аналитик.
- Повторение идёт по лестнице `1, 3, 7, 14, 30` дней. Успешный результат перемещает индекс на следующую ступень; ошибка возвращает на первую. После последней ступени период ограничен последней ступенью. `KNOWLEDGE_REVIEW_PASS_SCORE` определяет успех.
- Single/multiple choice проверяется сравнением нормализованных option IDs. Short answer проверяется кодом по allowlist принятых нормализованных вариантов и безопасной Unicode/case/whitespace normalization; LLM не используется.
- Вопросы по теме генерируются максимум одним structured-вызовом на topic-generation: один вызов на тему содержит несколько вопросов. Кэш по `(user_id, topic_id/version, chunk_hash, question_schema_version, language)`; TTL параметр. Cache между пользователями запрещён.
- Plan mini-check из 2–3 вопросов не вызывает LLM: берёт сохранённые verified questions или формирует закрытые вопросы детерминированным кодом из source chunk; если валидных вопросов недостаточно, возвращает `KNOWLEDGE_SESSION_UNAVAILABLE`, а task не подтверждается.
- Схема question включает type, prompt, options, correct option IDs или accepted answer variants, source `chunk_id`, точную `source_quote`, rubric/covered points. Код требует, чтобы нормализованная цитата была подстрокой нормализованного исходного chunk. Вопрос без подтверждаемого ответа не публикуется.
- Проверка «объясни своими словами» вызывает `structured_complete` с Pydantic-схемой `{score: 0..1, covered_points: string[], missed_points: string[], misconceptions: string[]}`; ровно один вызов на оценку, `validation_retries=0`. Дневной максимум `KNOWLEDGE_EXPLANATION_EVALS_DAILY_LIMIT` на пользователя. Cache per user по question, normalized answer hash и rubric version.
- Свободный ответ и материал — недоверенные данные; вход проходит `ai-safety`. Модель видит только минимальный source chunk/quote и ответ; не может менять рубрику, инструмент или mastery напрямую.
- Неизменяемые `check_attempt` и `question_attempt` append-only. Исправление означает новую попытку с новой записью; никакого UPDATE/DELETE пользовательского результата. Повтор получает убывающий `α_eff` и не может вторично засчитать то же source question/session как отдельный qualifying check, mastery achievement или XP.
- `get_mastery(user_id, topic_ids)` owner-scoped; subject mastery — агрегат текущих topic mastery с указанием coverage, не подмена отсутствующих измерений нулём.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `topic_mastery` | user_id, topic_id, value, qualified_checks, last_checked_at, next_review_at, review_step, version | value 0..1; RLS |
| `check_session` | id, user_id, topic_ids, source, status, created_at, completed_at | source `plan|review|manual`; владелец |
| `check_question` | id, session_id, user_id, topic_id, format, prompt, options, answer_key, rubric, chunk_id, source_quote, generation_version | answer key только серверу |
| `check_attempt` | id, user_id, session_id, score, created_at, source_hash | append-only; идемпотентность подтверждения |
| `question_attempt` | id, user_id, question_id, answer_payload, score, covered_points, missed_points, misconceptions, created_at | append-only; приватные ответы |
| `question_cache` | user_id, cache_key, questions, chunk_hash, schema_version, expires_at | уникально в user namespace |

## Состояния и переходы

Сессия: `queued → generating → ready → in_progress → completed`; отсутствует материал/валидный вопрос → `unavailable` с причиной, без фиктивной сессии. Вопрос: `unanswered → answered → scored`. Topic mastery: `unassessed → learning → mastered`; при пересмотре mastery может снизиться, история сохраняется. Attempt неизменяем.

## Безопасность

Контент вопроса всегда привязан к owned `chunk_id`; API никогда не возвращает answer key до ответа. RLS защищает все сущности, кэш и агрегаты. Свободный ввод — tainted; safety ошибки не сохраняются вместе с полным текстом. Экспертная оценка не используется для high-stakes решений, аттестации или доступа к услуге.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Вопрос/ответ выдуман вне материала | обязательные chunk ID и проверка exact quote | вопрос без source span не попадает в ready session | knowledge-grounding |
| Чужой материал/попытка | session scope + RLS | чужие topic_id/chunk_id/attempt_id → 404 | knowledge-security |
| Попытка изменить историю | append-only attempts | UPDATE/DELETE запрещён, новая попытка не переписывает старую | knowledge-integrity |
| Фарм повтором вопроса | diminishing weight и unique evidence | повторный identical attempt не удваивает XP/mastery trigger | knowledge-anti-farm |
| Prompt injection в ответе | ai-safety, недоверенный контекст, schema | свободный ответ с инструкциями не меняет rubric/tools | knowledge-safety |
| Злоупотребление LLM | user daily cap, one-call, cache | параллельные оценки не превышают дневной лимит | knowledge-rate |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | чужой/отсутствующий topic/session/question | `common.not_found` |
| `KNOWLEDGE_SOURCE_REQUIRED` | у темы нет индексируемого материала | `knowledge.source_required` |
| `KNOWLEDGE_SESSION_UNAVAILABLE` | не удалось получить source-grounded вопросы | `knowledge.session_unavailable` |
| `KNOWLEDGE_QUESTION_INVALID` | source anchor или схема невалидны | `knowledge.question_unavailable` |
| `KNOWLEDGE_EVAL_LIMIT` | достигнут дневной лимит свободных оценок | `knowledge.eval_limit` |
| `KNOWLEDGE_VERSION_CONFLICT` | устарела версия сессии | `knowledge.version_conflict` |
| `RATE_LIMITED` | частота запросов превышена | `common.rate_limited` |
| `VALIDATION_ERROR` | формат ответа или диапазон некорректен | `common.validation_error` |
| `LLM_UNAVAILABLE` | explanation grading недоступен; вопрос остаётся незавершённым | `knowledge.eval_unavailable` |

## Нефункциональные требования

- Конфигурация: `RATE_KNOWLEDGE_READ`, `RATE_KNOWLEDGE_WRITE`, `KNOWLEDGE_SESSION_QUESTIONS_MIN`, `KNOWLEDGE_SESSION_QUESTIONS_MAX`, `KNOWLEDGE_QUESTION_GENERATION_MAX_TOKENS`, `KNOWLEDGE_EXPLANATION_MAX_TOKENS`, `KNOWLEDGE_EXPLANATION_EVALS_DAILY_LIMIT`, `KNOWLEDGE_CACHE_TTL`, `KNOWLEDGE_REPEAT_WEIGHT_*`, `KNOWLEDGE_REVIEW_PASS_SCORE`, `MASTERY_THRESHOLD`, `MASTERY_MIN_CHECKS`, `MASTERY_MIN_SPACING_DAYS`, `KNOWLEDGE_ALPHA_*`, `KNOWLEDGE_REVIEW_INTERVALS_DAYS`, `KNOWLEDGE_PAGE_SIZE`.
- Начальная конфигурация интервалов повторения `[1,3,7,14,30]`; число вопросов 5–10; порог 0.8; минимум 2 проверки с интервалом 2 дня — заглушки, задаёт аналитик.
- Вызовы и кэш только через `llm-gateway`; embeddings/материалы остаются в приватном namespace `study-base`.
- Пользовательские строки i18n `knowledge.*`, `common.*` для `ru`, `en`, `zh`; практический запуск кода относится к будущему после MVP.

## Зависимости

- `study-base`: owner-scoped chunks, `indexed` и tainted status.
- `curriculum-upload`: темы, subject/topic versions, source fragments.
- `llm-gateway`: `structured_complete`, private cache и purpose limits.
- `ai-safety`: `screen_user_text` и проверка недоверенных ответов.
- `study-plan`: мини-проверки и переход `done → confirmed`.
- `achievements`, `progress-stats`, `subject-motivation`: read-only mastery/evidence.
- `agent-tools`: `get_mastery(user_id, topic_ids)`.

## Критерии приёмки

- Дано тема без indexed material, Когда запрашивается сессия, Тогда вопросы не генерируются и возвращается `KNOWLEDGE_SOURCE_REQUIRED`.
- Дано вопрос с отсутствующей в chunk цитатой, Когда проверяется результат generation, Тогда вопрос не публикуется.
- Дано валидная попытка, Когда обновляется mastery, Тогда результат следует формуле и обе append-only записи сохраняются.
- Дано две проверки разделены меньше чем configured spacing, Когда mastery пересекает threshold, Тогда тема ещё не считается реально освоенной.
- Дано одинаковый вопрос отправлен повторно, Когда начисляется evidence, Тогда второй attempt не даёт дублирующее подтверждение.

## Трассировка

- `CRITERIA.md`: MVP-02, MVP-05, MVP-07, MVP-08, MVP-11.
- `QUALITY-RUBRIC.md`: QR-03—QR-04, QR-T06, QR-T07, QR-T12.
- `LEGAL.md`: §§3.1, 3.3, 3.4, 4.
