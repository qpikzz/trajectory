# Модуль progress-stats — статистика и граф учебных связей

## Назначение

Показывает приватную сводку обучения за неделю, месяц и всё время: mastery, подтверждённое выполнение плана, самоотчёт об отдыхе, серии дней, динамику проверок, план/факт и граф ссылок заметок/документов.

## Границы

Не входит: формирование плана, изменение mastery, выдача достижений, публикация профиля, сбор фоновой телеметрии. Heatmap на публичном/личном профиле остаётся будущей функцией; в MVP она есть только на `/progress`.

## Роли и доступ

- Только `user` читает собственные aggregates и graph; `user_id` из сессии, чужой ID → `404 NOT_FOUND`.
- Публичный профиль и витрина не получают stats, цели, проверочные ответы, минуты и граф без отдельного согласия/контракта.
- `admin` не получает содержимое ответов или пользовательского графа через аналитический интерфейс.

## Сценарии

1. Пользователь выбирает период `week|month|all_time`.
2. KPI показывают средний mastery с coverage, weekly completion, сообщённое соблюдение отдыха и streak из подтверждённых действий.
3. Табличные и графические представления показывают mastery по предметам/темам, дневные planned vs reported minutes и динамику knowledge-check.
4. Heatmap показывает 52 недели `daily_activity` по локальным датам и только подтверждённым учебным действиям.
5. Граф строится по сущности `note_link`: note и document IDs как nodes, link edges как relationships; фильтр/лимит узлов, клик открывает собственный узел через notes/storage.
6. Новому пользователю возвращаются корректные empty states, нулевые агрегаты с coverage=0 и пустой graph.

## Правила и валидация

- Все вычисления — параметризованный SQL на сервере; LLM не используется. В запросах обязательны RLS и predicate текущего session `user_id`.
- Средний mastery — агрегат текущих topic mastery с `assessed_topics/total_topics`, неоценивавшиеся темы обозначаются как нет данных.
- Weekly completion = подтверждённые учебные plan tasks ÷ учебные plan tasks, запланированные на период; `rest`, `skipped`, несданные и `done` без evidence не засчитываются как подтверждённые.
- Rest adherence — self-report: доля plan rest windows, которые сам пользователь отметил соблюдёнными. Это не сенсорное/фоновое наблюдение, не подтверждённое состояние здоровья и не основание награды само по себе.
- Plan vs fact: planned minutes берутся из плана; actual minutes — только опционально введённые пользователем при закрытии задачи, без таймера и автоматического отслеживания. Сводка явно именует фактическое время как user-reported; null не трактуется как 0.
- Streak — число последовательных локальных дней с ≥1 confirmed educational action; без подтверждённого действия день пропускается. Не считать сообщения, просмотры, потраченные часы или rest.
- `daily_activity(user_id,date,count)` обновляется идемпотентно из подтверждённых evidence, уникальность по source event. Повтор event не увеличивает count.
- Source event хранится в `daily_activity_event` с уникальностью `(user_id, source_type, source_id)`: подтверждённый учебный `plan_task` и завершённый `check_attempt`, не использованный как evidence плана; `daily_activity` пересобирается из журнала.
- Rest self-report в текущей реализации привязан к окнам из `WeeklyPlan.confirmed.rest_windows`; идентификатор окна — детерминированный UUID от `(week_start, index)`.
- `mastery` не хранит историю, поэтому `trend` возвращается как `null` (unknown), а не вычисляется задним числом.
- Heatmap охватывает `STATS_HEATMAP_WEEKS=52` (заглушка, задаёт аналитик); она показывает интенсивность, но не оценивает качество/личность и не публикуется автоматически.
- Graph only reads current user's `note_links`; dangling target отображается как broken-link node/state. Ограничения `STATS_GRAPH_NODE_LIMIT`, `STATS_GRAPH_EDGE_LIMIT`; обход ограничен числом узлов/глубиной.
- Кэш private per-user, инвалидируется при подтверждении attempt/task, изменении плана, link или rest self-report. Если SQL budget exceeded, сервер возвращает явный 503/429, не подменяет данные success-shaped ответом.
- Период всегда ограничен `STATS_MAX_RANGE_DAYS`; сортировка и pagination стабильны.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `daily_activity` | user_id, date, count, version | date — локальная дата пользователя; только confirmed evidence; unique(user_id, date) |
| `stats_cache` | user_id, period_key, data_version, payload, expires_at | RLS; private cache |
| `plan_rest_report` | user_id, plan_task_id, kept, reported_at | user self-report, one current report per window |
| `plan_task.actual_minutes` | existing plan field, integer/null | only self-reported; no passive tracking |
| `note_link` | source note, target ID/type, status | read-only owner graph source |

Все остальные агрегаты вычисляются из `knowledge-check`, `study-plan`, `schedule`, `notes` и `achievements`; копии пользовательских ответов в статистику не дублируются.

## Состояния и переходы

Query: `loading → ready|empty|limited|error`; cache `valid → invalidated → refreshed`. `daily_activity` increases only after unique confirmed event. A user correction to rest report replaces its current value with audit version; it does not create XP/achievement by itself.

## Безопасность

Результаты обучения и graph — персональные данные. Запросы агрегируют на сервере без выдачи чужих IDs; raw question answers и goal texts не входят в stats. Приватный no-store response; PWA Service Worker не кэширует. Ссылки graph проходят owner authorization при открытии; лимиты защищают от тяжёлых запросов. Логи содержат duration/status, не payload.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| IDOR/межпользовательская агрегация | session user_id + RLS | канареечные action user A не появляются у B | stats-isolation |
| Фарм heatmap сообщениями | источник только confirmed evidence | массовые chat events оставляют daily_activity неизменным | stats-integrity |
| Утечка через граф | owned note_links, reauthorize on click | cross-user node/edge скрыт и открытие → 404 | graph-security |
| Утечка через cache | user + period + data_version ключ | cache key пользователя B не отдаёт A | stats-cache |
| Вредная inference из времени | actual time opt-in/manual; no tracking | без user report значение остаётся null | stats-privacy |
| DoS тяжёлыми агрегациями | range, graph, response/time budget | over-limit query returns documented limit error | stats-limits |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | чужой/несуществующий node | `common.not_found` |
| `STATS_RANGE_LIMIT` | период больше максимального | `stats.range_limit` |
| `STATS_GRAPH_LIMIT` | node/edge limit превышен | `stats.graph_limit` |
| `STATS_BUDGET_EXCEEDED` | SQL/response budget исчерпан | `stats.unavailable` |
| `RATE_LIMITED` | частота запросов превышена | `common.rate_limited` |
| `VALIDATION_ERROR` | период/filter некорректен | `common.validation_error` |

## Нефункциональные требования

- Конфиг: `RATE_STATS_READ`, `STATS_MAX_RANGE_DAYS`, `STATS_HEATMAP_WEEKS`, `STATS_GRAPH_NODE_LIMIT`, `STATS_GRAPH_EDGE_LIMIT`, `STATS_GRAPH_DEPTH_MAX`, `STATS_RESPONSE_BUDGET_MS`, `STATS_RESPONSE_BYTES_MAX`, `STATS_CACHE_TTL`, `STATS_PAGE_SIZE`.
- Server-side SQL aggregates; query plans and indexes keyed by user/date; cache invalidation from source version events.
- LLM вызовов нет. Пользовательские строки интерфейса — `progress.*`, `common.*` i18n `ru`, `en`, `zh`.
- Для графиков обязательны доступные таблицы-альтернативы, подписи, текстовые пустые состояния и управление с клавиатуры.

## Зависимости

- `knowledge-check`: mastery и attempt history.
- `study-plan`: tasks, confirmed evidence, плановые/отчитанные минуты, rest windows.
- `schedule`: timezone/period boundaries.
- `notes`: `note_link`, owned note/document node resolver.
- `achievements`: earned status/level; no access to public profile.
- `auth`: session and plan limits.

## Критерии приёмки

- Дано новый профиль, Когда открывается любая вкладка периода, Тогда отображается корректный empty state без выдуманных данных.
- Дано сообщения чата без confirmed event, Когда пересчитывается daily_activity, Тогда count не изменяется.
- Дано фактическое время отсутствует, Когда строится план-факт, Тогда actual отображается как unknown, не как ноль.
- Дано граф с чужой ссылкой, Когда запрашиваются nodes/edges, Тогда чужой узел исключён, а прямое открытие возвращает 404.
- Дано превышен range/graph limit, Когда отправлен запрос, Тогда API возвращает явный код лимита.

## Трассировка

- `CRITERIA.md`: MVP-05, MVP-08, MVP-10, MVP-11.
- `QUALITY-RUBRIC.md`: QR-05, QR-T03, QR-T04, QR-T11.
- `LEGAL.md`: §§3.1, 3.4, 4, 5.
