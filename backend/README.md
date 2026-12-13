# trajectory backend

FastAPI-приложение с первым продуктовым срезом: виртуальная файловая система и
Markdown-заметки (блок `BE-04-10-001`).

## Запуск

Для запуска frontend, backend и PostgreSQL следуй [инструкции в корне](../README.md#запуск-каркаса).
Backend будет доступен на `http://localhost:8000`.

Локально из каталога `backend`:

```powershell
uv sync --locked
uv run uvicorn trajectory_backend.main:app --reload
```

Swagger: `http://localhost:8000/docs`.

### PostgreSQL в Compose

Контейнер `postgres` поднимает базу `trajectory` в томе `postgres-data`. При
первой инициализации `trajectory_admin` создаёт две роли. `trajectory_migrator`
владеет таблицами и применяет Alembic. `trajectory_app` читает и изменяет данные
без права создавать объекты в `public` и без `BYPASSRLS`. Backend стартует после
успешного завершения сервиса `migrate`. В PostgreSQL им управляет Alembic, поэтому
сам backend схему при старте не создаёт.

Проверка из корня репозитория в PowerShell после запуска Compose:

```powershell
docker compose ps -a
docker compose run --rm --no-deps migrate /app/.venv/bin/alembic current
docker compose run --rm --no-deps migrate /app/.venv/bin/alembic check
docker compose exec -T postgres psql -U trajectory_admin -d trajectory -c '\dn+'
docker compose exec -T postgres psql -U trajectory_admin -d trajectory -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
Get-Content .github/scripts/smoke_postgres.py -Raw | docker compose exec -T backend /app/.venv/bin/python -
```

Ожидается завершение `migrate` с кодом `0`, ревизия `0013_email_codes`
с меткой `head` и сообщение `PostgreSQL smoke passed`. Скрипт предназначен для
локального тестового Compose: создаёт два синтетических аккаунта и удаляет их
после проверки. В Linux подай файл на stdin через `< .github/scripts/smoke_postgres.py`.

Пароли из `.env` применяются при первом создании тома. Для существующего тома
меняй пароли ролей в PostgreSQL и обновляй `.env` согласованно. `docker compose down`
сохраняет том и старый файл SQLite. Для отката локального запуска на SQLite
можно запустить backend напрямую и указать прежний `DATABASE_URL`.

## Тесты

```powershell
uv run pytest -q
```

Тесты используют временную SQLite-базу и не обращаются к внешним сервисам.

## Конфигурация

Переменные окружения читаются через `pydantic-settings`; имена совпадают с
ключами спецификаций.

| Переменная | Назначение | По умолчанию |
|---|---|---|
| `APP_ENV` | `dev` или `production`; влияет на имена cookie | `dev` |
| `DATABASE_URL` | SQLAlchemy URL; `postgresql://` автоматически превращается в `postgresql+asyncpg://` | `sqlite+aiosqlite:///./trajectory.db` |
| `AUTH_HMAC_KEY` | Ключ хеширования возрастных допусков, идентификаторов подтверждения и субъектов лимитов | случайный при старте в dev |
| `AUTH_2FA_ENABLED` | Требовать код из письма при входе обычного пользователя. Администратор проходит этот шаг всегда. Доверенные устройства не реализованы: код запрашивается при каждом входе | `false` |
| `AUTH_CODE_TTL_MIN`, `AUTH_LOGIN_CHALLENGE_TTL_MIN` | Срок кода подтверждения почты и срок шага 2FA при входе, минуты | 10 / 10 |
| `AUTH_CODE_MAX_ATTEMPTS` | Неверных вводов на один выданный код | 5 |
| `AUTH_CODE_RESEND_SECONDS`, `AUTH_CODE_MAX_PER_HOUR` | Минимальный интервал повторной отправки и число писем с кодом в час на аккаунт | 60 / 5 |
| `RATE_CODE_VERIFY` | Проверок и повторных отправок кода в час с одного IP | 20 |
| `AUTH_PENDING_TTL_HOURS` | Через сколько часов удаляется неподтверждённый аккаунт | 24 |
| `AUTH_ENABLE_TEST_REGISTRATION` | Тестовая регистрация при `APP_ENV=dev` (включена в `compose.yaml`). Профиль доступен для входа сразу, записи согласий и подтверждения почты отсутствуют | `false` |
| `AUTH_PD_DOCUMENT_VERSION`, `AUTH_TERMS_DOCUMENT_VERSION`, `AUTH_AI_PROVIDER_DOCUMENT_VERSION` | Версии согласий, принимаемые при регистрации | `v0.1` / `v0.1` / отсутствует |
| `AUTH_SESSION_IDLE_DAYS`, `AUTH_SESSION_ABSOLUTE_DAYS` | Срок неактивности и общий срок сессии | 7 / 30 суток |
| `ALLOWED_ORIGINS` | JSON-массив разрешённых Origin для CORS/CSRF | пусто |
| `STORAGE_NODE_NAME_MAX`, `STORAGE_MAX_DEPTH`, `STORAGE_NODE_COUNT_MAX` | Лимиты дерева | 255 / 32 / 10000 |
| `NOTE_TITLE_MAX_CHARS`, `NOTE_MAX_BYTES` | Лимиты заметки | 200 / 1000000 |
| `NOTE_LINKS_PER_NOTE`, `NOTE_VERSION_COUNT` | Ссылки и история версий | 200 / 20 |
| `NOTE_SEARCH_QUERY_MAX`, `NOTES_PAGE_SIZE` | Поиск и пагинация | 100 / 50 |
| `ONBOARDING_INTEREST_MAX`, `ONBOARDING_CUSTOM_INTEREST_MAX` | Лимит областей и тега «прочее» | 5 / 40 |
| `ONBOARDING_WHO_OTHER_MAX`, `ONBOARDING_GOAL_MAX` | Тексты шагов «Кто ты» и цели | 60 / 500 |
| `ONBOARDING_STUDY_COMMENT_MAX`, `ONBOARDING_EXTRA_INFO_MAX` | Комментарий и доп. информация | 300 / 1000 |
| `ONBOARDING_RESTART_HOURS` | Пауза между перепрохождениями | 24 |
| `RATE_ONBOARDING_SAVE` | Сохранений шага в минуту на пользователя | 60 |
| `LLM_MODEL_FREE`, `LLM_MODEL_PLUS`, `LLM_MODEL_PRO` | Имена моделей GigaChat для планов; пусто до заполнения человеком | пусто |
| `GIGACHAT_FREE_MODEL_SET` | Бесплатный набор моделей в порядке от самой дешёвой | пусто |
| `GIGACHAT_CREDENTIALS` | Значение Basic-заголовка OAuth GigaChat | пусто |
| `GIGACHAT_SCOPE`, `GIGACHAT_AUTH_URL`, `GIGACHAT_API_URL` | OAuth scope и фиксированные адреса GigaChat | `GIGACHAT_API_PERS`, официальные URL |
| `GIGACHAT_TIMEOUT_SECONDS`, `GIGACHAT_CA_BUNDLE` | Таймаут запросов и путь к PEM-цепочке GigaChat | 30 / системные CA |
| `APP_DEFAULT_LOCALE` | Язык писем по умолчанию (`ru`, `en`, `zh`) | `ru` |
| `MAIL_PROVIDER` | Провайдер почты: `mailpit` (dev) или `smtp` (prod) | `mailpit` |
| `MAIL_SMTP_HOST`, `MAIL_SMTP_PORT` | Адрес SMTP; в Compose для Mailpit — `mailpit`, 1025 | `localhost`, 587 |
| `MAIL_SMTP_USERNAME`, `MAIL_SMTP_PASSWORD` | Авторизация SMTP; пароль только из окружения | пусто |
| `MAIL_SMTP_STARTTLS`, `MAIL_SMTP_SSL` | Шифрование SMTP; для Mailpit выключено | true / false |
| `MAIL_SMTP_TIMEOUT_SECONDS` | Таймаут SMTP | 15 |
| `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` | Отправитель писем | `no-reply@trajectory.local` / `trajectory` |
| `MAIL_DAILY_QUOTA`, `MAIL_WARN_THRESHOLD` | Суточная квота и порог предупреждения | 200 / 150 |

Для изменяющих запросов в production настройте доверенные origin в
`ALLOWED_ORIGINS`. В dev при пустом списке принимается origin самого API.

При запуске вне Compose выполни `uv run alembic upgrade head` с `DATABASE_URL`
роли мигратора. Для backend укажи URL роли приложения. В production задай общий
стабильный `AUTH_HMAC_KEY` для всех процессов и версии опубликованных документов.

После миграции первый администратор создаётся командой
`uv run create-admin --email EMAIL --username USERNAME --display-name "DISPLAY NAME"`.
Команда запрашивает пароль в консоли. Вход администратора проходит в два шага:
пароль, затем код из письма (`login_code`). Для этого нужен рабочий почтовый
провайдер; в Compose письма приходят в Mailpit.

Лимиты по цели: `RATE_REGISTER_ACCOUNT_HOUR` — 8 регистраций в час на
нормализованный email, `RATE_USERNAME_ACCOUNT_MINUTE` — 60 проверок в минуту
на запрашиваемый username. Пять неудачных входов за 15 минут блокируют IP
или аккаунт на 15 минут. Последующие блокировки в течение суток удваиваются
до 24 часов.

## Почта

В Compose письма складываются в Mailpit: SMTP `mailpit:1025`, веб-интерфейс
`http://127.0.0.1:8025` (порты опубликованы только на localhost). Без Compose
задайте `MAIL_PROVIDER=mailpit`, `MAIL_SMTP_HOST=127.0.0.1` и
`MAIL_SMTP_PORT=1025` либо укажите SMTP-провайдера через `MAIL_PROVIDER=smtp`.

Интерфейс находится в `app.state.mail_sender`:

```python
result = await request.app.state.mail_sender.send(
    "verify_email",
    user.email_normalized,
    {"code": code, "ttl_minutes": 10},
    "security",
    locale="ru",
)
```

`result.status` — `sent`, `deferred` или `failed`. Ошибка доставки не
раскрывается клиенту, а только журналируется без кода и полного адреса.
Шаблоны `verify_email`, `login_code`, `password_reset_code`,
`password_changed`, `registration_attempt` лежат в
`src/trajectory_backend/locales/{ru,en,zh}/emails.json`. Письма `verify_email`,
`login_code` и `registration_attempt` отправляет регистрация и вход
(`BE-10-04-001`), остальные шаблоны ждут своих блоков. Провайдер, домен и
DNS-чек-лист — в `openspec/work/ops/mail.md`.

## Реализовано

- `GET /api/v1/storage/tree`, `POST/PATCH/DELETE /api/v1/storage/nodes`.
- `GET/POST /api/v1/notes`, `GET/PUT/DELETE /api/v1/notes/{id}`.
- Разрешение `[[note]]`/`[[doc:...]]`, backlinks, версии и restore, поиск.
- ETag (`"{note_id}:{version}"`) и `If-Match` для заметок; `version` для узлов.
- Серверная проверка Markdown: raw HTML экранируется, опасные схемы ссылок
  (`javascript:`, `data:`, `file:`, `vbscript:`, `http:`) и внешние изображения
  отклоняются.
- Изоляция владельца по `user_id` из серверной сессии; чужой ресурс
  возвращает `404 NOT_FOUND`.
- `GET /api/v1/auth/csrf` выдаёт токен и cookie. Изменяющие запросы должны
  передавать токен в `X-CSRF-Token` и доверенный `Origin` или `Referer`.
- `POST /api/v1/auth/age-check`, `POST /api/v1/auth/register`,
  `POST /api/v1/auth/register/verify-email`,
  `POST /api/v1/auth/register/resend-code`,
  `GET /api/v1/auth/username-availability`, `POST /api/v1/auth/login`,
  `POST /api/v1/auth/login/verify`, `POST /api/v1/auth/login/resend-code`,
  `GET /api/v1/auth/me` и `POST /api/v1/auth/logout`.
- Регистрация создаёт `pending`-аккаунт и отправляет 6-значный код; код хранится
  только как HMAC-SHA256, действует 10 минут, имеет 5 попыток и одноразовый.
  Подтверждение активирует аккаунт, pending-аккаунты старше 24 часов удаляются
  фоновой задачей.
- При `AUTH_2FA_ENABLED=true` (по умолчанию) и для admin вход после пароля
  возвращает `2fa_required`; код проверяется через `/auth/login/verify`.
  `trust_device` принимается по контракту, но доверенные устройства в MVP не
  создаются.
- `GET /api/v1/onboarding/catalogs` (ETag, `304`) и справочник 26 областей
  интересов, типов «Кто ты», времени, состояния учёбы и тона.
- `GET /api/v1/onboarding/state`, `PUT /api/v1/onboarding/answers`,
  `POST /api/v1/onboarding/complete`, `POST /api/v1/onboarding/restart` и
  `GET /api/v1/onboarding/summary`. Ответы хранятся по попыткам, шаг
  сохраняется идемпотентно, анкету можно прервать и продолжить.
- При завершении анкеты тип студента определяется по правилам из шага 6
  (`excellent→driven`, `ok→diligent`, `formal→pragmatic`,
  `behind/failing→struggling`) и сохраняется только во внутренней
  `student_profile` с `source=fallback`.
- Свободные тексты нормализуются NFKC, очищаются от управляющих и
  zero-width/bidi символов, проверяются по лимитам и фильтру инъекций.
- LLM-адаптер GigaChat (`BE-06-08-001`) реализует `complete` и
  `structured_complete` с одной повторной генерацией при невалидной
  Pydantic-схеме, реестр моделей по плану, OAuth-токен по окружению,
  таймауты и нормализацию ошибок. Для тестов есть `MockLLMProvider`;
  `SecretScrubber` удаляет токены, ключи и пароли из ошибок и логов.
- `MailSender` с провайдерами `mailpit`/`smtp`, пять шаблонов писем на
  `ru`/`en`/`zh` (текст и HTML без трекинговых пикселей), суточный счётчик
  `email_delivery_log`, порог предупреждения и приоритет `security` для кодов.

Для проверки паролей используется список SHA-256 от 10 000 распространённых
паролей (casefold). Источник — SecLists, `Passwords/Common-Credentials/10k-most-common.txt`,
ревизия `98f565d43852b119cb3fbbb51c12906251bb634c`.
Лицензия находится рядом с файлом списка.

## Ограничения

- Для auth есть миграция Alembic. Схема заметок и хранилища создаётся через `create_all`.
- PostgreSQL RLS включена для таблиц с `user_id`. Миграция `0012_user_rls`
  требует роль, владеющую этими таблицами. Если заметки были созданы старым
  backend во внешней PostgreSQL, перед обновлением проверь владельцев `note`,
  `note_version`, `note_link` и `storage_node` в `pg_tables`.
- Rate limiting из `security-baseline.md` и загрузка документов (`BE-08-10-003`)
  в этот блок не входят.
- LLM-адаптер пока не подключён к чату, лимитам и согласиям: `get_mentor_provider`
  остаётся `None`, а реальный вызов требует согласия `ai_provider_processing`
  и учёта usage из следующих блоков. Имена моделей и фактический состав
  бесплатного набора должен утвердить человек; до этого `LLM_MODEL_*` пусты.
- Для GigaChat может понадобиться `GIGACHAT_CA_BUNDLE` с доверенной цепочкой;
  TLS-проверка не отключается.
- LLM-части анкеты (`BE-07-07-004`), `age_refusal`, `llm_cache` и
  `onboarding_clarification` в этот блок не входят: цель предлагается
  вручную, уточнения и классификация через GigaChat будут добавлены позже.
  До этого тип студента всегда получает `source=fallback`.
- Новые пользователи остаются в `pending` до ввода кода из письма
  (`POST /auth/register/verify-email`, `BE-10-04-001`). Неподтверждённые аккаунты
  удаляются через `AUTH_PENDING_TTL_HOURS`. Доверенные устройства не реализованы,
  поэтому при включённой 2FA код запрашивается при каждом входе. Экранов ввода кода
  пока нет (`FE-11-04-001`), проверять можно через API.
- Прод-провайдер, домен отправки и DNS-записи не утверждены; реализован только
  универсальный SMTP-конфиг. Постоянная очередь повторной доставки отложенных
  писем не реализована: `deferred` журналируется и не повторяется автоматически.
- Доверенные устройства и список сессий не входят в MVP: поле `trust_device`
  принимается, но cookie `__Host-td` не выдаётся. 2FA-код для обычного
  пользователя отправляется при каждом входе.
