# trajectory backend

FastAPI-backend персонального ИИ-наставника **trajectory**: авторизация, онбординг, чаты и ИИ-агент, заметки, виртуальное хранилище, расписание, учебный план, проверка знаний, гайд, профиль, настройки, приватность и тарифы.

## Стек

- Python 3.13, FastAPI, SQLAlchemy 2 async, Alembic, Pydantic Settings, `uv`.
- **PostgreSQL 16** в Compose и production-сценарии.
- **SQLite** (`sqlite+aiosqlite`) только для тестов и отдельного локального запуска.
- Адаптер OpenRouter (только бесплатные модели `:free`), локальные lexical-эмбеддинги и RAG-индексация документов, ограниченные agent-tools с подтверждениями и откатом.
- Почта: `MailSender` с `mailpit` (dev) и SMTP-провайдером.
- Изолированный `document-worker` для обработки загруженных документов.

## Запуск

### В Docker Compose

Инструкция по `.env` и запуску всех сервисов — в [корневом README](../README.md#быстрый-старт-в-docker-compose).

Backend доступен на `http://localhost:8000`, Swagger — на `http://localhost:8000/docs`.

### Локально

```powershell
uv sync --locked
uv run uvicorn trajectory_backend.main:app --reload
```

По умолчанию `DATABASE_URL` указывает на SQLite. Для PostgreSQL укажи URL роли приложения и предварительно примени миграции ролью мигратора:

```powershell
uv run alembic upgrade head
```

## PostgreSQL в Compose

Контейнер `postgres` поднимает базу `trajectory` в томе `postgres-data`. При первой инициализации `trajectory_admin` создаёт роли:

- `trajectory_migrator` — владеет таблицами и применяет Alembic;
- `trajectory_app` — читает и изменяет данные без права создавать объекты в `public` и без `BYPASSRLS`.

Backend стартует после успешного завершения сервиса `migrate`. В PostgreSQL схему ведёт Alembic; backend не создаёт таблицы при старте. RLS включена на таблицах с `user_id`.

Проверка после запуска Compose (PowerShell из корня):

```powershell
docker compose ps -a
docker compose run --rm --no-deps migrate /app/.venv/bin/alembic current
docker compose run --rm --no-deps migrate /app/.venv/bin/alembic check
docker compose exec -T postgres psql -U trajectory_admin -d trajectory -c '\dn+'
docker compose exec -T postgres psql -U trajectory_admin -d trajectory -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
Get-Content .github/scripts/smoke_postgres.py -Raw | docker compose exec -T backend /app/.venv/bin/python -
```

Ожидается завершение `migrate` с кодом `0`, ревизия `head` в `alembic current` и сообщение `PostgreSQL smoke passed`. Smoke-скрипт предназначен для локального тестового Compose: он создаёт синтетические аккаунты и удаляет их после проверки.

Пароли из `.env` применяются при первом создании тома. Для существующего тома меняй пароли ролей в PostgreSQL и обновляй `.env` согласованно. `docker compose down` сохраняет том PostgreSQL.

## Тесты

```powershell
uv run pytest -q
```

Тесты используют временную SQLite-базу и не обращаются к внешним сервисам. В CI дополнительно выполняются `alembic upgrade head` и `alembic check` на SQLite.

## Реализованные API-области

- **Auth**: регистрация с кодом подтверждения email, вход, 2FA, восстановление/смена пароля, доверенные устройства, сессии, CSRF, bootstrap администратора.
- **Onboarding**: справочники, состояние и ответы анкеты, LLM-подсказки цели и уточнения, завершение и повторный запуск.
- **Guide**: `GET /api/v1/guide/me`, `POST /start|skip|dismiss|restart|route-open`; прогресс на серверных событиях, без начисления монет.
- **Profile / Settings / Privacy**: профиль, темы, аватары, публичная ссылка, предпочтения, смена email, согласия, удаление аккаунта.
- **Storage**: виртуальное дерево, папки и метаданные, загрузка документов, квоты, индексация, системные файлы, экспорт и одноразовые ссылки.
- **Notes**: CRUD, Markdown-безопасность, ETag/`If-Match`, wiki-ссылки, backlinks, версии и restore, поиск.
- **Chats / AI**: менеджер чатов и сообщений, поток SSE или JSON, лимиты LLM и usage, подтверждение/откат agent-actions, сохранение сообщения в заметку.
- **Curriculum / Schedule / Plan**: предметы, семестры, расписание, дедлайны, недельный план, задачи и мини-проверки.
- **Knowledge-check**: темы, mastery, сессии, ответы, завершение и попытки.
- **Billing**: тарифы, текущий план и изменение плана администратором.
- **Mail**: шаблоны писем `ru`/`en`/`zh`, Mailpit в dev и SMTP в production.

Контракты и ограничения по каждому блоку — в [`openspec/work/api/`](../openspec/work/api/).

## Конфигурация

Переменные читаются через `pydantic-settings`; полный перечень с значениями по умолчанию — в `src/trajectory_backend/config.py`, пример — в [`.env.example`](../.env.example).

| Группа | Примеры переменных |
|---|---|
| Приложение | `APP_ENV`, `DATABASE_URL`, `APP_DEFAULT_LOCALE`, `APP_PUBLIC_URL`, `ALLOWED_ORIGINS` |
| Auth | `AUTH_HMAC_KEY`, `AUTH_2FA_ENABLED`, `AUTH_CODE_*`, `AUTH_SESSION_*`, `AUTH_ENABLE_TEST_REGISTRATION` |
| Почта | `MAIL_PROVIDER`, `MAIL_SMTP_HOST/PORT/USERNAME/PASSWORD/STARTTLS/SSL`, `MAIL_FROM_*`, `MAIL_DAILY_QUOTA` |
| LLM | `OPENROUTER_API_KEY`, `OPENROUTER_TIMEOUT_SECONDS`, `LLM_MODEL_FREE/PLUS/PRO` (`:free`), `LLM_EMBEDDING_MODEL`, `PRIVACY_CROSS_BORDER_VERSIONS`, `LLM_KEY_KEK`, `LLM_KEY_KEK_VERSION` |
| Storage / notes | `STORAGE_*`, `STORAGE_DOCUMENT_ROOT`, `NOTE_*`, `NOTES_PAGE_SIZE` |
| Лимиты и тарифы | `PLAN_*`, `LLM_*_TOKENS_*`, `CHAT_*`, `RATE_*`, `KNOWLEDGE_*` |
| Приватность | `PRIVACY_*`, `AUTH_PD_DOCUMENT_VERSION`, `AUTH_TERMS_DOCUMENT_VERSION` |

Для production задай стабильный `AUTH_HMAC_KEY` для всех процессов, доверенные origin в `ALLOWED_ORIGINS`, реальные версии юридических документов и рабочий почтовый провайдер. Модели OpenRouter задаются окружением и обязаны заканчиваться на `:free`; RAG использует локальные эмбеддинги, поскольку OpenRouter не предоставляет embeddings API.

## Почта

В Compose письма складываются в Mailpit: SMTP `mailpit:1025`, веб-интерфейс `http://127.0.0.1:8025`. Без Compose укажи `MAIL_PROVIDER=mailpit` и локальный SMTP либо настрой `MAIL_PROVIDER=smtp`.

Шаблоны писем лежат в `src/trajectory_backend/locales/{ru,en,zh}/emails.json`. Ошибка доставки не раскрывается клиенту; коды подтверждения не попадают в логи. Постоянная очередь повторной доставки `deferred`-писем пока не реализована.

## Ограничения

- Production reverse proxy, TLS и автоматический деплой на VPS в репозитории не настроены.
- `document-worker` рассчитан на запуск в Compose/Linux с изоляцией без сети; приёмка на целевом окружении остаётся отдельной задачей.
- Для реального вызова OpenRouter нужны согласия пользователя (`ai_provider_processing` и `cross_border_transfer`), настроенные бесплатные модели `:free` и учёт usage; без `OPENROUTER_API_KEY` используются mock/тестовые провайдеры.
- Часть продуктовых модулей (прогресс, достижения, кошелёк, админка) ещё в разработке по плану `openspec/work/TASKS.md`.
