# Страница chat — ИИ-чат и список чатов

## Маршрут

`/chat`, активный чат выбирается query-параметром `/chat?chat=<id>`.

## Доступ

`auth`. Mentor-chat доступен всегда. Дополнительные архивные чаты доступны read-only.

## Компоненты

- `ChatsPanel` — единственный список чатов в `Sidebar`: mentor-chat, активные и архивные чаты, create/rename/archive.
- `ChatsProvider` — общее состояние списка для `Sidebar` и `ChatPage`, ленивая загрузка.
- `NewChatDialog` — выбор имени, базовой темы или предмета пользователя.
- `RenameChatDialog` — переименование чата из `Sidebar`.
- `ChatPage` — история и потоковые ответы активного чата.
- `AgentConfirmationCard` — accept/reject/rollback записи агента.
- `LLMBudgetIndicator` — остаток токенов и время сброса.
- `LimitStateBanner` — лимит, penalty или cooldown.

## Поля и валидация

| Поле | Ограничение |
|---|---|
| имя чата | 1–80, NFKC |
| тема | 7 базовых L2-тем или `subject_id` предмета пользователя |
| сообщение | лимит из конфигурации |

Markdown рендерится безопасно без raw HTML. Ссылки проходят allowlist и открываются только безопасным способом.

## Состояния

- `loading`, `empty`, `success`, `error`, `limit`, `penalty`, `cooldown`, `provider_error`.
- При исчерпании лимита: сообщение с сбросом, deterministic-функции остаются доступны.
- Потоковая ошибка показывает i18n-код, а не тело провайдера.
- `tainted_confirmation` блокирует запись до явного подтверждения.

## Вызываемые эндпоинты

1. `GET /api/v1/chats`
2. `POST /api/v1/chats`
3. `PATCH /api/v1/chats/{chatId}`
4. `POST /api/v1/chats/{chatId}/archive`
5. `GET /api/v1/chats/{chatId}/messages`
6. `POST /api/v1/chats/{chatId}/messages`
7. `POST /api/v1/chats/{chatId}/agent-actions/{actionId}/confirm`
8. `POST /api/v1/chats/{chatId}/agent-actions/{actionId}/rollback`
9. `POST /api/v1/chats/{chatId}/messages/{messageId}/save-note`
10. `GET /api/v1/llm/usage`
11. `GET /api/v1/storage/search?kind=folder` (выбор папки для save-note)
12. `GET /api/v1/curriculum/subjects` (предметы для нового чата)

## Адаптивность

Mobile-first. Список чатов живёт только в `Sidebar`/мобильной навигации приложения;
в `ChatPage` дублирующего списка нет. Поток не кэшируется Service Worker.

## Доступность

Клавиатурная навигация вкладок, aria-live для потока, фокус при opening dialog, видимый фокус, карточки подтверждения имеют подписи accept/reject/rollback.

## Визуал

Строго из `specs/DESIGN.md`; произвольные цвета и отступы не задаются.

## Реализация

- Страница `/chat` подключена в `RouteView` для авторизованных пользователей.
- Реализованы mentor-chat и дополнительные чаты, история сообщений, пузыри
  пользователя и ассистента, оптимистичное сообщение и индикатор набора.
- Единственный список чатов и действия create/rename/archive находятся в
  `ChatsPanel` внутри `Sidebar`; `ChatPage` показывает только активный чат.
- `ChatsProvider` загружает `GET /api/v1/chats` лениво и синхронизирует изменения
  между `Sidebar` и страницей.
- Markdown рендерится через `react-markdown` без raw HTML. Разрешены только
  `http:`, `https:` и `mailto:`; внешние ссылки открываются с
  `noopener noreferrer nofollow`, изображения заменяются alt-текстом.
- Поддерживается потоковый ответ (`text/event-stream`) и JSON-fallback, если
  backend отвечает обычным JSON. Потоковые дельты собираются в одном пузыре.
- Состояния: загрузка, ошибка с повтором, пустой чат, лимит с временем сброса,
  read-only для архивных чатов.
- Индикатор бюджета использует `GET /api/v1/llm/usage`; при недоступности
  эндпоинта скрывается, не блокируя страницу.
- Создание поддерживает 7 базовых тем (`general`, `time_management`,
  `psychology`, `motivation`, `communication`, `career`, `critical_thinking`) и
  предметы пользователя через `subject_id`; архивные чаты доступны read-only.
- Переименование доступно только для пользовательских чатов; mentor-chat
  защищён на backend.
- Agent-actions отображаются карточкой подтверждения с accept/reject/rollback,
  before/after и пометкой tainted для текущего обмена.
- Save-note поддерживает выбор папки через `GET /api/v1/storage/search` с
  постраничной загрузкой по `next_cursor`; `parent_id` передаётся в backend.
- Строки вынесены в namespace `chat` для `ru`, `en`, `zh`.
