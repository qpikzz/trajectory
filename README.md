<div align="center">
  <img src="frontend/public/brand/logo-full.svg" alt="trajectory" width="320">
</div>

# trajectory

> **Персональный ИИ-наставник для студентов.** Помогает связывать учёбу с личными и профессиональными целями, планировать нагрузку и отдых, разбираться в материале и отслеживать подтверждённый прогресс — без выдачи готовых ответов за пользователя.

## Содержание

- [О проекте](#о-проекте)
- [Что реализовано](#что-реализовано)
- [Технологический стек](#технологический-стек)
- [Архитектура](#архитектура)
- [Быстрый старт в Docker Compose](#быстрый-старт-в-docker-compose)
- [Локальная разработка](#локальная-разработка)
- [Проверки и CI](#проверки-и-ci)
- [PWA и доступность](#pwa-и-доступность)
- [Конфигурация](#конфигурация)
- [Деплой](#деплой)
- [Текущие ограничения](#текущие-ограничения)
- [Структура репозитория](#структура-репозитория)
- [Документация](#документация)

---

## О проекте

**trajectory** — EdTech-продукт для студентов младших курсов, которым нужно освоиться с новыми дисциплинами, заданиями и самостоятельным планированием.

Наставник должен помогать учиться, а не подменять обучение:

- объяснять связь дисциплин с жизненными и профессиональными ориентирами;
- помогать планировать месяц и неделю с учётом дедлайнов, нагрузки и отдыха;
- объяснять материал, задавать вопросы и проверять понимание;
- показывать только подтверждённый прогресс и честные состояния при отсутствии данных.

Подробные требования и критерии MVP:

- [`openspec/specs/PRODUCT.md`](openspec/specs/PRODUCT.md)
- [`openspec/specs/CRITERIA.md`](openspec/specs/CRITERIA.md)
- [`openspec/specs/ARCHITECTURE.md`](openspec/specs/ARCHITECTURE.md)

## Что реализовано

| Область | Фактическое состояние |
|---|---|
| **Авторизация** | Регистрация с подтверждением email, вход, 2FA по коду из письма, восстановление и смена пароля, доверенные устройства, сессии, CSRF, Argon2id-хеши паролей, bootstrap администратора |
| **Анкета и онбординг** | Пошаговая анкета с сохранением прогресса, справочники интересов/целей, LLM-подсказки и уточнения, сводка и повторное прохождение |
| **Гайд первого запуска** | Тур «С чего начать» после анкеты: чат с наставником, первое сообщение, обзор разделов SideBar; подтверждение шагов серверными событиями, повторный запуск из настроек, без начисления монет |
| **SideBar и оболочка** | Три режима навигации — «Элементы», «Хранилище», «Чаты», поиск `Ctrl/Cmd+K`, открытые вкладки (до 12), изменяемая ширина 232–384 px, рейка 72 px, мобильный drawer, меню пользователя |
| **Главная** | Мини-профиль, быстрые действия, «Следующий шаг» или «Сегодня», статистика, «Продолжить обучение», блоки «План / Баланс / Навыки»; пустые блоки скрываются, фиктивные нули не подставляются |
| **ИИ-наставник и чаты** | Обязательный чат с наставником, дополнительные чаты по темам и предметам, история, SSE-поток с JSON-fallback, лимиты и usage, подтверждение и откат действий агента, сохранение ответа в заметку |
| **Хранилище** | Виртуальный диск: папки, заметки, документы; загрузка drag-and-drop, очередь и статусы обработки, квоты, теги и предметы, выбор иконки, системные файлы, экспорт, скачивание документов |
| **Заметки** | Редактор Milkdown, автосохранение с ETag/`If-Match`, разрешение конфликтов, wiki-ссылки `[[...]]` и `[[doc:...]]`, backlinks, история версий и откат, поиск |
| **Расписание и предметы** | Ручное ведение предметов, семестров, расписания, дедлайнов и учебных планов; генерация недельного плана и работа с задачами |
| **Проверка знаний** | Выбор тем, сессии с вопросами разных форматов, ответы и завершение, mastery до/после, evidence и история попыток |
| **Профиль и настройки** | Темы и аватары, витрина профиля, публичная ссылка `/p/:token`, предпочтения, смена email, управление сессиями, согласия, экспорт и удаление аккаунта |
| **Тарифы** | Публичная страница `/plans`, тарифный badge и применение лимитов плана |
| **Локализация и дизайн** | Русский, английский и китайский (`ru`, `en`, `zh`), светлая/тёмная/системная тема, дизайн-токены, проверки контраста, клавиатурная доступность |
| **PWA** | Установка через манифест, статическая offline-страница, Service Worker без кэширования API и приватных данных |

> Часть маршрутов пока отображает заглушку и находится в разработке: `/progress`, `/achievements`, `/shop`, `/admin`, `/curriculum/import`. Это отражено в [`openspec/work/TASKS.md`](openspec/work/TASKS.md); README не выдаёт их за готовые.

## Технологический стек

| Слой | Технологии |
|---|---|
| **Frontend** | React 19, TypeScript 7, Vite 8, Tailwind CSS 4, `vite-plugin-pwa`, Milkdown, `react-markdown`, Vitest, Testing Library, oxlint |
| **Backend** | Python 3.13, FastAPI, SQLAlchemy 2 async, Alembic, Pydantic Settings, `uv`, `asyncpg`, `aiosqlite` |
| **База данных** | **PostgreSQL 16** в Compose и production-сценарии, роли `trajectory_admin` / `trajectory_migrator` / `trajectory_app`, RLS на пользовательских таблицах. **SQLite** используется только для тестов и отдельного локального запуска |
| **ИИ и RAG** | Адаптер OpenRouter (только бесплатные модели `:free`), реестр моделей по тарифам, локальные lexical-эмбеддинги для RAG, ограниченный набор agent-tools с подтверждениями и откатом, `MockLLMProvider` для тестов |
| **Почта** | `MailSender` с провайдерами `mailpit` (dev) и SMTP, шаблоны писем на трёх языках |
| **Обработка документов** | Отдельный `document-worker`: изолированный контейнер без сети, read-only rootfs, разбор и подготовка индексации |
| **Frontend-раздача** | Nginx в Docker, SPA fallback, проксирование `/api/` на backend |
| **Развёртывание** | Docker Compose для локального и приближенного к production запуска; CI GitHub Actions |

Минимальные версии окружения для локальной разработки: Node.js 24 и Python 3.13 с `uv 0.12.2`. Зависимости зафиксированы в `frontend/package-lock.json` и `backend/uv.lock`.

## Архитектура

```text
┌──────────────────────────────┐
│  Браузер / установленная PWA │
└──────────────┬───────────────┘
               │ HTTP :8080
┌──────────────▼───────────────┐
│ frontend: Nginx + React SPA  │
│  /api/ → backend:8000        │
└──────────────┬───────────────┘
               │ FastAPI /api/v1
┌──────────────▼───────────────┐       ┌────────────────────┐
│ backend: FastAPI             │──────▶│ PostgreSQL 16      │
│ auth, чаты, план, заметки,   │       │ (internal network) │
│ storage, guide, billing, ... │       └────────────────────┘
└───────┬──────────────┬───────┘
        │              │
        │              ├────▶ OpenRouter API / SMTP
        │              │
┌───────▼────────┐  ┌──▼─────────────────────┐
│ document-worker│  │ document-* volumes     │
│ без сети       │  │ objects/incoming/results│
└────────────────┘  └────────────────────────┘
```

- Все пользовательские данные привязаны к `user_id` из серверной сессии; RLS включена на таблицах с `user_id`.
- Изменяющие запросы требуют CSRF-токен и проверку Origin/Referer.
- Миграции применяет отдельная роль `trajectory_migrator`; backend работает под `trajectory_app` без прав на создание объектов и без `BYPASSRLS`.
- Service Worker кэширует только статические ассеты и offline-страницу, не API-ответы и не приватный контент.

## Быстрый старт в Docker Compose

### Требования

- Docker Desktop / Docker Engine с плагином Compose;
- свободные локальные порты `8000`, `8080`, `8025` (и `1025` для Mailpit).

### 1. Подготовить `.env`

Перед первым запуском создай `.env` в корне репозитория. Блок ниже генерирует три независимых пароля и не перезаписывает существующий файл:

```powershell
if (!(Test-Path .env)) {
    $names = 'ADMIN', 'MIGRATOR', 'APP'
    $names | ForEach-Object {
        "TRAJECTORY_DB_${_}_PASSWORD=$([guid]::NewGuid().ToString('N'))"
    } | Set-Content -Encoding ascii .env
}
```

Остальные переменные при необходимости добавь по образцу [`.env.example`](.env.example). Пароли БД должны быть безопасными hex-значениями для подстановки в URL подключения.

### 2. Запустить сервисы

```powershell
docker compose up --build -d
```

| Сервис | Адрес / назначение |
|---|---|
| Frontend | <http://localhost:8080> |
| Backend API | <http://localhost:8000> |
| Swagger / OpenAPI | <http://localhost:8000/docs> |
| Mailpit UI | <http://127.0.0.1:8025> |
| PostgreSQL | только внутренняя сеть Compose, наружу не публикуется |

Проверка состояния и логов:

```powershell
docker compose ps -a
docker compose logs --tail 100 backend
docker compose down            # остановка с сохранением тома PostgreSQL
```

> Compose стартует с чистой PostgreSQL в томе `postgres-data`. Старый локальный файл `backend/data/trajectory.db` не импортируется: для проверки создай новый аккаунт. В dev-режиме Compose доступна тестовая регистрация без реальной почты; письма приходят в Mailpit.

Проверка миграций и ролей описана в [`backend/README.md`](backend/README.md).

## Локальная разработка

### Frontend

```powershell
cd frontend
npm ci
npm run dev
```

Dev-сервер доступен на `http://localhost:5173` и проксирует `/api` на `http://127.0.0.1:8000`. Служебная страница UI-кита: `http://localhost:5173/dev/ui-kit`.

```powershell
npm run lint       # oxlint + проверки токенов и контраста
npm run test       # Vitest + Testing Library
npm run build      # tsc -b && vite build
npm run verify     # lint + test + build
```

### Backend

```powershell
cd backend
uv sync --locked
uv run uvicorn trajectory_backend.main:app --reload
```

Для локального запуска без PostgreSQL можно использовать SQLite-URL из `DATABASE_URL` (значение по умолчанию — `sqlite+aiosqlite:///./trajectory.db`). Это удобно для тестов, но production-сценарий и Compose работают на PostgreSQL.

```powershell
uv run alembic upgrade head
uv run pytest -q
```

Тесты backend используют временную SQLite-базу и не обращаются к внешним сервисам.

## Проверки и CI

Workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) запускается на push в `main`, pull request и вручную.

| Job | Что проверяет |
|---|---|
| `frontend` | `npm ci`, `npm run lint` (включая токены и контраст), компонентные тесты, production-сборку |
| `backend` | `uv sync --locked`, миграции Alembic на SQLite, `alembic check`, `pytest` |
| `verify` | тесты CI-скриптов, скан секретов, изоляцию сети PostgreSQL, сборку и запуск Compose, миграции и HTTP-доступность сервисов, smoke-тест PostgreSQL под ролью приложения, отсутствие приватного контента в логах |

Скрипты проверок находятся в `.github/scripts/`. Автоматический деплой на VPS в CI пока не настроен.

## PWA и доступность

- Манифест задаёт `display: standalone`, иконки и стартовый маршрут `/`.
- Service Worker регистрируется в режиме `prompt`, не кэширует API, авторизованные HTML/JSON, заметки, чаты и документы.
- Precache ограничен `offline.html` и статическими ассетами сборки; при отсутствии сети навигация открывает локализованную offline-страницу.
- Выход из аккаунта очищает пользовательские кэши, сохраняя статические файлы PWA.
- Интерфейс mobile-first: поддерживаются ширины от 360 px, безопасные отступы, горизонтальная прокрутка вкладок, мобильный drawer и клавиатурная навигация.

## Конфигурация

Полный перечень переменных окружения — в [`.env.example`](.env.example) и `backend/src/trajectory_backend/config.py`.

| Группа | Ключевые переменные |
|---|---|
| PostgreSQL | `TRAJECTORY_DB_ADMIN_PASSWORD`, `TRAJECTORY_DB_MIGRATOR_PASSWORD`, `TRAJECTORY_DB_APP_PASSWORD`, `DATABASE_URL` |
| Приложение | `APP_ENV`, `APP_DEFAULT_LOCALE`, `APP_PUBLIC_URL`, `ALLOWED_ORIGINS` |
| Auth и почта | `AUTH_HMAC_KEY`, `AUTH_2FA_ENABLED`, `MAIL_PROVIDER`, `MAIL_SMTP_*`, `MAIL_FROM_*` |
| LLM | `OPENROUTER_API_KEY`, `OPENROUTER_TIMEOUT_SECONDS`, `LLM_MODEL_FREE/PLUS/PRO` (`:free`), `LLM_EMBEDDING_MODEL`, `PRIVACY_CROSS_BORDER_VERSIONS`, `LLM_KEY_KEK` |
| Лимиты | `PLAN_*`, `LLM_*_TOKENS_*`, `STORAGE_*`, `CHAT_*`, `RATE_*` |
| Приватность | `PRIVACY_DOCUMENT_VERSION`, `PRIVACY_DELETION_DELAY_HOURS`, `AUTH_*_DOCUMENT_VERSION` |

Секреты не хранятся в репозитории. Для production задай стабильный `AUTH_HMAC_KEY` для всех процессов и явный список доверенных origin в `ALLOWED_ORIGINS`.

## Деплой

В репозитории есть **Docker Compose-конфигурация** для локального и приближенного к production развёртывания:

- PostgreSQL с отдельной internal-сетью и healthcheck;
- одноразовый сервис `migrate` с `alembic upgrade head`;
- backend, ожидающий успешную миграцию;
- изолированный `document-worker` без сети и с ограничением прав;
- frontend за Nginx, публикующий только `127.0.0.1:8080`;
- Mailpit для dev-сценариев.

Публичный reverse proxy, TLS-сертификаты, production-секреты и автоматический деплой на VPS в этом репозитории не настроены — это отдельная задача `OPS-12-02-001`. При выкладке на сервер предусмотри внешний proxy с HTTPS, закрытые порты PostgreSQL/Mailpit, резервное копирование томов и обновление конфигурации через окружение, не коммитя секреты.

## Текущие ограничения

- Часть модулей второго спринта ещё в работе: прогресс/статистика, достижения, магазин, админка и импорт учебной программы.
- Боевой LLM и почта требуют настроенных `OPENROUTER_API_KEY` (только бесплатные модели с суффиксом `:free`) и выбранного SMTP-провайдера; без них доступны тестовые/локальные сценарии.
- Production-деплой, HTTPS и DNS для почты остаются организационными задачами команды.
- Достижения и прогресс на главной показываются только при наличии реальных данных API; заглушки не подставляются.

## Структура репозитория

```text
.
├── README.md
├── compose.yaml                 # postgres, migrate, backend, document-worker, frontend, mailpit
├── .env.example                 # шаблон переменных окружения
├── .github/
│   ├── workflows/ci.yml
│   └── scripts/                 # проверки секретов, Compose, smoke PostgreSQL
├── frontend/                    # React + Vite + PWA
│   ├── src/pages/               # экраны приложения
│   ├── src/components/          # UI и app-shell
│   ├── src/locales/{ru,en,zh}/  # переводы
│   ├── public/brand/            # логотипы, PWA-иконки, аватары
│   └── README.md
├── backend/                     # FastAPI + SQLAlchemy + Alembic
│   ├── src/trajectory_backend/
│   │   ├── routers/             # REST-роутеры
│   │   ├── services/            # бизнес-логика
│   │   ├── locales/             # шаблоны писем
│   │   └── document_worker.py
│   ├── migrations/              # Alembic
│   └── README.md
├── ops/postgres/init-roles.sql  # роли PostgreSQL
└── openspec/
    ├── specs/                   # стабильные требования
    ├── work/
    │   ├── TASKS.md             # актуальные задачи спринта 2
    │   ├── sprint-1/            # архив задач спринта 1
    │   ├── modules/ pages/ api/ # рабочие спецификации
    │   └── ops/
    └── reports/                 # отчёты по спринтам
```

## Документация

- [`openspec/RULES.md`](openspec/RULES.md) — правила работы, права на файлы, Git-процесс и отчётность.
- [`openspec/NAVIGATION.md`](openspec/NAVIGATION.md) — карта документации и маршруты чтения.
- [`openspec/work/TASKS.md`](openspec/work/TASKS.md) — актуальные задачи; архив спринта 1 — [`openspec/work/sprint-1/TASKS-ARCHIEVE.md`](openspec/work/sprint-1/TASKS-ARCHIEVE.md).
- [`openspec/specs/`](openspec/specs/) — продуктовые, технические и правовые требования.
- [`openspec/work/modules/`](openspec/work/modules/), [`pages/`](openspec/work/pages/), [`api/`](openspec/work/api/) — рабочие спецификации модулей, экранов и контрактов.
- [`openspec/reports/`](openspec/reports/) — отчёты по блокам и спринтам.
- [`frontend/README.md`](frontend/README.md) — детали frontend-разработки и PWA.
- [`backend/README.md`](backend/README.md) — запуск backend, роли PostgreSQL, миграции и тесты.

> Персональные данные, жизненные цели и учебные результаты пользователей нельзя публиковать без явного согласия. Перед публичным запуском сверяйся с [`openspec/specs/LEGAL.md`](openspec/specs/LEGAL.md).
