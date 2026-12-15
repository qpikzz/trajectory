# Модуль privacy-consent — версии согласий, удаление и экспортные гарантии

## Назначение

Ведёт версии юридических документов и согласий, фиксирует предоставление/отзыв согласия и координирует безопасный запрос удаления аккаунта. Юридические тексты поставляет команда как версионированные Markdown-документы; спецификация не составляет и не утверждает их.

## Границы

Не входит: правовое заключение и сроки хранения, которые определяет оператор; авторизация/2FA (`auth`); физическое удаление объектов (владелец каждого доменного модуля); архив данных (`study-base`); публичное распространение профиля (`profile`), которое вызывает этот модуль для записи consent evidence.

## Роли и доступ

- `anonymous`: чтение опубликованных `/privacy` и `/terms`.
- `user`: чтение собственных согласий, предоставление/отзыв доступного согласия, запрос/отмена удаления; `user_id` только из сессии.
- `admin`: не просматривает пользовательское содержимое и не может менять историю согласий; операции аудита определены `admin`.
- Данные защищены owner-scoping и PostgreSQL RLS; чужой ресурс отвечает 404.

## Сценарии

1. Публичная страница получает активную версию переведённого Markdown-документа из управляемого командой каталога.
2. При регистрации отдельно фиксируются обязательные `pd_processing`, `terms_acceptance` и, только при отдельном opt-in, `ai_provider_processing`. AI consent не является частью пользовательского соглашения.
3. При создании OpenRouter/Claude ключа пользователь отдельно принимает актуальный `cross_border_transfer` для выбранного провайдера. Gateway проверяет реестр согласий на сервере.
4. Settings показывает активные версии, дату/источник каждого согласия и историю отзыва; пользователь может отозвать отзывное согласие.
5. Когда опубликована новая обязательная версия, прежняя запись не переписывается. Затронутые функции требуют новой записи, но просмотр документов, экспорт, отзыв и удаление остаются доступны.
6. Запрос удаления требует повторного пароля и 2FA; создаётся 1-часовая отсрочка, отправляется уведомление с безопасным способом отмены. Пока запрос ожидает, аккаунт read-only; отмена доступна из текущей ограниченной сессии или одноразового token-ссылки.
7. По истечении часа idempotent worker очищает связанные данные через владельцев модулей, удаляет файлы/чанки/эмбеддинги, ключи и DEK, сессии, доверенные устройства, кэш и память агента, а security logs очищает/анонимизирует по принятой retention policy. Согласия, deletion job, cancel token и другие rows с user reference удаляются; остаётся только минимальная запись факта удаления без `user_id`.
8. Ошибки отдельных шагов удаления не превращают задачу в успешную: шаг повторяется, сохраняется код ошибки без содержимого; завершение ставится только после нулевого результата схемо-обходящей проверки.

## Правила и валидация

- Документы и согласия имеют `document_type`, `version`, `locale`, `effective_at`, `status`; версии неизменяемы и уникальны для типа/языка.
- Версии документов: `privacy_policy`, `terms`, `pd_processing`, `ai_provider_processing`, `cross_border_transfer`, `public_profile_sharing`. Обязательное принятие при регистрации — `pd_processing` и `terms_acceptance`; `ai_provider_processing` — отдельный optional opt-in; `cross_border_transfer` — optional, provider scope `openrouter|claude`; `public_profile_sharing` — explicit opt-in по exact fields snapshot. Публичные `/privacy` и `/terms` не содержат генерируемого юристом текста.
- Принятие — отдельное действие для каждого типа/версии. Checkbox не отмечен по умолчанию. Согласие на AI-провайдера не обязательно для создания аккаунта, но без него блокируются все вызовы LLM.
- Cross-border consent привязывается к конкретному provider и версии документа; при отзыве соответствующий внешний ключ отключается, ciphertext и DEK удаляются. AI consent revoke блокирует дальнейшие LLM-вызовы до нового принятия.
- Отзыв `pd_processing` не интерпретируется кодом как правовое основание для дальнейшего хранения. Система блокирует затронутое обработку и направляет пользователя к управлению аккаунтом; допустимый объём дальнейшего обслуживания требует политики оператора.
- Согласие на публикацию профиля содержит снимок полей/audience и version `public_profile_sharing`; вызывается только после показа полей и явного подтверждения. Отзыв share-link отзывает публикацию и consent authorization.
- Запрос удаления: `password` + второй фактор; pending длится `PRIVACY_DELETION_DELAY_HOURS=1`. До завершения остаются отмена и чтение статуса, остальные изменения данных заблокированы; другие сессии и доверенные устройства отзываются.
- Значения `PRIVACY_BACKUP_RETENTION_DAYS`, `PRIVACY_LOG_RETENTION_DAYS`, `PRIVACY_AUDIT_RETENTION_DAYS` задаёт оператор после юридического решения; до задания запуск удаления на production блокируется конфигурационной проверкой. Резервные копии не восстанавливают удалённый аккаунт: при восстановлении применяется очередь deletion tombstones.
- Append-only аудит не переписывается задним числом. Прямые `user_id` в audit rows конфликтуют с удалением; до запуска требуется утверждённая схема unlinkable subject reference и хранения mapping вне append-only журнала. Этот конфликт не маскируется как «анонимизация».
- Любой экспорт выполняется `study-base`; ссылка одноразовая, срок действия 24 часа, повторный ввод пароля, не более одного создания экспорта в час и лимит архива по тарифу.
- Юридические UI-тексты, письма и ошибки используют ключи `i18n`; тексты документов не переводятся машиной и не генерируются.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `legal_document_version` | `document_type`, `version`, `locale`, `content_ref`, `effective_at`, `status`, `published_at` | неизменяемая версия; текст предоставлен командой |
| `consent_record` | `id`, `user_id`, `consent_type`, `scope`, `document_version`, `accepted_at`, `source`, `metadata` | immutable append-only acceptance event; owner-scoped; metadata — allowlist полей |
| `consent_withdrawal` | `id`, `consent_id`, `withdrawn_at`, `source` | append-only; актуальность выводится из событий, acceptance row не обновляется |
| `deletion_job` | `id`, `user_id`, `requested_at`, `execute_after`, `status`, `cancelled_at`, `completed_at`, `step_state`, `failure_code` | уникальная активная задача на пользователя; повтор идемпотентен; job удаляется при финализации |
| `deletion_cancel_token` | `token_hash`, `deletion_job_id`, `expires_at`, `consumed_at` | одноразовый токен, только hash |
| `deletion_receipt` | `event_id`, `requested_at`, `completed_at`, `result_code`, `retention_policy_version` | не содержит `user_id`, email, IP, содержимого или обратимого идентификатора |

## Состояния и переходы

- Согласие: `not_given` → `active` → `revoked`; новая версия образует новую запись, не меняет старую.
- Обязательная версия: `current` → `reacceptance_required` при публикации версии; доступ к затронутой обработке остаётся заблокирован до повторного принятия.
- Удаление: `requested` → `scheduled` → `cancelled|running` → `completed|retryable_failure`; отмена допустима только до `running`; повтор worker не дублирует side effects.
- Удаление после начала `running` необратимо; задача повторяет failed шаги по operation key.
- При финализации удаляются deletion job и cancel token вместе со всеми прочими таблицами, содержащими `user_id`; статуса после hard deletion нет, только необратимая receipt без связки с аккаунтом.

## Безопасность и доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Поддельное согласие клиента | серверный version check, отдельные записи и аудит события | устаревшая версия, пропущенный checkbox и boolean подмена | `privacy-security` |
| Продолжение внешней передачи после отзыва | gateway проверяет активный consent на каждый вызов; удаление provider key при revoke | отзыв AI/cross-border, последующий вызов блокируется | `privacy-security` |
| Частичное удаление | идемпотентные шаги и schema walker по всем таблицам с `user_id` | после `completed` проверяется 0 строк | `privacy-deletion-tests` |
| Отмена/выполнение одновременно | транзакционное сравнение статуса и execution lock | cancel/worker гонка в границе часа | `privacy-deletion-tests` |
| Повторное использование cancel token | одноразовый hash-токен и ограниченный TTL | повторный token и чужой job ID | `privacy-security` |
| Утечка документов или неверный locale | версионированный allowlist документов | только опубликованные locale/version доступны без сессии | `privacy-pages-tests` |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `CONSENT_REQUIRED` | обязательная активная версия отсутствует | `privacy.consent.required` |
| `CONSENT_VERSION_OUTDATED` | версия не актуальна | `privacy.consent.version_outdated` |
| `CONSENT_NOT_REVOCABLE` | системная/неотзывная запись | `privacy.consent.not_revocable` |
| `DELETION_REAUTH_REQUIRED` | повторный пароль/2FA не подтверждён | `privacy.deletion.reauth_required` |
| `DELETION_ALREADY_SCHEDULED` | запрос удаления уже ожидает | `privacy.deletion.already_scheduled` |
| `DELETION_ALREADY_RUNNING` | необратимый worker уже стартовал | `privacy.deletion.already_running` |
| `DELETION_CANCEL_EXPIRED` | токен отмены недействителен/истёк/использован | `privacy.deletion.cancel_expired` |
| `RATE_LIMITED` | превышена частота запроса | `common.error.rate_limited` |
| `NOT_FOUND` | чужой/несуществующий ресурс | `common.error.not_found` |

## Нефункциональные требования

- API пользовательских данных `no-store`; CSRF для мутаций; повторный пароль свежий не более 10 минут, второй фактор проверяется в момент запроса.
- Удаление запускается асинхронно и не подтверждается до очистки всех владельцев данных. Очередь переживает рестарт, retry ограничен и наблюдаем.
- Логи содержат только ID операции, owner-independent event ID, имя шага и код; не содержат email, документ, ключи или токены.
- Резервное хранение и legal retention — конфигурация только после решения владельца; конкретные сроки этой спецификацией не назначаются.
- AI-вызовы в модуле отсутствуют.

## Зависимости

- `auth`: `verify_step_up(user_id, password, second_factor)`, ограниченная deletion-pending сессия.
- `llm-gateway`: `disable_provider_key(user_id, provider)`, `assert_ai_consent(user_id)`.
- `profile`: `revoke_public_share(user_id)` и запись versioned public-profile consent.
- `study-base`, `notes`, `curriculum`, `schedule`, `chats`, `agent-tools`, `study-plan`, `knowledge-check`, `achievements`, `wallet`, `stats`: `delete_user_data(user_id, operation_id) -> DeletionResult`.
- `security-baseline`: лимиты, маскирование и error envelope.

## Критерии приёмки

- Дано opt-in AI checkbox выключен, Когда регистрация завершена, Тогда согласие AI не создаётся и LLM-вызов отклоняется без передачи данных.
- Дано новая версия документа, Когда пользователь продолжает затронутую обработку без подтверждения, Тогда функция блокируется, но export/delete остаются доступны.
- Дано удаление отменено в пределах часа, Когда worker начинает исполнение, Тогда ничего не удаляется.
- Дано deletion worker завершён, Когда схема сканируется по всем таблицам со столбцом `user_id`, Тогда остаток строк пользователя равен нулю, а receipt не содержит обратимого идентификатора.
- Дано OpenRouter consent отозван, Когда gateway выбирает provider, Тогда вызов невозможен и ciphertext/DEK ключа удалены.

## Трассировка

- `CRITERIA.md`: MVP-09, MVP-10, MVP-11.
- `LEGAL.md`: согласие на обработку, отдельные согласия, трансграничная передача, права субъекта, локализация, уведомление об инцидентах и хранение/удаление.
- Связанные документы: `auth`, `llm-gateway`, `study-base`, `profile`, `admin`, `settings`.

## Реализация BE-13-13-004

- `deletion_job`, `deletion_cancel_token`, `deletion_receipt`; RLS на `deletion_job`.
- `GET/POST/DELETE /privacy/deletion`, `POST /privacy/deletion/cancel`, `POST /privacy/deletion/step-up`.
- Read-only во время `scheduled`: изменяющие запросы отклоняются `409 DELETION_ALREADY_SCHEDULED`.
- Worker `maintain_deletions`: удаление файлов, всех строк таблиц с `user_id`, `users`, schema walk
  с требованием нуля остатков и запись receipt без `user_id`; частичный сбой оставляет задачу
  `running` с `failure_code` для безопасного retry.
- В production требуется задать retention-сроки, иначе `503 DELETION_CONFIGURATION_REQUIRED`.
- Экспорт использует `/api/v1/storage/export` (ZIP, повторный пароль, one-time link).