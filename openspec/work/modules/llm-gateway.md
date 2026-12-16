# Модуль llm-gateway — единая точка вызова LLM

## Назначение

Единственная точка вызова моделей для всех модулей trajectory. Gateway собирает минимальный изолированный контекст, применяет лимиты, вызывает провайдера через адаптер, валидирует структурированный ответ Pydantic-схемой и учитывает фактические или оценочные токены.

## Границы

Не входит: политика safety (модуль `ai-safety`), формирование учебного плана (модуль `study-plan`), хранение пользовательского профиля и согласий. Gateway не исполняет ответы модели как команды и не принимает `user_id` из тела запроса; согласия проверяет через `privacy-consent`.

## Роли и доступ

- Внутренние вызовы могут выполнять только сервисные функции модулей со стартовой сессией пользователя.
- `user`: косвенно использует gateway через защищённые чат-, onboarding-, plan-функции.
- `admin`: может снимать штраф и просматривать агрегированную статистику лимитов, не текст промптов.
- Поля провайдера, модели, ключа и URL пользовательским запросом не принимаются.

## Сценарии

1. Модуль вызывает `complete`, `structured_complete` или `embed`; gateway получает `user_id` только из серверной сессии.
2. Gateway проверяет активное согласие `ai_provider_processing`; для OpenRouter/Claude также проверяет актуальный provider-specific `cross_border_transfer`. Затем проверяет лимиты, safety и tainted-контент, резервирует лимит по `max_tokens`, выбирает адаптер и системный ключ или ключ владельца.
3. После ответа записывает фактические входные и выходные токены. Если провайдер не сообщает их, оценки получает локальный или настроенный токенайзер.
4. При исчерпании лимита новая LLM-функция отклоняется до времени сброса; детерминированные планирование, заметки и статистика остаются доступны.
5. При сбое ключа пользователя gateway не переключается на системный ключ и возвращает выбор повторить или использовать системный ключ явным согласием пользователя.

## Правила и валидация

### Интерфейс

```text
complete(task, payload, purpose, max_tokens) -> LLMText
structured_complete(task, payload, schema: Pydantic, purpose, max_tokens, validation_retries=1) -> Pydantic
embed(text, purpose) -> vector
apply_penalty(user_id, factor, reason, expires_at) -> PenaltyResult
```

- `structured_complete` допускает от 0 до 1 повторной генерации при ошибке валидации Pydantic-схемы; вызывающий модуль может задать `validation_retries=0` для строгого бюджета одного вызова.
- Повторный вызов не использует данные чужого пользователя и сохраняет тот же план лимитов.
- Адаптеры провайдеров не вызываются вне gateway.

### Провайдеры и модели

| План | Роль модели | Значение конфигурации |
|---|---|---|
| `free` | бесплатная модель OpenRouter | `LLM_MODEL_FREE` |
| `plus` | бесплатная модель OpenRouter | `LLM_MODEL_PLUS` |
| `pro` | бесплатная модель OpenRouter | `LLM_MODEL_PRO` |

Системный провайдер — OpenRouter. Допускаются только бесплатные модели с суффиксом `:free`; платные ID отклоняются до сетевого запроса. Claude остаётся доступным через отдельный адаптер только при разрешении пользователя и согласии на трансграничную передачу. Названия моделей не хардкодятся: актуальные бесплатные ID проверяет человек по каталогу OpenRouter.

### Адаптер OpenRouter

Реализация `BE-06-08-001` находится в `backend/src/trajectory_backend/llm_gateway/`.

- `LLMGateway.complete(task, payload, purpose, max_tokens)` собирает системное сообщение из `task` и пользовательское из `payload`, выбирает модель по плану и возвращает `LLMText`.
- `LLMGateway.structured_complete(...)` добавляет к заданию JSON Schema Pydantic-модели, парсит JSON и валидирует его; при невалидном ответе допускается не более одного повтора (`validation_retries` принимает только `0` или `1`). После исчерпания повторов возвращается `LLM_VALIDATION_FAILED`.
- `ModelRegistry` берёт имена из `LLM_MODEL_FREE`, `LLM_MODEL_PLUS`, `LLM_MODEL_PRO` и проверяет, что каждое заканчивается на `:free`. Пустые и платные значения дают `LLMConfigurationError` до вызова провайдера. `LLM_EMBEDDING_MODEL` задаёт локальную модель эмбеддингов (по умолчанию `local-lexical`).
- `OpenRouterProvider` вызывает фиксированный `https://openrouter.ai/api/v1/chat/completions` с `Authorization: Bearer <OPENROUTER_API_KEY>`, `HTTP-Referer` из `APP_PUBLIC_URL` и `X-Title: trajectory`. `OPENROUTER_TIMEOUT_SECONDS` задаёт таймаут; TLS-проверка не отключается, redirect не следуются.
- OpenRouter не предоставляет embeddings API, поэтому `OpenRouterProvider.embed` возвращает детерминированный локальный `lexical_embedding` без сетевого вызова. RAG остаётся бесплатным; качество поиска lexical.
- Ошибки нормализуются без тела ответа провайдера: `LLM_PROVIDER_UNAVAILABLE` для сети/таймаута/5xx/402/404 и некорректного ответа, `LLM_KEY_INVALID` для 401/403, `LLM_RATE_LIMITED` для 429.
- `SecretScrubber` удаляет известные значения секретов, `Authorization`, `Bearer`, `Basic`, `access_token`, `api_key`, `client_secret` и пароли из строк ошибок и будущих логов. Содержимое промптов и тело ответа не логируются. `OPENROUTER_API_KEY` также передаётся в скрабберы чатов и проверки знаний.
- `MockLLMProvider` позволяет тестировать gateway без сети; интеграционные тесты адаптера используют `httpx.MockTransport`.

### Лимиты

Все значения параметризованы конфигом `plans`:

| План | Суточный лимит токенов | Месячный лимит токенов | Запросы в минуту | Контекст и выход |
|---|---:|---:|---|
| `free` | 20 000 | 120 000 | `LLM_RPM_FREE` | `LLM_MAX_CONTEXT_FREE`, `LLM_MAX_OUTPUT_FREE` |
| `plus` | 60 000 | 240 000 | `LLM_RPM_PLUS` | `LLM_MAX_CONTEXT_PLUS`, `LLM_MAX_OUTPUT_PLUS` |
| `pro` | 100 000 | 480 000 | `LLM_RPM_PRO` | `LLM_MAX_CONTEXT_PRO`, `LLM_MAX_OUTPUT_PRO` |

Значения взяты из матрицы AN-04-01-002. Суточное окно определяется часовым поясом пользователя из settings; по умолчанию `Europe/Moscow`. В ответе и UI показывается время сброса ISO-8601 с смещением часового пояса.

### Токены и штрафы

- До вызова gateway резервирует `max_tokens`, включая с учётом оцененного входа по лимиту. Резерв атомарно обновляется при конкурентных запросах.
- После ответа фактические `tokens_in/tokens_out` берутся из ответа провайдера; при отсутствии они оцениваются токенайзером.
- Остаток не допускает отрицательного значения.
- `apply_penalty` принимает множитель `factor`, причину и `expires_at`, и применяет `remaining *= factor`, минимум 0.
- Штраф снимается в конце суток или администратором через явное действие.
- При штрафе со своим ключом gateway не списывает суточные токены платформы, а заменяет поведение кулдауном по `ai-safety`.

### Собственные ключи

- Поддерживаемые провайдеры: OpenRouter (системный, только бесплатные модели `:free`) и Claude.
- Ввод только через settings → тестовый минимальный вызов → подтверждение сохранения.
- Успешный ключ хранится как ciphertext, nonce, `key_version`, provider, last4 и created_at. Для каждого пользователя используется отдельный DEK; DEK шифруется KEK из секрета окружения.
- Шифрование: AES-256-GCM. Ключ показывается пользователю один раз, далее — маска.
- Расшифровка возможна только внутри gateway непосредственно перед вызовом внешнего провайдера.
- Ротация KEK выполняется по `key_version`; удаление уничтожает ciphertext и DEK-запись.
- Пользовательский URL запрещён. Адреса провайдеров фиксированы. Redirect вне allowlist запрещён; TLS, таймауты и лимиты попыток задаются конфигом.
- Скруббер gateway удаляет ключи и типовые форматы ключей из логов, трасс, метрик и ошибок. Нормализованная ошибка провайдера не содержит тело ответа.
- При собственном ключе платформенный суточный лимит токенов не применяется. Работают лимиты RPM, ai-safety и кулдаун.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `llm_usage` | `user_id`, `ts`, `purpose`, `provider`, `model`, `tokens_in`, `tokens_out`, `key_source` | `key_source=system|own`; PK исключает дубликаты резервов |
| `llm_token_reservation` | `user_id`, `request_id`, `reserved`, `consumed`, `status`, `expires_at` | атомарный `reserved - consumed`, TTL |
| `llm_penalty` | `user_id`, `factor`, `reason`, `expires_at`, `removed_at`, `created_by` | причина без текста промпта |
| `llm_provider_key` | `user_id`, `provider`, ciphertext, nonce, `key_version`, `last4`, `created_at`, `deleted_at` | не содержит plaintext или URL |
| `llm_kek_version` | `key_version`, metadata | KEK хранится только в secret manager |
| `llm_cache` | namespace, key_hash, purpose, response, created_at, ttl | персональный namespace для ответов с ПДн |

- Общий кэш не содержит персональные данные.
- Содержимое промптов по умолчанию не логируется.

## Состояния и переходы

`available` → `reserved` → `consumed|released|penalized` → `reset_by_timezone`. Системный ключ может перейти в `provider_error`; собственный ключ может перейти в `key_error` или `provider_error`, но не в системный ключ автоматически.

## Безопасность

- Контекст собирается только запросами с `user_id` из сессии.
- RLS обязателен для документов, чанков, заметок, чатов, памяти агента и usage; приложение без контекста пользователя получает 0 строк.
- Пользовательский namespace кэша обязателен для персонального ответа.
- Адреса провайдеров фиксированы; пользовательские redirect и URL запрещены.
- Ключ не возвращается ни одним endpoint.
- Каждый вызов требует активного согласия `ai_provider_processing`; OpenRouter/Claude дополнительно требуют отдельное, актуальное и привязанное к провайдеру согласие `cross_border_transfer`. Запись и версия читаются на сервере из `privacy-consent`; входной boolean/версия клиента не являются доказательством согласия.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Spoofing чужого user_id | извлечение ID только из сессии | ID в теле игнорируется/отклоняется | backend-security |
| Чужой RAG-контекст | RLS и фильтр user_id | два пользователя, маркеры A/B | data-security |
| Утечка ключа | AES-GCM, scrubber, allowlist ответов | скан логов и API форматов ключей | security-ci |
| SSRF | фиксированные провайдеры, TLS, redirect allowlist | подстановка URL и redirect | integration-security |
| Race лимита | атомарный резерв и upsert | параллельные запросы с общим лимитом | load-tests |
| Тихое переключение ключа | явная ошибка и выбор | own-key provider failure | integration-tests |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `LLM_LIMIT_EXCEEDED` | суточный лимит или пенальти исчерпал остаток | `llm.limit_exceeded` |
| `LLM_COOLDOWN` | safety-кулдаун активен | `llm.cooldown` |
| `LLM_PROVIDER_UNAVAILABLE` | провайдер недоступен | `llm.provider_unavailable` |
| `LLM_KEY_INVALID` | собственный ключ отклонён тестом | `llm.key_invalid` |
| `LLM_KEY_REQUIRED` | собственный ключ отсутствует для явного выбора пользователя | `llm.key_required` |
| `AI_PROVIDER_CONSENT_REQUIRED` | нет отдельного актуального AI-processing consent | `privacy.ai_provider_required` |
| `LLM_VALIDATION_FAILED` | Pydantic-схема не валидна после допустимого повтора | `llm.validation_failed` |
| `LLM_CROSS_BORDER_CONSENT_REQUIRED` | нет согласия для зарубежного провайдера | `privacy.cross_border_required` |
| `LLM_RATE_LIMITED` | превышен RPM | `llm.rate_limited` |

## Нефункциональные требования

- LLM-вызовы имеют таймауты и лимиты concurrency из конфигурации.
- Бюджет потока: 1 основной вызов; один повтор только для невалидного structured output.
- Кэш персональных ответов хранится по namespace пользователя с TTL из конфигурации.
- Метрики включают provider/model/purpose/key_source без текста промпта.

## Зависимости

- `ai-safety`: `screen_user_text`, `screen_output`, `check_tool_call`.
- `privacy-consent`: проверка AI-processing и provider-specific cross-border consent.
- `auth`: валидная сессия и текущий plan.
- `settings`: timezone и хранилище ключей.
- `curriculum-upload`, `notes`, `study-plan`, `chats`: данные и purpose-контракты.

## Критерии приёмки

- Дано два пользователя с уникальными маркерами RAG, Когда запрос отправлен от второго, Тогда контекст и ответ не содержат маркеров первого.
- Дано суточный лимит и остаток у пользователя, Когда reserve превышает остаток, Тогда вызов не происходит и ответ сообщает время сброса.
- Дано собственный ключ провайдера с provider-error, Когда вызов fails, Тогда системный ключ не используется.
- Дано невалидный `structured_complete`, Когда один повтор также невалиден, Тогда возвращается `LLM_VALIDATION_FAILED`.
- Дано penalty factor 0.5 и остаток 10, Когда apply_penalty выполнен, Тогда остаток равен 5 и не ниже нуля.
- Дано попытка SSRF URL, Когда gateway обрабатывает ввод, Тогда вызов отклонён до сетевого запроса.

## Трассировка

- `CRITERIA.md`: DEF-03, MVP-09, MVP-11.
- `LEGAL.md`: локализация и трансграничная передача персональных данных.
- `QUALITY-RUBRIC.md`: QR-01—QR-06.

### Реализация BE-07-08-002

Конфигурация задаётся через
`LLM_DAILY_TOKENS_{FREE,PLUS,PRO}` и `LLM_MONTHLY_TOKENS_{FREE,PLUS,PRO}`.
Premium из аналитики соответствует существующему идентификатору `pro`.

Резерв и фактические токены используют одну строку `llm_usage`. Вызов резервирует
оценку UTF-8 входа и запрошенный максимум выхода. По завершении неизменяемая
строка учитывает токены провайдера и сохраняет время начала запроса.
Ошибка провайдера освобождает резерв. Для аварийного завершения процесса действует TTL.
Отчётность и проверка лимита учитывают только действующие резервы.
Аккаунты без часового пояса используют Europe/Moscow. Для IANA timezone используется отдельная пользовательская
запись `llm_usage_preferences`; интерфейс изменения timezone относится к настройкам.
Заготовка `apply_penalty` не списывает токены. Собственные ключи и штрафы остаются
в задачах соответствующих блоков.

### Реализация BE-14-13-006

- `llm_provider_key` и `llm_provider_dek`: API-ключ шифруется AES-256-GCM случайным per-user DEK, DEK обёрнут KEK из `LLM_KEY_KEK` (в dev допустим вывод из `AUTH_HMAC_KEY`, в production KEK обязателен).
- Consent проверяется server-side до сохранения и до использования ключа: `ai_provider_processing` и отдельный `cross_border_transfer` для `openrouter|claude` с текущей версией и scope; отзыв cross-border consent удаляет ключ.
- `services.provider_keys.provider_for_user` — серверный выбор пользовательского ключа; системный ключ при ошибке/отсутствии собственного не подставляется (`LLM_KEY_REQUIRED`).
- Ошибки проверки: `400/401/403` → `PROVIDER_KEY_INVALID`, `429` → `RATE_LIMITED`, сеть/5xx → `LLM_PROVIDER_UNAVAILABLE`.

### Реализация BE-11-08-002 (embeddings и RAG)

- `LLMGateway.embed(text, purpose="indexing", user_id=...)` вызывает провайдера через
  `LLMProvider.embed`; `OpenRouterProvider` не делает сетевой вызов и возвращает
  детерминированный `lexical_embedding`, поскольку OpenRouter не предоставляет
  embeddings API. Имя модели задаёт `LLM_EMBEDDING_MODEL` (по умолчанию `local-lexical`).
- Индексация имеет отдельный суточный бюджет `INDEXING_BUDGET_{FREE,PLUS,PRO}` и не
  расходует суточный/месячный лимит чата. При недоступности провайдера используется
  детерминированный `lexical_embedding`.
- Эмбеддинги и суммаризации кэшируются в `llm_cache` с ключом, содержащим `user_id`
  (или `chat_id` для сводки), и TTL `LLM_CACHE_TTL_DAYS`.
- Поиск RAG фильтрует `user_id`, `indexed`, `status=ready`, `deleted_at IS NULL` и
  возвращает `document_id`/`chunk_id` для citations. Лимиты: `RAG_FRAGMENT_LIMIT`,
  `RAG_MAX_CHUNKS_PER_DOCUMENT`, `RAG_MIN_SCORE`, `RAG_CANDIDATE_LIMIT`.
