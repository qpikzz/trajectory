# Страница chat — вкладки ИИ-чатов

## Маршрут

`/chat`, опционально `/chat/:chatId`.

## Доступ

`auth`. Mentor-chat доступен всегда. Дополнительные архивные чаты доступны read-only.

## Компоненты

- `ChatTabs` — вкладки mentor-chat и дополнительных чатов.
- `ChatList` — активные и архивные чаты.
- `NewChatDialog` — выбор имени и темы L2.
- `ChatStream` — потоковые ответы и история.
- `AgentConfirmationCard` — accept/reject/rollback записи агента.
- `LLMBudgetIndicator` — остаток токенов и время сброса.
- `LimitStateBanner` — лимит, penalty или cooldown.

## Поля и валидация

| Поле | Ограничение |
|---|---|
| имя чата | 1–80, NFKC |
| тема | enum шаблонов L2 |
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
3. `POST /api/v1/chats/{chatId}/archive`
4. `DELETE /api/v1/chats/{chatId}`
5. `GET /api/v1/chats/{chatId}/messages`
6. `POST /api/v1/chats/{chatId}/messages`
7. `POST /api/v1/chats/{chatId}/agent-actions/{actionId}/confirm`
8. `POST /api/v1/chats/{chatId}/agent-actions/{actionId}/rollback`
9. `POST /api/v1/chats/{chatId}/messages/{messageId}/save-note`
10. `GET /api/v1/llm/usage`

## Адаптивность

Mobile-first. Список чатов превращается во вкладки или drawer. Поток не кэшируется Service Worker.

## Доступность

Клавиатурная навигация вкладок, aria-live для потока, фокус при opening dialog, видимый фокус, карточки подтверждения имеют подписи accept/reject/rollback.

## Визуал

Строго из `specs/DESIGN.md`; произвольные цвета и отступы не задаются.

## Реализация

- Страница `/chat` подключена в `RouteView` для авторизованных пользователей.
- Реализованы вкладки mentor-chat и доступных дополнительных чатов, история
  сообщений, пузыри пользователя и ассистента, оптимистичное сообщение и
  индикатор набора.
- Markdown рендерится через `react-markdown` без raw HTML. Разрешены только
  `http:`, `https:` и `mailto:`; внешние ссылки открываются с
  `noopener noreferrer nofollow`, изображения заменяются alt-текстом.
- Поддерживается потоковый ответ (`text/event-stream`) и JSON-fallback, если
  backend отвечает обычным JSON. Потоковые дельты собираются в одном пузыре.
- Состояния: загрузка, ошибка с повтором, пустой чат, лимит с временем сброса,
  read-only для архивных чатов.
- Индикатор бюджета использует `GET /api/v1/llm/usage`; при недоступности
  эндпоинта скрывается, не блокируя страницу.
- Создание дополнительных чатов, архивирование, agent-actions и save-note
  не реализованы: соответствующие backend-контракты пока отсутствуют.
- Строки вынесены в namespace `chat` для `ru`, `en`, `zh`.
