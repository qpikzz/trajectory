<div align="center">
  <img src="docs/assets/readme-banner.png" alt="trajectory — персональный ИИ-наставник для студентов" width="100%">
  <br><br>
  <a href="https://191.217.204.171/"><strong>Открыть MVP</strong></a>
  ·
  <a href="#быстрый-старт-в-docker-compose">Запустить локально</a>
  ·
  <a href="openspec/NAVIGATION.md">Документация</a>
  ·
  <a href="openspec/work/TASKS.md">План разработки</a>
  <br><br>
  <a href="https://github.com/qpikzz/trajectory/actions/workflows/ci.yml"><img src="https://github.com/qpikzz/trajectory/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI main"></a>
</div>

# trajectory

Учебное пространство с персональным ИИ-наставником. Студент определяет свои цели, знакомится с учебной нагрузкой, составляет план, работает с материалами и видит собственный прогресс в одном приложении.

Проект предназначен прежде всего для студентов младших курсов. Наставник помогает разобраться в сложной теме, предлагает следующие шаги и проверяет понимание материала, сохраняя самостоятельность студента.

**MVP доступен по HTTPS.** Текущая версия проекта находится в активной разработке.

## Возможности

| Раздел | Что умеет приложение |
| --- | --- |
| **Онбординг** | Анкета об интересах, целях и учебных предпочтениях, сохранение прогресса, подсказки ИИ и знакомство с интерфейсом через интерактивный гайд. |
| **ИИ-наставник** | Диалог с наставником и отдельные чаты по темам и предметам, история сообщений, ответы с учётом учебного контекста и сохранение ответов в заметки. |
| **Учебное планирование** | Предметы и семестры, расписание, дедлайны, недельный план, задачи и учёт фактически затраченного времени. |
| **Материалы** | Виртуальное хранилище с папками, файлами и заметками, очередь загрузки, обработка PDF/DOCX/Markdown, теги, предметы, поиск и экспорт. |
| **Заметки** | Markdown-редактор Milkdown, автосохранение, история версий, обратные ссылки, связи между заметками и документами, граф заметок. |
| **Проверка знаний** | Сессии с вопросами по учебному материалу, оценка ответов, история попыток и изменение показателей освоения темы. |
| **Прогресс** | Статистика учебной активности, план/факт, освоение тем и динамика результатов проверок знаний. |
| **Профиль** | Аватары, темы, фоны, рамки, интересы, витрина достижений и публичная ссылка на профиль. |
| **Аккаунт и тарифы** | Регистрация, вход, подтверждение email и 2FA, смена и восстановление пароля, доверенные устройства, настройки, экспорт и удаление аккаунта, лимиты по тарифам. |

Интерфейс поддерживает русский, английский и китайский языки, светлую и тёмную темы, клавиатурную навигацию и адаптивную вёрстку. Установить приложение можно как PWA.

## Как это устроено

| Уровень | Технологии и назначение |
| --- | --- |
| Интерфейс | **React 19 · TypeScript · Vite 8 · Tailwind CSS 4**. SPA, PWA, Milkdown, локализация. |
| API | **Python 3.13 · FastAPI · SQLAlchemy 2 async · Pydantic**. Бизнес-логика и REST API. |
| Данные | **PostgreSQL 16 · Alembic**. Основная БД, миграции, изоляция строк пользователей (RLS). SQLite доступна для локальной разработки и тестов. |
| ИИ | **OpenRouter**, выбор моделей по тарифу, учёт токенов, локальные lexical-эмбеддинги для RAG, ограниченные инструменты агента. |
| Инфраструктура | **Docker Compose · Nginx · GitHub Actions**. Отдельный обработчик документов и Mailpit для dev-окружения. |

```mermaid
flowchart LR
    U["Браузер / PWA"] --> N["Nginx · SPA"]
    N -->|"/api/v1"| B["FastAPI"]
    B --> DB[("PostgreSQL")]
    B --> AI["OpenRouter"]
    B --> M["Mailpit / SMTP"]
    B --> V[("Хранилище документов")]
    W["Document worker<br/>без сети"] --> V
    A["Alembic · migrate"] --> DB
```

Backend работает под ролью `trajectory_app`, а миграции применяет отдельная роль `trajectory_migrator`. Пользовательские запросы используют серверную сессию, контроль владельца данных и CSRF-защиту. Service Worker сохраняет статические файлы и offline-страницу. API и приватный контент не входят в PWA-кэш.

## Быстрый старт в Docker Compose

Понадобятся **Git и Docker Desktop или Docker Engine с плагином Compose**. Локальные порты 8080, 8000, 8025 и 1025 должны быть свободны.

### 1. Клонирование

```powershell
git clone https://github.com/qpikzz/trajectory.git
cd trajectory
```

### 2. Подготовка окружения

Из корня репозитория создай `.env` с тремя независимыми паролями PostgreSQL. Команда сохраняет существующий файл.

```powershell
if (!(Test-Path .env)) {
    'ADMIN', 'MIGRATOR', 'APP' | ForEach-Object {
        "TRAJECTORY_DB_$($_)_PASSWORD=$([guid]::NewGuid().ToString('N'))"
    } | Set-Content -Encoding ascii .env
}
```

Дополнительные параметры описаны в [`.env.example`](.env.example). Для работы ИИ добавь собственный `OPENROUTER_API_KEY` и идентификаторы моделей `LLM_MODEL_FREE`, `LLM_MODEL_PLUS` и `LLM_MODEL_PRO`.

### 3. Запуск

```powershell
docker compose up --build -d
docker compose ps -a
```

| Сервис | Адрес |
| --- | --- |
| **Приложение** | [localhost:8080](http://localhost:8080) |
| Backend API | [localhost:8000](http://localhost:8000) |
| Swagger | [localhost:8000/docs](http://localhost:8000/docs) |
| Почта Mailpit | [localhost:8025](http://localhost:8025) |

В dev-окружении Compose доступна тестовая регистрация. PostgreSQL создаёт чистую БД и запускает миграции до старта backend. Почтовые коды можно проверять в Mailpit.

```powershell
docker compose logs --tail 100 backend
docker compose down
```

Обычная команда `docker compose down` сохраняет именованные тома с данными.

## Локальная разработка

Требуются **Node.js 24**, **Python 3.13** и **uv 0.12.2**. Зависимости зафиксированы в `package-lock.json` и `uv.lock`.

В первом терминале, из корня проекта, запусти backend.

```powershell
cd backend
uv sync --locked
uv run uvicorn trajectory_backend.main:app --reload
```

Во втором терминале запусти frontend.

```powershell
cd frontend
npm ci
npm run dev
```

Vite работает на [localhost:5173](http://localhost:5173) и проксирует запросы `/api` на backend (`127.0.0.1:8000`). UI-kit доступен по [localhost:5173/dev/ui-kit](http://localhost:5173/dev/ui-kit).

Дополнительные инструкции в [Frontend README](frontend/README.md) · [Backend README](backend/README.md).

## Конфигурация

Источник настроек — [`.env.example`](.env.example) и [конфигурация backend](backend/src/trajectory_backend/config.py).

| Группа | Переменные |
| --- | --- |
| База данных | `TRAJECTORY_DB_ADMIN_PASSWORD`, `TRAJECTORY_DB_MIGRATOR_PASSWORD`, `TRAJECTORY_DB_APP_PASSWORD`, `DATABASE_URL` |
| Окружение | `APP_ENV`, `APP_PUBLIC_URL`, `ALLOWED_ORIGINS`, `APP_DEFAULT_LOCALE` |
| Авторизация | `AUTH_HMAC_KEY`, `AUTH_2FA_ENABLED`, `AUTH_ENABLE_TEST_REGISTRATION`, `AUTH_PUBLIC_SIGNUP_WITHOUT_EMAIL` |
| Почта | `MAIL_PROVIDER`, `MAIL_SMTP_*`, `MAIL_FROM_*` |
| ИИ | `OPENROUTER_API_KEY`, `OPENROUTER_TIMEOUT_SECONDS`, `LLM_MODEL_FREE/PLUS/PRO`, `LLM_KEY_KEK` |
| Лимиты и приватность | `PLAN_*`, `LLM_*_TOKENS_*`, `STORAGE_*`, `CHAT_*`, `RATE_*`, `PRIVACY_*` |

Для production требуется стабильный ключ авторизации, настроенная почта для сценариев email-подтверждения и явные разрешённые origin. Ключи и пароли хранятся в окружении сервера.

## Проверки и CI

```powershell
# Из frontend/
npm run verify

# Из backend/
uv sync --locked
uv run --locked alembic upgrade head
uv run --locked alembic check
uv run --locked pytest -q
```

[GitHub Actions](.github/workflows/ci.yml) проверяет каждое обновление основной ветки и pull request.

| Job | Проверки |
| --- | --- |
| `frontend` | Lint, дизайн-токены, контраст, Vitest и production-сборка. |
| `backend` | Миграции и проверка схемы SQLite, pytest. |
| `verify` | Сканирование секретов, сборка Compose, PostgreSQL и RLS, HTTP smoke-тесты и проверка логов. |

## Развёртывание

MVP работает на VPS с HTTPS. [191.217.204.171](https://191.217.204.171/).

Основной сервер использует Docker Compose, PostgreSQL и внешний Nginx. На VPS настроен автодеплой из `main` с проверкой CI. Серверная конфигурация, TLS и production-секреты управляются за пределами репозитория.

Для боевого запуска необходимы корректное окружение, резервное копирование БД и закрытые от публичного доступа внутренние сервисы. Отдельный worker обрабатывает загруженные документы в ограниченном окружении.

## Состояние MVP

- Работают основные пользовательские сценарии, включая онбординг, наставника, планирование, материалы, проверку знаний, профиль и экран прогресса.
- Есть административный экран и серверные операции управления тарифами, кошельком и каталогом оформления.
- Маршруты отдельных экранов достижений, магазина и импорта учебной программы пока содержат заглушки.
- Работа ИИ и внешней почты зависит от конфигурации провайдеров. Тарифные ограничения определяются сервером и параметрами конкретного провайдера.

Актуальные статусы отдельных задач ведутся в [плане спринта](openspec/work/TASKS.md).

## Структура репозитория

```text
trajectory/
├── frontend/       # интерфейс, роутинг, компоненты, локализация, PWA
├── backend/        # API, сервисы, модели, миграции и тесты
├── ops/            # конфигурация PostgreSQL
├── openspec/       # спецификации, задачи, отчёты и решения
├── docs/assets/    # графические материалы документации
├── .github/        # CI и проверочные скрипты
├── .env.example    # шаблон параметров окружения
└── compose.yaml    # сервисы приложения
```

## Документация и вклад в проект

| Документ | Назначение |
| --- | --- |
| [Продукт](openspec/specs/PRODUCT.md) | Цели, аудитория и границы MVP. |
| [Критерии](openspec/specs/CRITERIA.md) | Критерии приёмки и проверки. |
| [Архитектура](openspec/specs/ARCHITECTURE.md) | Устройство системы и границы компонентов. |
| [Дизайн](openspec/specs/DESIGN.md) | Правила интерфейса и UX. |
| [Правила проекта](openspec/RULES.md) | Git-процесс, порядок работы и отчётность. |
| [Карта документации](openspec/NAVIGATION.md) | Навигация по спецификациям, модулям, экранам и API. |
| [Отчёты](openspec/reports/) | Результаты работ по спринтам. |
| [Правовые требования](openspec/specs/LEGAL.md) | Требования и вопросы обработки пользовательских данных. |

Перед разработкой ознакомься с правилами проекта и соответствующей задачей в `openspec/work/TASKS.md`. Изменения проходят review и CI через pull request в `main`.
