# Страница curriculum-import — проверка найденных предметов и тем

## Маршрут

`/curriculum/import`.

## Доступ

`auth`. Только пользователь может подтвердить собственный импорт.

## Компоненты

- `CurriculumSourcePicker` — выбрать файл из study-base или загрузить новый.
- `ImportTypeSelector` — `plan`, `rpd`, `textbook`, `other`.
- `ImportProgress` — scanning/parsing.
- `SubjectProposalList` — дисциплина, часы, контроль, семестр, источник.
- `TopicTreeEditor` — редактируемое дерево тем с родительскими отношениями.
- `ReviewActions` — принять, исправить, исключить отдельные строки.
- `ConfirmImportButton` — явная запись результата.
- `ManualSubjectTopicForm`.

## Поля и валидация

Название предмета/темы ограничено `CURRICULUM_*` конфигом; часы неотрицательные; приоритет из параметров; источники — fragment IDs текущего import. Пользовательские строки идут через i18n `curriculum.*`, `common.*`.

## Состояния

- `loading`, `empty`, `parsing`, `review`, `confirmed`, `rejected`, `error`.
- `parser_failed`: ручное создание остаётся доступным.
- `llm_unavailable`: показать детерминированные предложения или пустую форму, не блокировать ручной ввод.
- `confirmation_required`, `subject_limit`, `quarantined`, `rate_limited`.

## Вызываемые эндпоинты

1. `POST /api/v1/curriculum/imports`
2. `POST /api/v1/storage/documents` (если выбран локальный файл)
3. `GET /api/v1/curriculum/imports/{importId}`
4. `PATCH /api/v1/curriculum/imports/{importId}/proposal`
5. `POST /api/v1/curriculum/imports/{importId}/confirm`
6. `DELETE /api/v1/curriculum/imports/{importId}`
7. `GET /api/v1/curriculum/subjects`
8. `POST /api/v1/curriculum/subjects`
9. `POST /api/v1/curriculum/subjects/{subjectId}/topics`
10. `GET /api/v1/curriculum/subjects/{subjectId}/topics`
11. `PATCH /api/v1/curriculum/topics/{topicId}`
12. `DELETE /api/v1/curriculum/topics/{topicId}`

Для `schedule_image` без утверждённого OCR backend отвечает `422 SCHEDULE_IMAGE_PARSER_UNAVAILABLE`; страница обязана показать ручную форму ввода предметов и тем вместо ожидания результата распознавания.

## Адаптивность

Mobile-first; review rows становятся редактируемыми карточками, topic tree имеет вертикальную прокрутку; ничего не подтверждается жестом свайпа.

## Доступность

Предложения иерархии доступны клавиатуре; ошибки связаны с полями; изменение источника и подтверждение объявляются aria-live.

## Визуал

Строго из `specs/DESIGN.md`; локальные значения не вводятся.
