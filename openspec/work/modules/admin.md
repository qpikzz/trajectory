# Модуль admin — ограниченное администрирование и аудит

## Назначение

Предоставляет минимальные инструменты поддержки пользователей, модерации безопасности и просмотра агрегированной статистики, не открывая администраторам пользовательские заметки, документы, чаты или полный текст LLM-контекста.

## Границы

Не входит: просмотр/редактирование пользовательского содержимого; удаление аккаунта от имени пользователя; изменение согласий; автоматическое наказание без safety event; произвольное начисление монет; экспорт пользовательских данных; правовые/платёжные решения.

## Роли и доступ

- Только `admin`, полученный из серверной сессии и проверенный на каждом `/api/v1/admin/*` endpoint.
- Admin: обязательная 2FA на каждый вход, без доверенных устройств, idle 30 минут / absolute 8 часов; повторный пароль не старше 10 минут для каждой изменяющей/разрушительной операции.
- `user_id` актора только из сессии; target ID — явный параметр admin endpoint, валидируется до доступа; чужой/отсутствующий target одинаково отвечает 404.
- Append-only `audit_log` фиксирует actor, action, target pseudonymous reference, timestamp, truncated IP, reason code; не содержит content.

## Сценарии

1. Поиск пользователя по username/email возвращает только ограниченные метаданные: ID, username, маску email, статус, план, даты создания/последней активности и агрегаты usage.
2. Администратор блокирует/разблокирует аккаунт; блокировка немедленно отзывает сессии и trusted devices. Каждое действие требует step-up и аудита.
3. Администратор меняет тариф немедленно через `billing`; ресурсы сверх лимита остаются доступны для чтения/удаления.
4. Coin correction возможна только как исправление/реверсия уже подтверждённого reward transaction по правилам `coins-wallet`; произвольный grant запрещён.
5. Администратор снимает существующий token penalty через `llm-gateway`; запрос и результат записываются в audit.
6. Модерация показывает очередь `ai-safety` событий с reason code, временем, ограниченным коротким фрагментом и safe metadata. Quarantined document виден только как metadata; ни download, ни preview не предоставляются.
7. Администратор может сбросить активный safety cooldown с обязательным reason code, step-up и append-only записью.
8. Dashboard показывает агрегаты регистрации, активности, usage LLM по тарифам и ошибки; никакого персонального текста, prompt или key.
9. Audit screen читает append-only журнал; изменение и удаление записей отсутствует.

## Правила и валидация

- `admin` маршрут недоступен через UI и API до role check; скрытие навигации не является защитой.
- Все mutations требуют CSRF, Origin/Referer, свежую парольную step-up сессию (≤10 минут), reason code из i18n-key enum и audit write в той же транзакции.
- Админ не читает содержимое `notes`, `documents`, `chats`, `agent_memory`, prompts или embeddings. Moderation fragment ограничен `SAFETY_MODERATION_FRAGMENT_CHARS` и выводится как plain text.
- User search response маскирует email; поисковый запрос не записывается plaintext в логи. Не возвращать дату рождения, персональную цель и тип студента.
- Метрики агрегируются; группы с количеством ниже `ADMIN_METRIC_MIN_COHORT` (config, значение устанавливает privacy owner) не показывают детализацию.
- Coin correction вызывает только wallet admin correction/reversal с evidence/source ID; величина не превосходит исходную награду. Причина — фиксированный код, произвольный комментарий с ПДн не принимается.
- Снятие penalty — только для существующей активной penalty; произвольный factor/лимит пользовательскому API недоступен.
- Block/unblock, tariff change, coin correction, penalty removal, cooldown reset требуют повторного пароля и audit event.
- Администратор не может удалить/понизить последнего admin; соблюдает auth invariants.
- Все UI, причины, статусы и тексты ошибок — i18n keys.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `admin_audit_event` | `actor_ref`, `target_ref`, `action`, `reason_code`, `created_at`, `ip_truncated`, `metadata_allowlist` | append-only; без тела запроса/контента |
| `admin_moderation_view` | `event_id`, `category`, `level`, `status`, `created_at`, bounded fragment, safe reason code | source `ai-safety`; metadata only for quarantined files |
| `admin_metric_aggregate` | bucket, plan, metric, value, computed_at | агрегаты; минимум cohort configurable |
| `admin_user_result` | user ID, username, masked email, status, plan, timestamps, bounded usage aggregates | read-only projection; no content |

## Состояния и переходы

- User: `active` → `disabled` → `active`; disable revokes sessions/trusted devices in same transaction.
- Moderation item: `queued` → `reviewed|escalated`; review records decision code, not copied content.
- Penalty: `active` → `removed_by_admin`; original row remains auditable.
- Safety cooldown: `active` → `cleared_by_admin`; event reason required.
- Admin audit events: append-only, no update/delete transition.

## Безопасность и доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Неправомерный доступ к admin API | RBAC + 2FA session + fresh password step-up | user session calls each admin endpoint | `admin-security` |
| Админ читает частное содержимое | projections/allowlist exclude note, chat, document body | schema and API snapshots assert forbidden fields absent | `admin-privacy-tests` |
| Незарегистрированное изменение | audit same transaction and append-only DB policy | mutation produces one audit row; update/delete rejected | `admin-audit-tests` |
| Массовый вывод/перебор пользователей | rate limit, bounded pagination, masked email | query flood and pagination bounds | `admin-security` |
| Arbitrary coins/plan abuse | wallet and billing domain constraints | attempt free grant / invalid plan / over-source correction | `admin-domain-tests` |
| Quarantined file access | metadata-only view | download/preview through admin returns no bytes | `admin-privacy-tests` |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `FORBIDDEN` | отсутствует admin role | `common.error.forbidden` |
| `ADMIN_REAUTH_REQUIRED` | password step-up stale/missing | `admin.reauth.required` |
| `ADMIN_REASON_REQUIRED` | mutation без допустимого reason code | `admin.reason.required` |
| `ADMIN_CONTENT_ACCESS_DENIED` | endpoint пытается вернуть private content | `admin.content.denied` |
| `LAST_ADMIN` | действие затрагивает последнего admin | `admin.last_admin` |
| `NOT_FOUND` | target чужой/несуществующий | `common.error.not_found` |
| `RATE_LIMITED` | предел admin query/action превышен | `common.error.rate_limited` |

## Нефункциональные требования

- Audit append-only, экспорт из admin UI запрещён, список пагинирован и no-store.
- Admin logs не содержат email search string, safety fragment, ключи, chat content или причины в свободном тексте.
- Metrics cache инвалидируется по batch, не содержит rows по отдельным пользователям; query budget задаёт конфиг.
- Доступ к данным ограничен конкретной функцией; невозможна общая админская SQL-консоль.
- LLM-вызовов admin не делает.

## Зависимости

- `auth`: admin role/session/2FA, step-up и последний-admin check.
- `ai-safety`: `list_moderation_metadata`, `review_event`, `clear_cooldown(user_id, reason_code, actor_id)`.
- `billing`: `change_plan(target_user_id, plan_id, actor_id, reason_code)`.
- `coins-wallet`: `correct_confirmed_reward(target_user_id, source_id, amount, actor_id)`.
- `llm-gateway`: агрегаты usage и снятие penalty.
- `security-baseline`: rate limits, i18n errors, masked logging.

## Критерии приёмки

- Дано admin запросил moderation item, Когда API отвечает, Тогда возвращаются только allowlisted metadata и короткий fragment, но не chat/document body.
- Дано user пытается вызвать admin endpoint, Когда сервер проверяет роль, Тогда ответ отказа не содержит данных target.
- Дано admin пытается начислить произвольные coins, Когда wallet проверяет evidence, Тогда операция отклоняется и audit event фиксирует отказ по коду.
- Дано admin изменил plan/блокировку/cooldown, Когда транзакция коммитится, Тогда есть свежий reauth и append-only audit event.
- Дано целевая группа метрик меньше privacy threshold, Когда dashboard строится, Тогда детализация скрыта.

## Трассировка

- `CRITERIA.md`: MVP-09, MVP-10, MVP-11.
- `LEGAL.md`: минимизация, разграничение доступа, журналирование и права субъекта; срок audit retention требует решения оператора.
- Связанные документы: `auth`, `ai-safety`, `llm-gateway`, `coins-wallet`, `billing`, `privacy-consent`.
