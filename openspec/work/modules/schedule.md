# Модуль schedule — пользовательское расписание

## Назначение

Хранит повторяющиеся занятия, разовые события, дедлайны и семестровую сетку. Предоставляет study-plan read-only доступ к занятым интервалам.

## Границы

Не входит: генерация учебного плана (study-plan), импорт и OCR-распознавание расписания (curriculum-upload), автоматическое планирование и автоматическое разрешение конфликтов.

## Роли и доступ

- `user` вручную создаёт, читает, изменяет и удаляет собственные события.
- `user_id` только из сессии; чужие события — `404 NOT_FOUND`.
- Сервис `study-plan` получает только read-only занятые интервалы для выбранного user_id из trusted internal context.

## Сценарии

1. Пользователь задаёт семестр и дату начала первой недели/её чётность.
2. Создаёт еженедельные pattern, разовые event и дедлайны.
3. Просматривает неделю или месяц в timezone из settings.
4. Система определяет совпадение занятий и показывает конфликт; не перемещает и не удаляет события.
5. Study-plan получает занятость диапазона через read-only интерфейс.
6. Импорт предложений из текста/изображения доступен через curriculum-upload; подтверждение обязательно.

## Правила и валидация

- Pattern: weekday ISO 1–7; локальное время `HH:mm`; `start < end`; учёт переходов DST производится в timezone пользователя.
- `SCHEDULE_TITLE_MAX_CHARS`, `SCHEDULE_PLACE_MAX_CHARS`, `SCHEDULE_WEIGHT_MIN/MAX`, `SCHEDULE_SEMESTER_LIMIT` заданы конфигом; отображаемые тексты ошибок — i18n `schedule.*`, `common.*`.
- Чётность `every|even|odd`; `even`/`odd` вычисляется относительно `semester.first_week_parity` и `start_date`.
- Semester: диапазон даты начала/окончания; `first_week_parity=even|odd`; пользователь задаёт, не вычисляет LLM.
- Event — локальный интервал с timezone; DST ambiguous/nonexistent time требует явного выбора или отклоняется.
- Deadline: due_at, предмет, название, вес; title length и вес задаются `SCHEDULE_*` параметрами; due_at хранится UTC с представлением timezone user.
- Дубликат pattern разрешён, если время различается. Перекрытия event/pattern и deadline с учебным блоком подсвечиваются как `conflict`, но сохраняются, пока пользователь сам не исправит.
- Список предметов ограничен только `subject` пользователя.
- Всё расписание изменяет только пользователь; импорт лишь создаёт предложения.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `semester` | id, user_id, start_date, end_date, first_week_parity, timezone, created_at | один/несколько согласно конфигу |
| `schedule_pattern` | id, user_id, weekday, start_time, end_time, subject_id, place, parity, semester_id | subject same user; valid interval |
| `schedule_event` | id, user_id, starts_at, ends_at, subject_id, title, place, source | single occurrence; source manual/import-confirmed |
| `deadline` | id, user_id, due_at, subject_id, title, weight, source | subject same user |

## Состояния и переходы

`active ↔ conflict`; пользовательская правка пересчитывает статус. Удаление — `deleted`. Импортированное предложение не становится `active` до подтверждения и превращается в обычный pattern/event по выбранному пользователем типу.

## Безопасность

Все сущности защищены RLS. Внутренний interface study-plan не имеет методов записи и принимает диапазон дат; user_id приходит из контекста сессии и проверяется сервисным gateway. Имена/места не включаются в системные логи.

### Доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| IDOR по событиям | session scope + RLS | B читает/меняет A event → 404 | schedule-security |
| Пересечение границ времени | strict timezone/DST validation | boundary and DST cases | schedule-tests |
| Некорректная чётность | parity relative to semester anchor | generated-week matrix | schedule-tests |
| Незапрошенная запись импортом | proposal/confirmation boundary | no confirm → no events | import-tests |
| Изменение через study-plan | read-only interface | attempt write through service port rejected | integration-tests |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `NOT_FOUND` | чужой/отсутствующий resource | `common.not_found` |
| `SCHEDULE_INVALID_INTERVAL` | неверное время или даты | `schedule.invalid_interval` |
| `SCHEDULE_TIME_AMBIGUOUS` | DST время неоднозначно | `schedule.time_ambiguous` |
| `SCHEDULE_SUBJECT_INVALID` | subject чужой/неактивный | `schedule.subject_invalid` |
| `SCHEDULE_VERSION_CONFLICT` | stale ETag при изменении | `schedule.version_conflict` |
| `SCHEDULE_IMAGE_PARSER_UNAVAILABLE` | OCR/vision интеграция недоступна/не утверждена | `schedule.image_parser_unavailable` |
| `SCHEDULE_IMPORT_CONFIRMATION_REQUIRED` | импорт не подтверждён полностью | `schedule.import_confirmation_required` |
| `SEMESTER_IN_USE` | удаление семестра, на который ссылаются patterns | `schedule.semester_in_use` |
| `VALIDATION_ERROR` | схема запроса | `common.validation_error` |
| `RATE_LIMITED` | превышена частота | `common.rate_limited` |

## Нефункциональные требования

- Параметры конфигурации: `RATE_SCHEDULE_READ`, `RATE_SCHEDULE_WRITE`, `RATE_SCHEDULE_IMPORT`, `SCHEDULE_MAX_RANGE_DAYS`, `SCHEDULE_IMPORT_TEXT_MAX_CHARS`, `SCHEDULE_IMPORT_CACHE_TTL`, `SCHEDULE_TITLE_MAX_CHARS`, `SCHEDULE_PLACE_MAX_CHARS`, `SCHEDULE_WEIGHT_MIN/MAX`, `SCHEDULE_SEMESTER_LIMIT`.
- LLM не используется для CRUD и конфликтов. Если архитектура выберет vision LLM для картинки расписания: не более 1 вызова на изображение, кэш по content hash в namespace пользователя, ручной ввод как детерминированный фолбэк.
- Для детерминированного извлечения текста нет LLM-вызова; кэш результата приватный по user namespace; фолбэк — ручное создание.
- Часовой пояс — setting пользователя; default timezone задаёт settings.

## Зависимости

- `auth`: user session.
- `settings`: timezone.
- `curriculum-upload`: import proposals and confirmation.
- `study-plan`: `get_busy_intervals(user_id, from, to) -> list[BusyInterval]` read-only.
- `study-base`: uploaded schedule image id.

## Критерии приёмки

- Дано event другого пользователя, Когда пользователь запрашивает его, Тогда ответ `404 NOT_FOUND`.
- Дано повторяющееся занятие чётной недели, Когда рассчитываются даты семестра, Тогда parity учитывает пользовательскую первую неделю.
- Дано пересекающиеся активные интервалы, Тогда оба сохраняются и получают conflict indication.
- Дано запрос study-plan на диапазон, Тогда возвращаются занятые слоты без API для изменения расписания.

## Трассировка

- `CRITERIA.md`: MVP-06, MVP-11.
- `QUALITY-RUBRIC.md`: QR-05, QR-T03, QR-T04, QR-T10.
