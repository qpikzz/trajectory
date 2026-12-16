# Модуль achievements — подтверждённые достижения и уровни

## Назначение

Выдаёт идемпотентные достижения за подтверждённые учебные действия и освоение, считает опыт/уровень и предоставляет приватную витрину для профиля. Сообщения и обращения к ИИ не являются evidence.

## Границы

Не входит: критерии mastery (`knowledge-check`), генерация учебного плана, движение coins (`coins-wallet`), публикация достижений (`profile`/`privacy-consent`), реальные денежные/тарифные операции.

## Роли и доступ

- `user`: видит собственные полученные достижения, статус/уровень и выбирает доступные для витрины в существующем profile API.
- `achievement evaluator`: внутренний read-only consumer подтверждённых действий, вызов выдачи идемпотентен.
- Только `admin` может отозвать запись отдельным аудируемым действием; обычный пользователь и агент не могут удалять/изменять evidence.
- `user_id` только из сессии; чужие IDs → `404 NOT_FOUND`; все данные пользователя защищены RLS.

## Сценарии

1. Evaluator получает подтверждённый event из планов или knowledge-check и проверяет правило достижения.
2. При выполнении условия создаёт единственную награду с `evidence_type/evidence_id` и передаёт настроенную сумму coins в wallet ровно один раз.
3. Считает XP исключительно из подтверждённых учебных evidence и применяет конфигурируемый порог уровня.
4. Показывает личную витрину. Публичная публикация остаётся выключенной, пока пользователь отдельно не выбрал конкретные данные и аудиторию.

## Правила и валидация

- Учитываются только `confirmed` plan task, успешные `check_attempt`/milestone `topic_mastered` и другие явно разрешённые подтверждённые учебные events. `done`, rest, чат, просмотр/лайк, время в приложении и generated motivation не считаются.
- Все выдачи уникальны по `(user_id, achievement_id)` и идемпотентны по evidence. Изменение критерия не отзывает уже выданное; отзыв только admin с reason и audit record.
- MVP набор, keys/title/description только i18n; coin rewards конфигурируются (стартовые значения — заглушки, задаёт аналитик):

| ID key | Условие | Начальная reward |
|---|---|---:|
| `course_defined` | определённая пользователем цель + показанная карточка мотивации хотя бы одного предмета + минимум одно подтверждённое учебное действие по этому предмету | 20 coins |
| `first_topic_mastered` | первая тема, достигшая правила «реально освоена» в `knowledge-check` | 50 coins |
| `steady_rhythm` | подтверждённое учебное действие в каждый из 7 последовательных календарных дней в timezone settings | 40 coins |
| `no_debts` | все задачи с дедлайном в пределах недели подтверждены; минимум 3 задачи | 40 coins |
| `balance` | за неделю подтверждено ≥80% запланированных учебных задач и пользователь отметил соблюдение всех плановых окон отдыха | 40 coins |

- В `course_defined` подтверждённое действие — обязательное условие по решению владельца, чтобы соответствовать глобальному правилу SPEC-GUIDE. Цель и просмотр карточки сами по себе не выдают achievement.
- Недельные границы — локальные ISO weeks пользователя; пропущенный день разрывает steady rhythm. Система не отправляет стыдящие/давящие сообщения при разрыве и не начисляет за rest.
- Experience ledger append-only: XP source — unique confirmed action; повторное событие не начисляет повторный XP. XP за достижения и coins не конвертируются друг в друга автоматически.
- Порог XP уровня, отображаемый статус и тексты — конфигурация и i18n keys; тип студента не входит в логику наград.
- Награда coins создаётся атомарно с выдачей достижения через идемпотентный wallet interface. Неуспешная запись кошелька не оставляет частично выданное достижение.
- Полученные записи доступны profile showcase как allowlisted achievement id/title/icon/earned_at. Goals, scores, evidence payload и уровень не публикуются по умолчанию.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `achievement_definition` | id, key, title_key, description_key, icon_key, criteria_version, reward_coins, is_active | seed catalog, без пользовательского текста |
| `achievement_award` | id, user_id, achievement_id, evidence_type, evidence_id, criteria_version, awarded_at, revoked_at | unique(user_id, achievement_id); evidence valid |
| `experience_ledger` | id, user_id, amount, reason, source_type, source_id, created_at | append-only; unique(user_id, source_type, source_id) |
| `achievement_revoke_audit` | id, user_id, achievement_id, admin_id, reason_code, created_at | admin-only, append-only |
| `achievement_profile` | user_id, total_xp, level, status_key, version | derived projection; reconciled from ledger |

## Состояния и переходы

Catalog: `active|inactive`. Award: `earned → revoked` только admin; evidence и ledger сохраняются. Profile progress пересчитывается `confirmed_event → xp_added → level/status_updated`; повтор event — `idempotent_noop`. Неизвестный или неподтверждённый event не меняет XP.

## Безопасность

Цели, учебная успеваемость и evidence являются приватными персональными данными. Публичные схемы содержат только явно согласованные поля по отдельным правилам profile/privacy-consent. Никаких свободных описаний evidence в логах. RLS, session user_id, allowlist serialization; admin revoke требует аудитора и не является обычным маршрутом.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Подделка достижения | только подтверждённые server events и evidence FK | event `done`/chat не выдаёт достижение | achievement-evidence |
| Двойная награда | unique award/evidence и атомарный wallet call | параллельный duplicate event создаёт одну award и один credit | achievement-concurrency |
| Фарм сообщениями | события чата не являются источником | массовые chat messages не меняют XP/coins | achievement-anti-farm |
| IDOR в витрине | RLS + owner serializer | чужая earned list → 404 | achievement-security |
| Неправомерная публикация | приватная витрина по умолчанию; профильная явная настройка | без выбора полей/аудитории публикация закрыта | profile-privacy |
| Неаудируемый отзыв | admin-only append-only audit | revoke обычным user запрещён; admin action сохраняет reason | achievement-audit |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | чужой/отсутствующий award | `common.not_found` |
| `ACHIEVEMENT_EVIDENCE_INVALID` | evidence отсутствует, не owner или не confirmed | `achievements.evidence_invalid` |
| `ACHIEVEMENT_ALREADY_EARNED` | пользователь просит повторную выдачу | `achievements.already_earned` |
| `ACHIEVEMENT_REVOKE_FORBIDDEN` | revoke не разрешён actor | `common.forbidden` |
| `ACHIEVEMENT_RATE_LIMITED` | слишком частые запросы | `common.rate_limited` |

## Нефункциональные требования

- Конфиг: `RATE_ACHIEVEMENT_READ`, `RATE_ACHIEVEMENT_WRITE`, `ACHIEVEMENT_COIN_REWARD_*`, `ACHIEVEMENT_XP_REWARD_*`, `ACHIEVEMENT_LEVEL_THRESHOLDS`, `ACHIEVEMENT_STATUS_KEYS`, `ACHIEVEMENT_STREAK_DAYS`, `ACHIEVEMENT_WEEKLY_COMPLETION_MIN`, `ACHIEVEMENT_NO_DEBTS_MIN_TASKS`, `ACHIEVEMENT_CATALOG_VERSION`.
- Награды-заглушки: `course_defined=20`, `first_topic_mastered=50`, остальные по 40 coins; фактические значения задаёт аналитик в конфиге.
- События обрабатываются идемпотентно; вычисление уровня детерминированное, LLM не используется.
- User-facing strings — `achievements.*`, `profile.*`, `common.*` i18n `ru`, `en`, `zh`.

## Реализация (BE-13-12-002)

- Evaluator запускается лениво на `GET /api/v1/achievements/me` и `/me/progress`, идемпотентно; XP начисляется за confirmed `plan_task`, завершённые `check_attempt` (не-used как evidence плана) и `topic_mastered`.
- `no_debts` в текущей реализации — все учебные задачи плана текущей локальной ISO-недели подтверждены (минимум `ACHIEVEMENT_NO_DEBTS_MIN_TASKS`); отдельной привязки deadline к `plan_task` нет.
- `revoke` — сервисная admin-операция `services.achievements.revoke` с записью в `achievement_revoke_audit`; HTTP-маршрут добавит admin-модуль (`BE-14-14-003`).

## Зависимости

- `knowledge-check`: mastery/evidence `topic_mastered`.
- `study-plan`: подтверждённые задачи, даты, локальные недели и отдых.
- `subject-motivation`: наличие опубликованной пользователю subject card.
- `coins-wallet`: `credit_once(user_id, source_type="achievement", source_id, amount)`.
- `profile`: read-only award list, allowlisted showcase; публичность только через отдельное явное согласие.
- `auth`: session, plan; admin revoke через существующие RBAC/audit boundaries.

## Критерии приёмки

- Дано только сообщения чата или задача `done`, Когда evaluator запускается, Тогда award, XP и coins не создаются.
- Дано единственная тема достигла mastery по правилам knowledge-check, Когда событие доставлено повторно, Тогда award и wallet credit существуют ровно по одному разу.
- Дано course_defined conditions без подтверждённого учебного действия, Тогда награды нет; после action по предмету выдаётся одна награда.
- Дано изменение публичного профиля не подтверждено, Тогда earned achievement остаётся приватным.

## Трассировка

- `CRITERIA.md`: MVP-08, MVP-10, MVP-11.
- `QUALITY-RUBRIC.md`: QR-T11.
- `LEGAL.md`: §§3.1, 3.4, 4, 6.