# Страница knowledge-check — проверка понимания

## Маршрут

`/knowledge-check`; сессия `/knowledge-check/{sessionId}`.

## Доступ

`auth`; можно запускать проверку только по собственным темам с индексируемыми материалами. Клиент не получает answer key до отправки ответа.

## Компоненты

- `TopicReviewPicker` — due/low mastery/plan-linked темы.
- `SourceContext` — source quote и переход к разрешённому пользователю материалу.
- `QuestionRenderer` — single choice, multiple choice, short answer, explain.
- `AttemptFeedback` — структурированные covered/missed points и misconception без унижения.
- `MasterySummary` — score, mastery, coverage и следующая дата повтора.
- `PlanTaskCheckBanner` — мини-проверка, связанная с study task.

## Поля и валидация

- Количество вопросов `KNOWLEDGE_SESSION_QUESTIONS_MIN..MAX` (MVP 5–10).
- Ответ short text ограничен `KNOWLEDGE_ANSWER_MAX_CHARS`; free explanation имеет дневной лимит.
- `session_version`/ETag обязателен для submit; вопрос принадлежит текущей сессии и topic.
- Не запускать session, если для темы нет материала; показать `knowledge.source_required`.

## Состояния

- Page: `loading`, `empty`, `success`, `error`, `limit`.
- Session: `generating`, `ready`, `in_progress`, `completed`, `source_required`, `unavailable`.
- Attempt: `unanswered`, `submitting`, `scored`, `retry_due`, `eval_unavailable`.
- `rate_limited`, `eval_limit`, `version_conflict`.

## Вызываемые эндпоинты

1. `GET /api/v1/knowledge-check/topics?subject_id=&due_only=`
2. `GET /api/v1/knowledge-check/mastery?subject_id=`
3. `POST /api/v1/knowledge-check/sessions`
4. `GET /api/v1/knowledge-check/sessions/{session_id}`
5. `POST /api/v1/knowledge-check/sessions/{session_id}/answers`
6. `POST /api/v1/knowledge-check/sessions/{session_id}/complete`
7. `GET /api/v1/knowledge-check/attempts?topic_id=&cursor=`

## Адаптивность

Mobile-first; single question per screen on small displays; PWA. No offline storage of questions/answers, no private Service Worker cache.

## Доступность

Radio/checkbox groups have fieldsets/legends; keyboard submission and visible focus; source quote is text, not color cue. Feedback, score and next review are screen-reader announced; mastery has a textual/table alternative.

## Визуал

Только `specs/DESIGN.md` tokens; file empty, no literal palette introduced.
