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