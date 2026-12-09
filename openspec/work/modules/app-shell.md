# Модуль app-shell — навигация, вкладки и PWA-оболочка

## Назначение

Определяет authenticated application shell, вкладки, боковую навигацию, маршрутизацию, мобильное поведение, горячие клавиши и безопасную PWA-оболочку.

## Границы

Не входит: содержимое страниц и продуктовые API; визуальные токены (пустой `DESIGN.md`); offline CRUD или синхронизация пользовательских данных; лендинг и платежи.

## Роли и доступ

- Публичные маршруты: `/login`, `/register`, `/password-recovery`, `/privacy`, `/terms`, `/p/:shareToken`.
- Аутентифицированные маршруты требуют серверную сессию; все данные пользовательских API принадлежат `user_id` из этой сессии.
- `/admin/*` допускает только `admin`, с проверкой роли на сервере для каждого маршрута.
- `onboarding_completed=false` перенаправляет защищённые app маршруты на `/onboarding`, кроме settings privacy/export/delete и выхода; доступ к публичным маршрутам сохраняется.

## Сценарии

1. Неаутентифицированный `/` ведёт на `/login`; authenticated пользователь с незавершённой анкетой ведёт на `/onboarding`.
2. После onboarding `/` открывает последнее доступное представление из клиентского состояния, при отсутствии — `/chat`.
3. Основные разделы боковой навигации: Главная, Чаты, Хранилище с деревом, Заметки, План и расписание, Предметы, Прогресс, Профиль, Настройки, Тарифы; admin navigation отдельно. Лендинга нет.
4. Верхняя панель содержит максимум 12 открытых вкладок; открытие уже открытого resource route активирует существующую вкладку.
5. Состояние вкладок восстанавливается после перезагрузки через `sessionStorage` (только route IDs/labels keys, без тел/ответов/файлов). При logout, account switch или deletion-pending оно очищается.
6. Мобильная ширина использует выдвижную боковую панель с фокус-ловушкой; выбор маршрута закрывает её и возвращает фокус к содержимому.
7. PWA предоставляет статическую offline page; Service Worker не кэширует API, авторизованные HTML/JSON, документы или chat/notes content.
8. На 360 px виджеты главной стоят в один столбец, вкладки прокручиваются горизонтально, быстрые действия расположены внизу выдвижной панели. Оболочка, панель и формы входа учитывают системные безопасные отступы. С 768 px показывается компактная панель с иконками и две колонки виджетов. С 1024 px показываются три колонки и панель с подписями, которую можно свернуть.
9. Цвет интерфейса браузера берётся из текущей темы. Установка доступна через меню поддерживающего браузера. После активации Service Worker недоступный по сети маршрут открывает локализованную офлайн-страницу с кнопкой повтора по исходному адресу. Кэш версии содержит только статические файлы сборки, манифест, установочные иконки и офлайн-страницу. Выход очищает прочие кэши, сохраняя статические файлы PWA.

## Правила и валидация

- App routes включают `/chat`, `/storage`, `/notes`, `/schedule`, `/curriculum/import`, `/subjects`, `/plan`, `/knowledge-check`, `/progress`, `/achievements`, `/shop`, `/profile`, `/settings`, `/plans`.
- Quick actions создают новую заметку и новый чат через соответствующие API, с проверкой прав/лимитов на сервере.
- Клавиатурные shortcut-ы настраиваются в `APP_SHORTCUTS` для command palette, новой заметки и нового чата; пользователь может отключить их. Не срабатывают внутри текстового ввода и не перекрывают browser/OS обязательные действия. Command palette доступна мышью и клавиатурой.
- Максимум 12 вкладок; превышение блокируется с локализованным состоянием, не удаляет silently текущую вкладку.
- `/p/:shareToken`, `/privacy`, `/terms` доступны без сессии; share route отображает только явный allowlist `profile`.
- Admin is separate shell and never embeds document, note, chat, or RAG content.
- Все labels, aria labels, empty/error states и shortcut descriptions используют i18n keys.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `client_tab_state` | `route_key`, `resource_id?`, `label_key`, `last_active_at` | sessionStorage only; максимум 12; без содержимого |
| `route_policy` | `route_pattern`, `access`, `onboarding_required`, `role_required` | статическая allowlist; default deny |
| `service_worker_cache` | static asset revision | никакого пользовательского или auth-response cache |

## Состояния и переходы

- `anonymous` → `authenticated` → `onboarding_required|app_ready`; серверная сессия является источником перехода.
- `app_ready` → `offline_static_only` при потере сети; формы/API-переходы не показываются как успешно сохранённые.
- `tabs_count<12` → `tab_open`; при 12 `tab_limit_reached`.
- `user` → `/admin` запрещён без admin role независимо от скрытия ссылки в UI.

## Безопасность и доказательства безопасности

| Угроза | Мера | Автотест | Команда проверки |
|---|---|---|---|
| Route guard обходится прямым URL | backend RBAC и auth middleware | direct request к приватному/admin маршруту без роли | `route-security` |
| Утечка данных через PWA offline | static-only SW allowlist | после загрузки private response offline cache пуст | `pwa-security` |
| Сессионные идентификаторы переживают logout | очистка storage/tab state/cache | logout затем проверка indexedDB/cache/sessionStorage | `auth-ui-tests` |
| Навигационный XSS через названия узлов | безопасный render и ID-backed routes | malicious node/tab label fixture | `frontend-security` |
| Keyboard trap на mobile drawer | focus management и Escape close | keyboard-only navigation scenario | `accessibility-tests` |

## Ошибки

| Код | Условие | Ключ текста |
|---|---|---|
| `UNAUTHENTICATED` | защищённый маршрут без session | `common.error.unauthenticated` |
| `FORBIDDEN` | неподходящая роль/onboarding state | `common.error.forbidden` |
| `TAB_LIMIT_REACHED` | уже открыто 12 tabs | `app.tabs.limit_reached` |
| `OFFLINE_UNAVAILABLE` | операция требует сети | `app.offline.unavailable` |
| `NOT_FOUND` | приватный или неизвестный resource | `common.error.not_found` |

## Нефункциональные требования

- Shell не добавляет отдельное хранилище пользовательских данных и не кэширует ответы API.
- Все размеры/цвета/отступы берутся только из `specs/DESIGN.md`; если токен не описан, он остаётся решением команды, а не локальным значением.
- Service Worker сужает cache allowlist до versioned static assets и offline shell.
- LLM-вызовов нет.

## Зависимости

- `auth`: сессия, роль, logout.
- `goals-onboarding`: onboarding completion.
- `i18n`: маршруты, labels, errors и aria labels.
- `study-base`, `notes`, `chats`, `schedule`, `study-plan`, `progress-stats`, `profile`, `settings`, `billing`, `admin`: UI routes.
- `security-baseline`: CSRF, headers, route/API error policy.

## Критерии приёмки

- Дано анонимный пользователь открывает `/`, Когда route guard срабатывает, Тогда он перенаправляется на login без приватного ответа.
- Дано user напрямую открывает `/admin`, Когда сервер проверяет request, Тогда без `admin` роли возвращается отказ.
- Дано в tabs уже 12 маршрутов, Когда запрашивается новая вкладка, Тогда UI показывает `TAB_LIMIT_REACHED` и сохраняет существующие вкладки.
- Дано Service Worker работал во время авторизованной сессии, Когда пользователь offline, Тогда в Cache Storage нет приватных API-ответов или пользовательского контента.

## Трассировка

- `CRITERIA.md`: MVP-01—MVP-11, особенно MVP-10.
- `LEGAL.md`: контроль доступа, отсутствие offline копий персональных данных и публичный профиль по явному согласию.
- Связанные документы: `auth`, `settings`, `privacy-consent`, `i18n`, `admin`, все app pages.
