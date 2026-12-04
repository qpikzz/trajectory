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