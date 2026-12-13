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

# BE-08-04-006 — Подтверждение почты и 2FA при входе

## Цель и результат

Блок `BE-08-04-006`: подтверждение email 6-значным кодом, повторная отправка,
шаг 2 входа через `login_challenge` и рабочий флаг `AUTH_2FA_ENABLED`.

Сделано:

- `POST /register/verify-email` и `POST /register/resend-code`: код 6 цифр,
  TTL 10 минут, 5 попыток, одноразовость, HMAC-SHA256 и
  `hmac.compare_digest`. Успех переводит аккаунт в `active` и заполняет
  `email_verified_at`, сессия не создаётся.
- `POST /login/verify` и `POST /login/resend-code`; при
  `AUTH_2FA_ENABLED=true` (по умолчанию) и для admin `POST /login` возвращает
  `2fa_required` без сессии. Dev-аккаунты тестовой регистрации и обычный вход
  при `AUTH_2FA_ENABLED=false` остаются прямыми.
- Модели `EmailVerificationChallenge` (purpose, code_hmac, attempts,
  consumed_at, created_at, IP, user-agent hash) и `LoginChallenge`; миграция
  `0010_email_verification_2fa`.
- Повторная отправка не чаще 60 секунд и не более 5 писем в час на адрес;
  проверка кода ограничена `RATE_CODE_VERIFY` (20/час на IP).
- Фоновая задача раз в час удаляет pending-аккаунты старше 24 часов вместе с
  согласиями/challenges/сессиями и истёкшие challenges/сессии.
- Дубликат email: pending-аккаунт переиспользуется, active-аккаунт получает
  письмо `registration_attempt`; ответ не раскрывает состояние адреса.
- I18N: ключи ошибок кода и элементы экрана ввода кода добавлены в `ru`, `en`,
  `zh`; письма используют готовые каталоги `emails.json`.

Не сделано (вне границ блока):

- Доверенные устройства: `trust_device` принимается по контракту, cookie
  `__Host-td` не выдаётся.
- Восстановление пароля (`BE-08-04-008`) и список сессий.
- UI-экран ввода кода (`FE-08-04-007`).

## Затронутые файлы

- `backend/src/trajectory_backend/auth_models.py`, `auth_schemas.py`,
  `config.py`.
- `backend/src/trajectory_backend/services/auth_challenges.py`,
  `auth_maintenance.py`, `accounts.py`, `auth_rate.py`.
- `backend/src/trajectory_backend/routers/auth.py`, `main.py`.
- `backend/migrations/versions/0010_email_verification_2fa.py`,
  `migrations/env.py`.
- `backend/tests/test_auth_codes.py`, `tests/conftest.py`,
  `tests/test_auth_accounts.py`.
- `frontend/src/locales/{ru,en,zh}/auth.json`,
  `frontend/src/locales/{ru,en,zh}/auth-entry.json`.
- `backend/README.md`, `compose.yaml`, `openspec/work/TASKS.md`,
  `work/modules/auth.md`, `work/api/auth.md`.

## Проверки

- `python -m uv run --python 3.14 pytest -q` в `backend/` — **141 passed**
  (10 новых тестов кодов и 2FA).
- `python -m uv run --python 3.14 python -m alembic upgrade head` на временной
  SQLite — успешно; `alembic_version = 0010_email_verification_2fa`,
  `login_challenge` создана, колонки challenge проверены.
- `python -m json.tool` для изменённых locale-файлов — успешно.
- `docker compose config --quiet` — успешно.
- `python .github/scripts/check_secrets.py` — совпадений нет.

## Безопасность и доказательства

- **Тесты:** проверены активация после кода, неверный/повторный/истёкший код,
  блокировка после 5 попыток, cooldown и смена кода при повторной отправке,
  дубликаты pending/active email, 2FA для пользователя и admin, отсутствие
  сессии до второго фактора, фоновая очистка, отсутствие кода в `caplog`.
- **Сценарии атак:** код не хранится в открытом виде; сравнение постоянное по
  времени; reused challenge даёт `CODE_INVALID`; истёкший/чужой challenge —
  `CHALLENGE_INVALID`; ответы регистрации не раскрывают занятость email; после
  5 ошибок — `CODE_ATTEMPTS_EXCEEDED`.
- **Секреты:** `AUTH_CODE_HMAC_KEY` читается только из окружения (`SecretStr`),
  fallback — `AUTH_HMAC_KEY`; значения в код и отчёт не добавлялись. Коды не
  журналируются.
- **Библиотеки:** зависимости не менялись; используются `secrets`, `hmac`,
  `hashlib` и существующий SQLAlchemy.
- **Откат:** откатить миграцию `0010_email_verification_2fa` (удаляет
  `login_challenge` и колонки кодов) и вернуть `AUTH_2FA_ENABLED=false`.
- **Чек-лист:** авторизация — код проверяется только на сервере; лимиты —
  verify/send и cooldown; журналирование — события `auth.code_rejected` без
  кода, адреса и текста письма.

## Ограничения и следующие шаги

- Доверенные устройства не реализованы; для их появления нужны таблица,
  cookie `__Host-td`, отзыв и отдельная задача.
- Очистка pending-аккаунтов выполняется раз в час, поэтому аккаунт может
  существовать чуть дольше 24 часов до следующего прохода.
- `FE-08-04-007` должен использовать ключи `auth.codeEntry.*` и обрабатывать
  `2fa_required` / `CODE_INVALID` / `CODE_ATTEMPTS_EXCEEDED` /
  `RESEND_TOO_SOON` / `CHALLENGE_INVALID`.
