# Модуль study-plan — генерация и адаптация учебного плана

## Назначение

Строит проверяемый месячный каркас и недельные учебные задачи с учётом цели, предметных приоритетов, дедлайнов, занятости, доступного времени, типа сопровождения и освоения тем. Система предлагает план сама; не просит пользователя составить его вручную.

## Границы

Не входит: создание целей/предметов/расписания, оценка mastery (`knowledge-check`), персональные сообщения о ценности предмета (`subject-motivation`), запись заметок, оплата/тарифы. Модуль не переносит задачи автоматически в расписание пользователя.

## Роли и доступ

- `user`: создаёт, читает, редактирует, закрепляет и подтверждает только собственные планы и задачи.
- `agent`: действует через `agent-tools`; `user_id` только из сессии.
- Внутренние consumers получают только минимальную read-only выборку задач своего пользователя.
- Чужой plan/task отвечает `404 NOT_FOUND`; PostgreSQL RLS обязательна.

## Сценарии

1. Сервис читает цели, subjects с priority weight, topics/mastery, deadlines, busy intervals, дневную ёмкость и внутренние параметры типа студента.
2. Месячный генератор создаёт недельные бюджеты по предметам и вехи; недельный генератор размещает подробные задачи.
3. Валидатор проверяет каркас до сохранения. Невместимые или сверхёмкие задачи остаются в явном backlog/conflict, а не размещаются поверх занятости или отдыха.
4. Срыв задач, новый дедлайн, изменение расписания, результат knowledge-check или недельный обзор формируют preview diff для подтверждения.
5. Закреплённая пользователем задача никогда не перемещается системой или агентом. Если новые hard constraints пересеклись с ней, система сообщает конфликт и ждёт решения пользователя.
6. Агентские точечные правки применяются сразу только в лимите `PLAN_AGENT_IMMEDIATE_EDIT_LIMIT` незакреплённых задач и с доступным откатом; крупная перестройка — только proposal/confirm.
7. Отметка задачи `study` как завершённой запускает мини-проверку 2–3 вопросов без LLM. Успех переводит задачу в `confirmed`; неуспех не считается освоением/подтверждённым действием.

## Правила и валидация

### Входы и горизонты

- Источники: `goal_version`; subject, `priority_weight`; дедлайны; `schedule.get_busy_intervals`; `study_time` и `study_status` из onboarding; тип студента только через внутренний интерфейс; освоенность topic из knowledge-check.
- `study_time` преобразуется через опубликованный onboarding catalog `min_minutes/max_minutes/target_minutes`; при неопределённом интервале используется `target_minutes`, не придуманное значение.
- Месяц — недельные бюджеты и вехи. Неделя — подробные `plan_task`; перенос границы недели сохраняет source/evidence.
- Часовой пояс берётся из settings. Диапазон генерации ограничен `PLAN_MAX_HORIZON_DAYS` и параметрами плана.

### Детерминированное ядро

- Каждая оценка нормализована в `[0,1]`: `deadline_urgency`, `subject_weight`, `goal_link_score`, `1 − mastery`.
- Приоритет: `score = w1·deadline_urgency + w2·subject_weight + w3·goal_link_score + w4·(1−mastery)`, веса `PLAN_PRIORITY_W1..W4` конфигурируются и проверяются как неотрицательные; сумма >0. `deadline_urgency = clamp(1 − hours_to_deadline / PLAN_URGENCY_HORIZON_HOURS, 0, 1)`. Goal linkage берётся из детерминированного mapping `subject-motivation`, не из текста LLM.
- Код строит свободные локальные слоты, исключая занятые интервалы `schedule`, границы ночи по умолчанию `23:00–07:00` (`PLAN_NIGHT_START/END`), пользовательские окна отдыха и существующие закреплённые задачи.
- На день действует `PLAN_DAILY_MAX_MINUTES`, ограниченный доступным временем onboarding; после блока `PLAN_FOCUS_BLOCK_MINUTES` вставляется перерыв `PLAN_BREAK_MINUTES`. Конкретные лимиты — заглушки, задаёт аналитик.
- Неделя содержит минимум один облегчённый день с учебной нагрузкой не выше `PLAN_LIGHT_DAY_MAX_MINUTES`; отдых и личные окна не переиспользуются под занятия.
- Детерминированный размещатель обрабатывает tasks по score, ближайшему дедлайну и стабильному UUID tie-break; не делает сетевых/LLM-вызовов.
- Если темы уже достаточно детализированы — только код. Иначе максимум 1 `structured_complete` на одну генерацию плана для batch-декомпозиции недостаточно детализированных тем, `validation_retries=0`. Cache per-user по topic ID/version, goal version, prompt/schema version и плановому запросу. Структурированный результат — только кандидаты задач; слоты, длительность и валидность решает код. При cache miss без допустимого LLM или при ошибке остаётся code-only фолбэк. Если и код не может построить ни одного валидного предложения, возвращается явная ошибка `PLAN_GENERATION_FAILED`.

### Задачи и валидатор

`plan_task`: subject, topic, `kind=study|practice|review|check|rest`, start/end, estimated minutes, priority score, user pin, status, source.

Статусы `todo|done|confirmed|skipped|moved`; источники `system|agent|user`. `done` — самоотметка пользователя, не доказательство освоения; только `confirmed` ссылается на попытку knowledge-check/мини-проверки. `rest` не является подтверждённым учебным действием, не даёт XP/coins и не создаёт daily_activity.

Hard validator с постоянными rule IDs:

| ID | Жёсткое правило |
|---|---|
| `PLAN-H01` | интервал задачи валиден, локальное время с DST разрешено; длительность совпадает с оценкой в пределах `PLAN_DURATION_TOLERANCE_MINUTES` |
| `PLAN-H02` | нет задачи в busy interval или за пределами семестра/планового горизонта |
| `PLAN-H03` | дневная сумма учебных минут не превышает дневную доступную ёмкость и `PLAN_DAILY_MAX_MINUTES` |
| `PLAN-H04` | нет задачи в ночных границах или явно заданном окне отдыха |
| `PLAN-H05` | между focus blocks соблюдены break rules и неделя содержит облегчённый день |
| `PLAN-H06` | закреплённые задачи сохранены неизменными; никакой системный/agent diff не двигает их |
| `PLAN-H07` | topic/subject/task принадлежат одному `user_id`; лимиты количества/длительности и schema соблюдены |

Любое нарушение запрещает сохранение генерации/diff. Исправление повторно проходит весь validator; если ремонта нет, возвращается rule ID без success-shaped fallback. При перегрузе не размещённая работа возвращается как backlog с причиной и вариантами сокращения; свободная ёмкость не превышается.

### Перепланирование и подтверждение

- Триггеры: просрочка/пропуск, новый deadline, изменение busy intervals, knowledge-check, недельный обзор.
- Изменения ядра — proposal diff с `base_plan_version`, `If-Match`, списком add/update/remove/unscheduled и объяснением причины. Сохраняются только после user confirmation; stale version → `409 PLAN_VERSION_CONFLICT`.
- В diff закреплённые задачи неизменяемы. Ручная смена pin — явное действие пользователя.
- `agent-tools.edit_plan` использует `PLAN_AGENT_IMMEDIATE_EDIT_LIMIT`, журнал `agent_action`, expected version и rollback. Любой agent change с tainted-контекстом проходит подтверждение по `agent-tools`; diff не обходит hard validator.
- Мини-проверка для `study` содержит 2–3 вопроса из материалов; использует сохранённый question bank или детерминированные шаблоны, проверяется кодом через `knowledge-check`, без LLM. Если безопасные вопросы нельзя построить — задача остаётся `done`, а API явно сообщает причину. Только успешный attempt переводит `done → confirmed`; повторная проверка не создаёт второго evidence/XP за ту же задачу.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `study_plan` | id, user_id, horizon, start_date, end_date, version, status, goal_version, generated_at | owner/RLS, один текущий план на горизонт |
| `plan_week_budget` | id, plan_id, user_id, week_start, subject_id, budget_minutes, milestone_topic_ids | уникальность plan/week/subject |
| `plan_task` | id, plan_id, user_id, subject_id, topic_id, kind, starts_at, ends_at, estimated_minutes, actual_minutes, priority_score, is_pinned, status, source, version, evidence_attempt_id | actual_minutes — только ручной отчёт пользователя, nullable, ограничен `PLAN_ACTUAL_MINUTES_MAX`; `confirmed` требует evidence |
| `plan_proposal` | id, user_id, base_plan_version, diff, rule_results, trigger, status, created_at, confirmed_at | diff неизменяем после confirm/reject |
| `plan_task_version` | task_id, user_id, version, snapshot, editor, created_at | история agent edits/rollback |

## Состояния и переходы

План: `draft → validated → active`; генерация с нарушением → `rejected` без сохранения. Proposal: `proposed → confirmed|rejected|stale`. Задача: `todo → done → confirmed` (только с успешной проверкой), `todo|done → skipped|moved`; перемещение создаёт новую версию. Pin снимается только user action. Rollback создаёт новую версию, не переписывает журнал.

## Безопасность

Приватные цели, оценки, задачи и фактическое время не отправляются в публичные схемы и не логируются содержимым. `user_id` только из сессии; RLS на все плановые сущности. Не доверять полям из LLM; привязывать subject/topic только к user-owned IDs. Все действия агента журналируются через `agent-tools`. Система не использует непрозрачный таймер/слежение для actual time.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Перегрузка/отдых нарушены | hard validator IDs и explicit backlog | property tests на ёмкость, ночь, отдых, busy slots | study-plan-properties |
| Закреплённая задача перемещена | immutable pin rule | генерация и перепланирование сохраняют все pinned поля | study-plan-tests |
| Невалидный план сохранён | validate before transaction commit | для каждого H01–H07 нет активной записи при ошибке | study-plan-tests |
| Agent change без отката/подтверждения | agent-tools journal, threshold и tainted gate | edit→rollback; лимит N+1; tainted confirmation | agent-tools-tests |
| IDOR/подмена topic | user scope + RLS + session owner | чужой plan/topic → 404 | plan-security |
| Двойное подтверждение/фарм | unique task evidence и idempotent event | повтор мини-проверки даёт один confirmed action | plan-concurrency |
| LLM изменяет время/приоритет | LLM только декомпозиция; код проверяет слоты и score | модель возвращает запрещённый слот/числа | plan-llm-boundary |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | чужой/отсутствующий plan/task | `common.not_found` |
| `PLAN_CONSTRAINT_VIOLATION` | hard rule не выполнен; содержит rule_id | `plan.constraint_violation` |
| `PLAN_OVER_CAPACITY` | части задач не помещаются; отдаётся backlog, не ошибка сохранения | `plan.over_capacity` |
| `PLAN_VERSION_CONFLICT` | stale ETag/base version | `plan.version_conflict` |
| `PLAN_CONFIRMATION_REQUIRED` | попытка применить proposal без подтверждения | `plan.confirmation_required` |
| `PLAN_TASK_PINNED` | agent/system изменяет закреплённую задачу | `plan.task_pinned` |
| `PLAN_LLM_UNAVAILABLE` | декомпозиция недоступна; code-only фолбэк | `plan.llm_fallback` |
| `PLAN_GENERATION_FAILED` | ни один допустимый кандидат не построен/не проходит validator | `plan.generation_failed` |
| `PLAN_MASTERY_CHECK_REQUIRED` | study task нельзя подтвердить без проверки | `plan.mastery_check_required` |
| `VALIDATION_ERROR` | некорректный интервал/параметр | `common.validation_error` |
| `RATE_LIMITED` | лимит генераций/запросов | `common.rate_limited` |

## Нефункциональные требования

- Конфиг: `RATE_PLAN_READ`, `RATE_PLAN_GENERATE`, `RATE_PLAN_WRITE`, `PLAN_MAX_HORIZON_DAYS`, `PLAN_DAILY_MAX_MINUTES`, `PLAN_NIGHT_START`, `PLAN_NIGHT_END`, `PLAN_FOCUS_BLOCK_MINUTES`, `PLAN_BREAK_MINUTES`, `PLAN_LIGHT_DAY_MAX_MINUTES`, `PLAN_SLOT_GRANULARITY_MINUTES`, `PLAN_URGENCY_HORIZON_HOURS`, `PLAN_PRIORITY_W1..W4`, `PLAN_DURATION_TOLERANCE_MINUTES`, `PLAN_ACTUAL_MINUTES_MAX`, `PLAN_TASKS_MAX`, `PLAN_LLM_MAX_TOKENS`, `PLAN_CACHE_TTL`, `PLAN_AGENT_IMMEDIATE_EDIT_LIMIT`, плюс `plans`-лимиты. Незаданные числа — заглушка, задаёт аналитик.
- LLM: максимум 1 structured call на plan generation только для topic decomposition; per-user cache; code-only fallback. Не вызывается для приоритетов, размещения, overload, validation или mastery.
- Используется только через `llm-gateway`; основной суточный лимит и provider restrictions применяются.
- i18n `plan.*`, `common.*` для `ru`, `en`, `zh`; ошибки включают безопасный `rule_id`, не внутренние prompt/data.

## Зависимости

- `goals-onboarding`: `get_onboarding_context(user_id)`.
- `curriculum-upload`: `get_subjects_topics(user_id)`; priority weights.
- `schedule`: `get_busy_intervals(user_id, from, to) -> list[BusyInterval]` read-only и deadlines.
- `knowledge-check`: `get_mastery(user_id, topic_ids)` и мини-проверка.
- `subject-motivation`: deterministic `get_goal_link_score(subject_id, goal_version)`.
- `agent-tools`: `edit_plan` threshold, journal, confirmation and rollback.
- `llm-gateway`: `structured_complete(..., purpose="plan_decomposition", validation_retries=0)`.

## Критерии приёмки

- Дано свободное время, busy intervals и отдых, Когда строится план, Тогда ни один hard rule не нарушен, есть облегчённый день, а excess остается backlog.
- Дано pinned task, Когда приходит новый deadline или diff, Тогда задача не перемещена; при конфликте требуется решение владельца.
- Дано задача study отмечена done, Когда пользователь проходит мини-проверку, Тогда только успешная попытка ставит confirmed, повтор не начисляет второе evidence.
- Дано дерево тем достаточно детально, Когда создаётся неделя, Тогда LLM не вызывается.
- Дано генерация требует декомпозиции нескольких тем, Когда вызывается LLM, Тогда выполнен максимум один structured call и каждый итог проходит H01–H07.

## Трассировка

- `CRITERIA.md`: MVP-02, MVP-03, MVP-05, MVP-06, MVP-11.
- `QUALITY-RUBRIC.md`: QR-01—QR-06, QR-T01—QR-T04, QR-T10.
- `LEGAL.md`: §§3.1, 3.3, 3.4, 5.

## Реализация BE-12-11-003

- `plan_task` — нормализованная задача с версией, pin, статусом, source и `actual_minutes`.
- `plan_task_version` хранит снимки для rollback; rollback создаёт новую версию.
- `PATCH /plan/tasks/{id}` проверяет H01–H04 (интервал/длительность, busy, ночь, дневная ёмкость).
- `done` — самоотметка; `confirmed` требует evidence attempt и ждёт knowledge-check.
- Месячное представление агрегирует `plan_task` и недельные бюджеты; отдельный месячный
  генератор и `plan_proposal` остаются в следующих задачах.