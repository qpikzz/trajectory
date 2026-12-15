# DEV-03-008: запуск каркасов через Docker Compose

## Результат

- Добавлены Dockerfile frontend (сборка Vite и раздача собранной статики через nginx) и backend (FastAPI на Python 3.13 с зависимостями из `uv.lock`).
- Добавлен корневой `compose.yaml` с запуском обоих сервисов из корня репозитория одной командой: `docker compose up --build`.
- Порты опубликованы только на localhost: frontend `8080`, backend `8000`. PostgreSQL, продуктовые API и пользовательские сценарии не добавлялись.
- Обновлены инструкции в корневом README и README сервисов; запись задачи дополнена требованием общего запуска.

## Изменённые файлы

`compose.yaml`, `backend/Dockerfile`, `backend/.dockerignore`, `frontend/Dockerfile`, `frontend/.dockerignore`, `README.md`, `backend/README.md`, `frontend/README.md`, `openspec/work/TASKS.md`, `openspec/reports/sprint-3/README.md`.

## Проверки

- `docker compose config` — успешно, Compose-конфигурация разобрана.
- `npm run build` и `npm run lint` в `frontend/` — успешно.
- `docker compose up --build` — попытка запуска заблокирована: Docker CLI не может подключиться к Docker Engine (`dockerDesktopLinuxEngine` не запущен; Docker Desktop не обнаружен).
- Из-за недоступного Docker Engine сборка контейнеров, проверка HTTP-страниц и `docker compose ps` не выполнены. Фактический запуск Compose остаётся непроверенным.

## Безопасность и ограничения

- Секреты и зависимости приложения не добавлялись; конфигурация не передаёт переменные окружения с секретами.
- Контейнерные порты привязаны к loopback, поэтому Compose не публикует их напрямую во внешнюю сеть. Публичный VPS-деплой требует отдельной настройки reverse proxy и TLS.
- Авторизация и rate limiting неприменимы к текущему каркасу: пользовательские API и данные отсутствуют. Новые механизмы журналирования не добавлялись.
- Образы базовых Docker-образов используются по заданным тегам; аудит уязвимостей образов не запускался.
- Для остановки достаточно `docker compose down`; постоянных томов или данных БД эта конфигурация не создаёт.
- Блок оставлен `in progress` до запуска `docker compose up --build` на машине с доступным Docker Engine и проверки обоих сервисов.

# DEV-03-009: минимальные CI-проверки проекта

## Результат

- Добавлен GitHub Actions workflow для push в `main`, pull request и ручного запуска.
- CI запускает unit-тесты проверок, шаблонный поиск секретов (кроме файла `.env`), проверку Compose-сети, а затем строит и запускает приложение и проверяет HTTP-ответы frontend и backend.
- Compose-проверка запрещает сервисам БД опубликованные порты, `network_mode` и любые сети, не помеченные `internal: true`. В текущем Compose базы нет, поэтому CI сообщает, что проверка БД неприменима.
- В сборку frontend включены lint и production build.
- Автоматический deploy не настроен: целевой сервер и источник deploy credentials не определены.

## Изменённые файлы

`.github/workflows/ci.yml`, `.github/scripts/check_secrets.py`, `.github/scripts/check_compose.py`, `.github/scripts/test_ci_checks.py`, `frontend/Dockerfile`, `README.md`, `openspec/NAVIGATION.md`, `openspec/work/TASKS.md`, `openspec/reports/sprint-3/README.md`.

## Проверки

- `python -m unittest discover -s .github/scripts -p "test_*.py" -v` — успешно, 5 тестов.
- `python .github/scripts/check_secrets.py` — успешно, совпадений с настроенными шаблонами нет; `.env` исключён.
- `python .github/scripts/check_compose.py` — успешно; БД в текущей конфигурации не объявлена, проверка изоляции неприменима.
- `docker compose config` — успешно.
- `npm run build` и `npm run lint` в `frontend/` — успешно.
- `docker compose up --build` и HTTP smoke tests — не выполнены: локальный Docker Engine недоступен. Workflow ещё нужно исполнить после push/создания PR.

## Безопасность и ограничения

- Поиск выполняется собственным скриптом на CI runner без внешних secret-scanning actions и не выводит значения совпадений; `.env` исключён, текстовые файлы (включая `.env.example`) сканируются, бинарные файлы и каталоги сборки/зависимостей пропускаются.
- Детектор эвристический: ищет заданные форматы токенов, приватные ключи, URL credentials и quoted credential assignments; он не доказывает отсутствие неизвестных форматов секретов.
- Секреты и зависимости приложения не добавлялись; в GitHub Actions ограничены права до `contents: read`, checkout action закреплён по commit SHA.
- Данные БД не создаются; авторизация/rate limiting/журналирование приложения неприменимы к текущему каркасу. Откат — удалить workflow и скрипты, вернуть frontend Dockerfile к одному build шагу.
- Проверка реальной сборки и запуска в CI остаётся непроверенной до выполнения workflow в GitHub Actions.

# DEV-03-010: корневой .gitignore

- Добавлен корневой `.gitignore` для файлов окружения (с исключением `.env.example`), зависимостей, артефактов сборки, Python-кэша, временных файлов и системных/IDE-файлов.
- Явно добавлено правило `temp/`.
- Проверка: содержимое `.gitignore` просмотрено; тесты и сборки не запускались, так как изменён только файл исключений Git.
- Секреты и зависимости не добавлялись; откат — удалить корневой `.gitignore`.

# BE-13-12-001: Progress-stats — активность, heatmap, граф

## Цель и результат

Реализован backend приватной статистики обучения по `work/modules/progress-stats.md` и `work/api/stats.md`: `GET /api/v1/stats/summary`, `/mastery`, `/plan-actual`, `/activity`, `/check-trend`, `/note-graph` и `PUT /api/v1/stats/rest-reports/{plan_task_id}`.

- Добавлены модели `daily_activity` (PK `user_id+date`), `daily_activity_event` (идемпотентный журнал source event), `plan_rest_report` и `stats_cache` (`backend/src/trajectory_backend/stats_models.py`).
- Миграция `backend/migrations/versions/0028_progress_stats.py`: таблицы, индексы, `ENABLE`/`FORCE ROW LEVEL SECURITY` и owner-политики для PostgreSQL; downgrade удаляет таблицы.
- `daily_activity` пересобирается на сервере из confirmed evidence: подтверждённые учебные `plan_task` (дата — локальная дата evidence-attempt, иначе `ends_at`) и завершённые `check_attempt`, не использованные как evidence плана. Сообщения чата, просмотры, `rest`, `done` без evidence и `skipped` не учитываются. Повторный запрос не увеличивает count, удаление evidence удаляет событие.
- Summary: mastery average/coverage по каталогу тем, weekly completion по периоду, rest self-report, streak по последовательным локальным дням, кэш `stats_cache` по ключу `(user_id, period)` с `data_version` из версий источников.
- Plan vs fact: `planned_minutes` из плана, `reported_actual_minutes` — сумма только введённого пользователем `actual_minutes`; если отчётов нет, возвращается `null`, не `0`.
- Heatmap: 52 недели по локальным датам пользователя (`user_settings.timezone`, иначе `SCHEDULE_TIMEZONE`), только подтверждённые действия.
- Граф: только `note_link` текущего пользователя, узлы note/document без тела и markdown, broken-link статусы, обход от `root_id` с ограничением глубины/узлов/рёбер, чужие и удалённые узлы не раскрываются, `root_id` чужого узла → `404`.
- Лимиты и ошибки: `STATS_RANGE_LIMIT` (422), `STATS_GRAPH_LIMIT` (413), `STATS_BUDGET_EXCEEDED` (503), `VALIDATION_ERROR` (422), `RATE_LIMITED` (429), `NOT_FOUND` (404). Все ответы `Cache-Control: no-store`, применён `RATE_STATS_READ` (read) и отдельный bucket записи rest-отчёта.
- Конфиг: `RATE_STATS_READ`, `STATS_MAX_RANGE_DAYS`, `STATS_HEATMAP_WEEKS`, `STATS_GRAPH_NODE_LIMIT`, `STATS_GRAPH_EDGE_LIMIT`, `STATS_GRAPH_DEPTH_MAX`, `STATS_RESPONSE_BUDGET_MS`, `STATS_RESPONSE_BYTES_MAX`, `STATS_CACHE_TTL`, `STATS_PAGE_SIZE`; роутер зарегистрирован в `main.py`, модели импортируются в `init_models`.

## Отклонения от спеки и ограничения

- В текущем `replace_week_tasks` rest-окна не сохраняются как `plan_task` с `kind="rest"`, поэтому rest self-report привязан к окнам из `WeeklyPlan.confirmed.rest_windows`: id окна — детерминированный UUID от `(week_start, index)`. Контракт `plan_rest_report.plan_task_id` и `PUT /rest-reports/{id}` сохранён как строковый ключ; legacy-задача `plan_task.kind="rest"` этим путём не поддерживается.
- `mastery` и `check-trend` не имеют исторических снимков mastery, поэтому `trend` в ответе всегда `null` (честное unknown), а `mastery` в `check-trend` — среднее текущих значений тем попытки.
- Конфликт `If-Match` для rest-отчёта возвращает `409 STATS_VERSION_CONFLICT` (в списке ошибок контракта отдельного кода нет; использован по аналогии с другими модулями).
- Проверка RLS-политик и миграции на PostgreSQL в Compose не выполнена: Docker Engine недоступен. На SQLite RLS не применяется.

## Затронутые файлы

`backend/src/trajectory_backend/stats_models.py`, `services/stats.py`, `routers/stats.py`, `config.py`, `db.py`, `main.py`, `backend/migrations/versions/0028_progress_stats.py`, `backend/tests/test_stats.py`, `openspec/work/TASKS.md`, этот отчёт.

## Проверки

- `uv run pytest tests/test_stats.py -q` — 7 passed.
- `uv run pytest -q` — 279 passed.
- `uv run alembic upgrade head` → `downgrade 0027_merge_deletion_billing` → `upgrade head` на временной SQLite — head `0028_progress_stats`, ошибок нет.
- `python .github/scripts/check_secrets.py` — секретов не найдено.
- Docker/PostgreSQL-проверки выполнены позже на чистом PostgreSQL 16: `alembic upgrade head` → `0028_progress_stats`, `alembic check` — без расхождений, `downgrade 0027` → `upgrade head` без ошибок; RLS `ENABLE`/`FORCE` и политика `user_owner` подтверждены на четырёх таблицах. Compose после сброса устаревшего `postgres-data` поднимается: `migrate` exited 0, backend/frontend healthy.

## Сверка с main

- Первая сверка: `origin/main` ушёл вперёд на 3 коммита (`8666ba5`, `6840ed3`, `1108050`) от `9659f63`; выполнен fast-forward merge без конфликтов.
- Повторная сверка: подтянуты `f115492` / `95dd5fc` (`FE-14-11-006`, knowledge-check UI). Конфликт был только в `openspec/work/TASKS.md` (статусы `FE-14-11-006` и `BE-13-12-001`); разрешён: `FE-14-11-006` — `done` из `main`, `BE-13-12-001` — `review` (наша работа). Другие файлы `main` слились автоматически.
- Коммиты, push и PR агентом не выполнялись.

## Безопасность

1. **Тесты:** изоляция пользователей (activity и summary B не содержат данных A), чужая ссылка/чужой `root_id` → 404, чат и неподтверждённые задачи не меняют activity, `actual_minutes` без отчёта = `null`, лимиты range/graph/page, версия rest-отчёта, CSRF и владение окном.
2. **Сценарии атак:** IDOR через `user_id` — только `user_id` из сессии и RLS; фарм heatmap — источник только confirmed evidence; утечка графа — owner-scoped `note_link`, отсутствие тела/markdown, чужие узлы исключены; утечка кэша — ключ `(user_id, period)`; DoS — лимиты диапазона, узлов/рёбер/глубины и time/bytes budget; cross-user rest-report → 404.
3. **Секреты:** не добавлялись; новые переменные окружения — только имена `STATS_*` и `RATE_STATS_READ`.
4. **Библиотеки:** зависимости не менялись.
5. **Откат:** `alembic downgrade 0027_merge_deletion_billing` удаляет таблицы статистики; данные пользователей в плане, knowledge-check и заметках не меняются.
6. **Чек-лист:** авторизация — сессия + owner predicate + RLS; лимиты — rate limit и `STATS_*`; журналирование — payload ответов не логируется.

## Следующие шаги

- Проверить миграцию `0028` и RLS на PostgreSQL в Compose/CI.
- Реализовать UI `/progress` в `FE-14-12-003` на этих контрактах.