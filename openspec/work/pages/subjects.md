# Страница subjects — предметы и мотивация

## Маршрут

`/subjects`; карточка предмета — `/subjects/{subjectId}`.

## Доступ

`auth`; данные только текущего пользователя. Тип студента из onboarding не показывается и не принимается от клиента.

## Компоненты

- `SubjectList` — subject, user priority, status, mastery coverage, ближайший дедлайн.
- `SubjectMotivationCard` — verified facts, связь с goal, `minimal_level`, `target_level`, `micro_win`.
- `SubjectPriorityControl` — редактирует вес через curriculum API.
- `MotivationRefreshAction` — явный запрос пересоздания; шаблон остаётся доступен при ошибке LLM.
- `SubjectEmptyState` — переход к импорту curriculum/manual creation.

## Поля и валидация

- `priority_weight`: число в `CURRICULUM_PRIORITY_MIN..MAX`; ошибки и метки только i18n.
- `language`, `tone` берутся из settings/onboarding, не из недоверенных route params.
- Отсутствующие assessment/deadline/mastery отображаются как `unknown`, не подставляются моделью.
- Отдельный тип студента, внутренний rationale и полный goal text не выводятся в карточку.

## Состояния

- Page: `loading`, `empty`, `success`, `error`, `limit`.
- Card: `facts_loading`, `template`, `cached`, `generated`, `template_fallback`, `unknown_facts`, `overloaded`.
- Priority update: `saving`, `saved`, `version_conflict`.
- `rate_limited`, `goal_undefined`, `subject_not_found`.

## Вызываемые эндпоинты

1. `GET /api/v1/curriculum/subjects`
2. `PATCH /api/v1/curriculum/subjects/{subject_id}` — `priority_weight`, `If-Match`
3. `GET /api/v1/motivation/subjects/{subject_id}`
4. `POST /api/v1/motivation/subjects/{subject_id}/refresh`
5. `GET /api/v1/knowledge-check/mastery?subject_id={id}` — summary/coverage

## Адаптивность

Mobile-first, PWA; карточки на узком экране идут списком, факты сворачиваются без потери значений. Приватные API ответы не кэшируются Service Worker.

## Доступность

Семантические article/headings, кнопки с i18n labels, текстовое представление фактов, клавиатурное управление refresh/priority, `aria-live` для статуса обновления. Не полагаться только на цвет мастерства.

## Визуал

Использовать токены `specs/DESIGN.md`; документ пуст, новые цвета/spacing не задавать.
