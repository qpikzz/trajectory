# trajectory backend

FastAPI-приложение с первым продуктовым срезом: виртуальная файловая система и
Markdown-заметки (блок `BE-04-10-001`).

## Запуск

Из корня репозитория frontend и backend можно запустить вместе командой
`docker compose up --build`. Backend будет доступен на `http://localhost:8000`.

В Compose база пользователей и серверных сессий — SQLite-файл
`backend/data/trajectory.db`; он смонтирован в контейнер и переживает
пересоздание backend. Пароли хранятся только как Argon2id-хеши. Для production
используй PostgreSQL через `DATABASE_URL`.

Локально из каталога `backend`:

```powershell
uv sync --locked
uv run uvicorn trajectory_backend.main:app --reload
```

Swagger: `http://localhost:8000/docs`.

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
| `AUTH_CODE_HMAC_KEY` | Отдельный ключ HMAC для 6-значных кодов; при пустом значении используется `AUTH_HMAC_KEY` | пусто |
| `AUTH_2FA_ENABLED` | Требовать второй фактор при входе обычного пользователя | `true` |
| `AUTH_ENABLE_TEST_REGISTRATION` | Тестовая регистрация при `APP_ENV=dev` (включена в `compose.yaml`). Профиль доступен для входа сразу, записи согласий и подтверждения почты отсутствуют; такие аккаунты не требуют 2FA | `false` |
| `AUTH_CODE_LENGTH`, `AUTH_CODE_TTL_MIN` | Длина кода и срок действия | 6 / 10 минут |
| `AUTH_CODE_MAX_ATTEMPTS`, `AUTH_CODE_RESEND_SECONDS` | Попытки ввода и пауза перед повторной отправкой | 5 / 60 секунд |
| `AUTH_CODE_MAX_PER_HOUR`, `AUTH_PENDING_TTL_HOURS` | Лимит кодов в час и срок жизни pending-аккаунта | 5 / 24 часа |
| `AUTH_LOGIN_CHALLENGE_TTL_MIN` | Срок действия login_challenge | 10 минут |
| `RATE_CODE_VERIFY`, `RATE_CODE_SEND` | Проверок кода в час на IP и отправок кода в час на адрес | 20 / 5 |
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

Перед запуском backend с PostgreSQL задайте `DATABASE_URL` и выполните
`uv run alembic upgrade head`. В production задайте общий стабильный
`AUTH_HMAC_KEY` для всех процессов и версии опубликованных документов.

После миграции первый администратор создаётся командой
`uv run create-admin --email EMAIL --username USERNAME --display-name "DISPLAY NAME"`.
Команда запрашивает пароль в консоли. До BE-08-04-006 вход администратора
недоступен, так как требует 2FA.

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
`src/trajectory_backend/locales/{ru,en,zh}/emails.json`. Генерация кодов и
вызовы из регистрации/входа подключаются в BE-08-04-006. Провайдер, домен и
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
- PostgreSQL RLS не включена: изоляция выполняется фильтром `user_id` в
  репозитории. RLS-политики требуют отдельной миграции.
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
- Новые пользователи остаются в `pending` до подтверждения почты. Неподтверждённые
  аккаунты удаляются фоновой задачей раз в час после 24 часов жизни.
- Прод-провайдер, домен отправки и DNS-записи не утверждены; реализован только
  универсальный SMTP-конфиг. Постоянная очередь повторной доставки отложенных
  писем не реализована: `deferred` журналируется и не повторяется автоматически.
- Доверенные устройства и список сессий не входят в MVP: поле `trust_device`
  принимается, но cookie `__Host-td` не выдаётся. 2FA-код для обычного
  пользователя отправляется при каждом входе.
