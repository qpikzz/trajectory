# BE-08-04-005 — Почта (MailSender)

## Цель и результат

Блок `BE-08-04-005`: абстракция `MailSender`, выбор провайдера конфигом,
dev-провайдер Mailpit, шаблоны писем `ru`/`en`/`zh` (текст и HTML), суточный
счётчик писем и предупреждение при 150, чек-лист DNS для домена отправки.

Сделано:

- `MailSender` с методом `send(template, to, payload, priority, *, locale)` и
  статусами `sent`, `deferred`, `failed`; ошибки доставки не раскрываются
  клиенту.
- Провайдеры: `mailpit` (SMTP без TLS/авторизации) и универсальный `smtp`
  (`STARTTLS`, `SSL`, логин/пароль из окружения). Конкретный прод-провайдер,
  домен и DNS остаются открытым решением команды.
- Пять шаблонов: `verify_email`, `login_code`, `password_reset_code`,
  `password_changed`, `registration_attempt`. Тексты и HTML — в
  `backend/src/trajectory_backend/locales/{ru,en,zh}/emails.json`; внешних
  изображений, трекинговых пикселей и ссылок нет.
- Суточный счётчик `email_delivery_log` с маскированным адресом, порог
  `MAIL_WARN_THRESHOLD` и событие `mail.daily_warning`. Коды писем относятся к
  приоритету `security`; после квоты `transactional` получает `deferred`.
- Dev Compose: сервис `mailpit` (`127.0.0.1:1025` SMTP, `127.0.0.1:8025` UI) и
  `MAIL_*`-переменные backend.
- OPS-документ `openspec/work/ops/mail.md` с конфигурацией, dev-окружением и
  DNS-чек-листом SPF/DKIM/DMARC/PTR/`mail-tester`.

Не сделано (вне границ блока):

- Генерация 6-значных кодов и вызов `MailSender` из `register`/`login` —
  `BE-08-04-006`.
- Постоянная очередь повторной доставки `deferred`-писем: событие пишется, но
  автоматического повтора нет.
- Прод-провайдер, домен отправки и DNS-записи не выбраны и не проверены.

## Затронутые файлы

- `backend/src/trajectory_backend/config.py` — настройки `MAIL_*`,
  `APP_DEFAULT_LOCALE`.
- `backend/src/trajectory_backend/services/mail.py` — `MailSender`, SMTP/Mailpit
  транспорт, каталоги, маскирование, квота и журналирование.
- `backend/src/trajectory_backend/mail_models.py` — `EmailDeliveryLog`.
- `backend/src/trajectory_backend/locales/{ru,en,zh}/emails.json` — шаблоны.
- `backend/src/trajectory_backend/main.py`, `db.py`, `migrations/env.py` —
  подключение сервиса и модели.
- `backend/migrations/versions/0009_mail.py` — таблица `email_delivery_log`.
- `backend/tests/test_mail.py` — 9 тестов.
- `backend/README.md`, `compose.yaml`.
- `openspec/work/TASKS.md`, `work/modules/auth.md`, `work/modules/i18n.md`,
  `work/modules/security-baseline.md`, `work/ops/mail.md`, `NAVIGATION.md`.

## Проверки

- `python -m uv run --python 3.14 pytest -q` в `backend/` — **131 passed**
  (включая 9 новых тестов почты).
- `python -m uv run --python 3.14 python -m alembic upgrade head` на временной
  SQLite-базе — успешно; `alembic_version = 0009_mail`, таблица
  `email_delivery_log` создана.
- `python -m uv build --wheel` — `locales/*/emails.json` входят в wheel.
- `docker compose config --quiet` — успешно.
- `python .github/scripts/check_secrets.py` — совпадений нет.
- `python .github/scripts/check_compose.py` — успешно (проверка БД неприменима).
- `python -m unittest discover -s .github/scripts -p "test_*.py" -v` — 5 тестов
  OK.
- `uv run pytest` без `--python 3.14` на этой машине не запускается: `.python-version`
  выбирает CPython 3.13.5, которому не хватает системного DLL для SQLite-
  расширений. Это ограничение окружения, не кода; проверка выполнена на
  CPython 3.14.7.

## Безопасность и доказательства

- **Тесты:** проверены одинаковый набор шаблонов во всех локалях, отсутствие
  `<img>`/`http(s)://` в HTML, экранирование payload в HTML, маскирование
  адреса, отказ от header injection, выбор `mailpit`/`smtp`, отправка с записью
  в журнал, отсутствие кода в логах при успехе и ошибке, квота и приоритет
  `security`, fallback локали.
- **Сценарии атак:** подстановка HTML/заголовков в payload и адрес — значения
  экранируются, переводы строк в заголовках отклоняются; код из письма не
  попадает в `caplog`; при сбое SMTP письмо не считается доставленным.
- **Секреты:** значения не добавлялись; SMTP-пароль читается только из
  `MAIL_SMTP_PASSWORD` (`SecretStr`), в README и отчёте указаны только имена
  переменных.
- **Библиотеки:** зависимости не менялись; используется стандартный
  `smtplib`/`email` и существующий SQLAlchemy.
- **Откат:** вернуть прежние `MAIL_*`; удалить сервис `mailpit` из Compose;
  откатить миграцию `0009_mail` (удаляет только `email_delivery_log`, данные
  пользователей не затрагиваются).
- **Чек-лист:** авторизация/доступ — отправка только серверная, API не добавлен;
  лимиты — суточная квота и приоритет `security`; журналирование — только
  шаблон, приоритет, маскированный адрес и тип ошибки, без кодов и полного
  адреса.

## Ограничения и следующие шаги

- Провайдер, домен и DNS-записи должен утвердить человек; до этого production-
  отправка остаётся незакрытой.
- `mailpit` в production пишет предупреждение `mail.mailpit_in_production`, но
  не блокирует старт: конфигурация должна быть заменена до запуска.
- Для отложенных `transactional`-писем нужна очередь/повтор в следующем блоке
  или отдельной задаче.
- В `BE-08-04-006` подключить генерацию кодов, хранение HMAC и вызовы
  `MailSender` для подтверждения почты и 2FA.

## Совместимость миграций, анкеты и чата после объединения веток

- Для `OPS-10-02-002` объединены ветви `0009_mail` и `0009_llm_usage`
  ревизией `0010_merge_mail_llm_usage`. Существующие ревизии сохранены.
  Merge-ревизия сама не меняет схему или данные. При откате старых ревизий
  нужно сохранить их таблицы: откат `0009_mail` или `0009_llm_usage` их удаляет.
  Backend CI проверяет `alembic upgrade head` и `alembic check` на чистой SQLite.
- В `BE-07-07-004` при отсутствующей модели для тарифа анкета использует
  локальные варианты целей и завершает классификацию по правилам. Проверка
  согласия, лимит вызовов анкеты и отсутствие текста в журнале сохранены.
- Для `BE-07-09-001` проверен HTTP-сценарий с тестовым LLM-провайдером через
  действующий шлюз: ответ сохранён, токены учтены, следующий запрос на лимите
  получил `429` без повторного вызова провайдера. Новые API и секреты не добавлены,
  зависимости не менялись.
- `alembic upgrade head` и `alembic check` прошли на SQLite и PostgreSQL с чистых
  баз и с каждой из двух прежних ревизий. Проверены сохранность тестовых записей
  и сохранение активных `ENABLE`/`FORCE` RLS на таблицах недельного плана и usage
  в PostgreSQL. `python -m pytest -q` в `backend/` — 146 тестов.
- Реальный запрос в GigaChat требует настроенных ключа, модели и актуального
  согласия. Подтверждение регистрации и 2FA относятся к `BE-10-04-001`.
  Браузер и Docker Compose в этой проверке не запускались. Docker CLI недоступен.

## OPS-10-02-002 — PostgreSQL в Compose и база для RLS

- PostgreSQL 16 хранит `trajectory` в томе `postgres-data`. Сервис БД находится
  только во внутренней сети, порт на хосте не опубликован. Первичный SQL создаёт
  `trajectory_migrator` и `trajectory_app`; используются независимые пароли из
  окружения и SCRAM. У приложения есть `USAGE` на `public`, DML на таблицах
  мигратора и доступ к его последовательностям. У приложения нет `CREATE` в
  `public`, `BYPASSRLS` или членства в роли мигратора.
- Сервис `migrate` применяет штатный граф Alembic, включая `0010_merge_mail_llm_usage`
  из PR #29, до старта backend. Backend подключается ролью приложения и пропускает
  `create_all` для PostgreSQL. SQLite остаётся доступной при отдельном локальном
  запуске и в pytest. Compose начинает с чистой БД; прежний SQLite-файл сохраняется
  на диске и остаётся доступен для локального отката.
- На чистой PostgreSQL 16.16 пройдены первичный SQL, `alembic upgrade head`,
  повторный upgrade и `alembic check`. Вывод `\dn+` для `public` показывает
  `trajectory_migrator=UC` и `trajectory_app=U`. Запрос к `pg_tables` для схемы
  `public` вернул 32 таблицы, все принадлежат `trajectory_migrator`. У обеих
  ролей `rolsuper`, `rolcreatedb`, `rolcreaterole` и `rolbypassrls` равны `false`.
- Запущен Uvicorn под ролью приложения. Через HTTP проверены тестовая регистрация,
  повторный вход, создание предмета владельцем и пустой список у другого пользователя.
  Прямой запрос от роли приложения без контекста возвращает ноль строк, с контекстом
  владельца виден созданный предмет. После транзакции контекст сбрасывается.
- Пройдены 146 backend-тестов, 5 проверок CI-скриптов, сканирование секретов и
  проверка разрешённой Compose-конфигурации. Значения паролей в репозиторий не добавлялись.
  Лимиты приложения и формат его логов остались прежними, зависимости не менялись.
- [Команды запуска и проверки](../../../backend/README.md#postgresql-в-compose).
  Docker Engine локально недоступен. Полный запуск Compose и его smoke добавлены
  в GitHub Actions. До первого зелёного запуска статус задачи — `review`.
