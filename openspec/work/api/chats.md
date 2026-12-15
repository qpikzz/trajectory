# API chats — чаты, сообщения и действия агента

## Общие конвенции

- Префикс `/api/v1`; JSON или SSE поток с `text/event-stream`.
- Изменяющие методы требуют CSRF и Origin/Referer.
- `user_id` только из сессии.
- Чужой chat отвечает `404 NOT_FOUND`.

## GET /api/v1/chats

- Доступ: auth.
- В BE-07-09-001 первый GET создаёт единственный mentor-chat пользователя. Повторный GET возвращает тот же ID.
- Ответ `200` содержит `mentor_chat` и все дополнительные чаты пользователя.

```json
{"mentor_chat":{"id":"uuid","name_key":"chat.mentor.name"},"chats":[{"id":"uuid","name":"Название","template_id":"general","subject_id":"uuid","status":"active","message_count":12}]}
```

- Поддерживается параметр `status=active|archived|all`; по умолчанию `all`.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## POST /api/v1/chats

Реализован в BE-11-08-004.

- Доступ: auth.
- CSRF обязателен.
- Запрос: `name` 1–80; `template_id` optional enum L2; `subject_id` optional UUID owned subject.
- Если передан `subject_id`, backend проверяет владельца предмета; `template_id` по умолчанию `general`.
- Создание учитывает лимит active-chat плана.
- Ответ `201`: `{ "id", "name", "template_id", "subject_id", "status" }`.
- Ошибки: `422 VALIDATION_ERROR`, `409 CHAT_LIMIT_EXCEEDED`, `429 RATE_LIMITED`.

## PATCH /api/v1/chats/{chat_id}

- Доступ: auth.
- CSRF обязателен.
- Запрос: `name` 1–80.
- Ответ `200`: обновлённый `chat_view` с `subject_id`.
- Mentor-chat: `409 MENTOR_RENAME_FORBIDDEN`.
- Ошибки: `404 NOT_FOUND`, `409 MENTOR_RENAME_FORBIDDEN`, `422 VALIDATION_ERROR`.

## POST /api/v1/chats/{chat_id}/archive

Реализован в BE-11-08-004.

- Доступ: auth.
- CSRF обязателен.
- Ответ `200`: `{ "id", "status":"archived" }`.
- Mentor-chat: `409 MENTOR_ARCHIVE_FORBIDDEN`.

## DELETE /api/v1/chats/{chat_id}

- Доступ: auth.
- CSRF обязателен.
- Сейчас основной чат нельзя удалить (`409 MENTOR_DELETE_FORBIDDEN`). Чужой или отсутствующий чат возвращает `404 NOT_FOUND`.
- Целевой контракт для дополнительных чатов: удаление чата со всеми сообщениями, ответ `204`.

## POST /api/v1/chats/{chat_id}/messages

- Доступ: auth.
- CSRF обязателен.
- В BE-07-09-001 ответ `200` содержит JSON `{user_message, assistant_message}`. У каждого сообщения есть `id`, `role`, `content`, `created_at`. Этап сохраняет пару только после успешного ответа провайдера.
- С BE-11-08-004 при `Accept: text/event-stream` маршрут отвечает SSE (`delta`/`done`);
  без этого заголовка возвращается прежний JSON. Стриминг сейчас отдаёт готовый ответ
  одним `delta`, а не токены провайдера.
- С BE-11-08-003 при вызове инструмента добавляется необязательное поле `agent_action`
  (`id`, `tool`, `status`, `tainted`, `before`, `after`, `confirmation_required`,
  `rollback_available`). При отсутствии действия поле не сериализуется.
- Целевой контракт после подключения потокового вывода: SSE поток по `text/event-stream`; поддерживает chunks и terminal event.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `content` | string | лимит из конфигурации |
| `save_to_note` | boolean | целевой параметр для подтверждённого ответа, текущий JSON-маршрут принимает только `content` |

- Поток содержит `{"type":"delta","text":"..."}` и terminal `{ "type":"done","message_id":"uuid","remaining_tokens":123,"reset_at":"..." }`.
- Лимиты: gateway RPM, суточные токены, safety cooldown, длина сообщения.
- Ошибки до потока: `404 NOT_FOUND`, `422 CHAT_MESSAGE_TOO_LONG`, `429 LLM_LIMIT_EXCEEDED|SAFETY_COOLDOWN|RATE_LIMITED`, `502 LLM_PROVIDER_UNAVAILABLE`.
- Ошибка потока: terminal type `error` с безопасным i18n-кодом.

## GET /api/v1/chats/{chat_id}/messages

- Доступ: auth.
- Параметры `limit`, `before`, `after`.
- В BE-07-09-001 ответ содержит `messages` в хронологическом порядке и `has_more`. По умолчанию возвращается последнее окно. Курсоры `before` и `after` — ID сообщения из этого чата, одновременно задавать оба нельзя. Чужой чат или курсор отвечает `404`. Сводка истории относится к следующему этапу.

## POST /api/v1/chats/{chat_id}/agent-actions/{action_id}/confirm

Реализован в BE-11-08-003.

- Доступ: auth.
- CSRF обязателен.
- Запрос: `decision` enum `confirm|reject`.
- Для tainted-контента только явное подтверждение выполняет proposed-действие.
- Ответ `200`: `{ "action_id", "status":"applied|rejected", "rollback_id": "uuid|null" }`.
- Ошибки: `404 NOT_FOUND`, `409 TOOL_CONFIRMATION_EXPIRED`, `422 VALIDATION_ERROR`.

## POST /api/v1/chats/{chat_id}/agent-actions/{action_id}/rollback

Реализован в BE-11-08-003.

- Доступ: auth.
- CSRF обязателен.
- Ответ `200`: `{ "action_id", "status":"rolled_back" }`.
- Ошибки: `404 NOT_FOUND`, `409 TOOL_ROLLBACK_UNAVAILABLE`.

## POST /api/v1/chats/{chat_id}/messages/{message_id}/save-note

Реализован в BE-11-08-004.

- Доступ: auth.
- CSRF обязателен.
- Запрос: `title` optional 1–80, `parent_id` optional 1–64.
- Создаёт заметку через agent-tools или детерминированный сервис. Если передан
  `parent_id`, заметка сохраняется в указанную папку после проверки владельца и
  типа узла.
- Ответ `201`: `{ "note_id" }`.
- Ошибки: `404 NOT_FOUND`, `422 CHAT_MESSAGE_TOO_LONG`, `422 VALIDATION_ERROR`, `429 TOOL_LIMIT_EXCEEDED`.

## Сводная таблица ошибок

| Код | HTTP |
|---|---:|
| `CHAT_LIMIT_EXCEEDED` | 409 |
| `CHAT_NOT_FOUND` | 404 |
| `CHAT_MESSAGE_TOO_LONG` | 422 |
| `CHAT_ARCHIVED_READONLY` | 409 |
| `MENTOR_DELETE_FORBIDDEN` | 409 |
| `MENTOR_ARCHIVE_FORBIDDEN` | 409 |
| `MENTOR_RENAME_FORBIDDEN` | 409 |
| `LLM_LIMIT_EXCEEDED` | 429 |
| `SAFETY_COOLDOWN` | 429 |
| `TOOL_CONFIRMATION_REQUIRED` | 409 |
| `TOOL_CONFIRMATION_EXPIRED` | 409 |
| `TOOL_ROLLBACK_UNAVAILABLE` | 409 |
| `TOOL_LIMIT_EXCEEDED` | 429 |

## Трассировка

- `work/modules/mentor-chat.md`
- `work/modules/ai-chat.md`
- `work/modules/agent-tools.md`

### Локальные ответы BE-08-09-002

`GET /api/v1/chats` сохраняет одно шаблонное приветствие для пустого
чата с тоном из анкеты и языком из `Accept-Language` (по умолчанию `ru`).
Клиент передаёт язык интерфейса при создании чата и отправке сообщения.
Локальный ответ на маркеры инъекции, обсценную лексику или кризис
также сохраняется как обычная JSON-пара сообщений. Эти ответы не требуют
провайдера. Позднейшее обращение к модели исключает отфильтрованные сообщения
из контекста.
