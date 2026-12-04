# Модуль profile — визуальный профиль пользователя

## Назначение

Показывает визуальный профиль пользователя: имя, username, аватар, теги интересов, тему оформления, витрину достижений и признаки подписки. Управляет приватностью профиля и публичной страницей по ссылке. Не является источником истины для интересов, типа студента, достижений и плана — только читает их через объявленные зависимости.

## Границы

Не входит: регистрация, вход и сессии (`auth`); сбор интересов и анкета (`goals-onboarding`); выдача и правила достижений (`achievements`); смена email и настройки аккаунта (будущий `settings`); админское управление планами (`admin`); платежи и тарифы; загрузка собственных изображений (сознательно исключена); тепловая карта активности (раздел «Будущее», без реализации).

## Роли и доступ

- `anonymous`: `GET /api/v1/profile/themes`, `GET /api/v1/profile/avatars`, `GET /api/v1/public/profiles/{share_token}`.
- `user`: `GET /api/v1/profile/me`, `PATCH /api/v1/profile/me`, `POST /api/v1/profile/me/username`, `POST /api/v1/profile/me/share-link`, `DELETE /api/v1/profile/me/share-link`, `GET /api/v1/profile/me/achievements`.
- `admin`: те же пользовательские эндпоинты для собственного профиля; доступ к чужому профилю через пользовательские эндпоинты запрещён (`404 NOT_FOUND`).
- Владелец определяется только по `user_id` из серверной сессии. Путь не содержит `user_id`.

## Сценарии

### Просмотр собственного профиля

1. Пользователь открывает `/profile`. Сервер отдаёт: `username`, `display_name`, `avatar_id`, `theme_id`, `privacy_mode`, `share_url` (если режим `link`), `interests` (из `goals-onboarding`), `primary_interest_area_id`, `plan`, `is_subscriber`, `showcase` (витрина), `achievements_available_count`.
2. Профиль по умолчанию приватный: виден только владельцу.
3. Ачивки отдаются отдельным read-only списком; пустой список сопровождается пустым состоянием на клиенте.

### Редактирование

1. Пользователь меняет `display_name`, `avatar_id`, `theme_id`, витрину через `PATCH /profile/me`; приватность — через `POST`/`DELETE /profile/me/share-link`.
2. Сервер проверяет право на премиальную тему, допустимость аватара и лимит витрины.
3. `username` меняется отдельным эндпоинтом не чаще одного раза в 30 дней; старый username резервируется на 90 дней.
4. Интересы вручную не редактируются: они приходят из анкеты; попытка передать интересы в `PATCH` отклоняется `422 INTERESTS_READONLY`.

### Переключение приватности и ссылка

1. Включение режима `link` требует явного подтверждения: клиент передаёт `privacy_mode="link"` и `confirm_visible_fields=true`.
2. При включении сервер генерирует `share_token` (128-битный случайный), возвращает `share_url` вида `/p/{share_token}` и перечень полей, которые станут видны. Токен не связан с `username`.
3. Владелец может перевыпустить ссылку (`POST /share-link` — новый токен, старый отзывается) и отозвать её (`DELETE /share-link` — токен становится недействительным, профиль снова приватный).
4. При отзыве и перевыпуске публичная страница по старому токену отвечает `404 PUBLIC_PROFILE_NOT_FOUND`.

### Публичный просмотр по ссылке

1. `GET /api/v1/public/profiles/{share_token}` доступен без сессии, с лимитом запросов.
2. Показываются только: `avatar_id`, `display_name`, `username`, `interests` (теги справочника), `theme_id`, `showcase` (до N), `is_subscriber`.
3. Никогда не показываются: email, возраст и дата рождения, тип студента, цели, ответы анкеты, планы, файлы, статистика, сессии, настройки приватности, идентификаторы пользователя.
4. Ответ для несуществующего и отозванного токена одинаков: `404 PUBLIC_PROFILE_NOT_FOUND`.
5. Страница `noindex`: HTML-мета `robots=noindex,nofollow` и заголовок `X-Robots-Tag: noindex, nofollow`; не включается в sitemap.

### Подписка (заглушка)

1. Флаг плана хранится в БД (`users.plan`: `free` | `subs`) и меняется только админом (механика — модуль `admin`).
2. План влияет на отображение значка подписчика и на доступ к премиальным темам.
3. План задаёт только лимиты токенов нейронки. Значения — параметры конфигурации; конкретные числа задаёт команда.

| План | Дневной лимит | Месячный лимит |
|---|---|---|
| `free` | `PLAN_FREE_DAILY_TOKENS` | `PLAN_FREE_MONTHLY_TOKENS` |
| `subs` | `PLAN_SUBS_DAILY_TOKENS` | `PLAN_SUBS_MONTHLY_TOKENS` |

   При исчерпании лимита LLM-функции возвращают `429 PLAN_LIMIT_EXCEEDED` с временем сброса; профиль это ограничение только отображает.
4. Платёжная логика не входит.

## Правила и валидация

### display_name

- 1–40 символов после NFKC; разрешены буквы любых алфавитов, пробел, дефис, апостроф, точка; требуется хотя бы одна буква.
- Запрещены управляющие, zero-width, bidi, URL, email-подобные строки, имитация staff-ролей, нецензурная лексика.
- Ошибки: «Укажите имя от 1 до 40 символов», «Это имя недоступно».

### avatar_id

- Ровно 4 предустановленных значения: `avatar_1`, `avatar_2`, `avatar_3`, `avatar_4`. Значение по умолчанию — `avatar_1`.
- Загрузка своих изображений не поддерживается: multipart-поля с файлами отклоняются `422 VALIDATION_ERROR`, поля `avatar_url`, `avatar_file` запрещены схемой.
- Ошибка: «Выберите один из доступных аватаров».

### theme_id

- Принимается только `id` из каталога `profile_themes` с `is_active=true`. Свободные цвета, CSS и URL отклоняются.
- Бесплатные темы доступны всем; премиальные (`is_premium=true`) — только при `plan=subs`.
- Ошибки: `422 THEME_INVALID` («Выберите тему из каталога»), `403 THEME_PREMIUM_REQUIRED` («Эта тема доступна по подписке»).
- При понижении плана до `free` сервер сбрасывает премиальную тему на `theme_default`.

### Каталог тем

| id | Название | Фон (токен) | Акцент (токен) | Рамка (токен) | is_premium |
|---|---|---|---|---|---|
| `theme_default` | Классическая | `profile.bg.default` | `profile.accent.default` | `profile.frame.default` | false |
| `theme_mint` | Мята | `profile.bg.mint` | `profile.accent.mint` | `profile.frame.default` | false |
| `theme_ocean` | Океан | `profile.bg.ocean` | `profile.accent.ocean` | `profile.frame.default` | false |
| `theme_forest` | Лес | `profile.bg.forest` | `profile.accent.forest` | `profile.frame.default` | false |
| `theme_sunset` | Закат | `profile.bg.sunset` | `profile.accent.sunset` | `profile.frame.default` | false |
| `theme_aurora` | Аврора | `profile.bg.aurora` | `profile.accent.aurora` | `profile.frame.premium` | true |
| `theme_galaxy` | Галактика | `profile.bg.galaxy` | `profile.accent.galaxy` | `profile.frame.premium` | true |

- Литеральные цвета владеет `DESIGN.md`; каталог ссылается на токены. Если токен не определён в `DESIGN.md`, тема не публикуется в каталоге.
- Премиальные темы используют премиальный фон и рамку; значок подписчика показывается при `plan=subs`.

### Приватность

- `privacy_mode`: `private` (по умолчанию) | `link`.
- Переход в `link` требует `confirm_visible_fields=true`; иначе `422 CONFIRMATION_REQUIRED` («Подтвердите, какие данные станут видны»).
- При включении сервер возвращает `visible_fields`: фиксированный список `["avatar_id","display_name","username","interests","theme_id","showcase","is_subscriber"]`.
- `share_token`: 128 бит энтропии, URL-safe, в БД только SHA-256; не связан с `username` и `user_id`.
- `private` отзывает текущий токен; публичный эндпоинт для него отвечает `404`. Повторное включение выпускает новый токен.

### Витрина достижений

- `showcase_achievement_ids`: до `PROFILE_SHOWCASE_MAX` (значение по умолчанию 6) уникальных id полученных пользователем ачивок; порядок сохраняется.
- Нельзя добавить не полученную ачивку: `422 ACHIEVEMENT_NOT_EARNED`.
- Превышение лимита: `422 SHOWCASE_LIMIT_EXCEEDED`.
- Пустая витрина допустима; публичная страница показывает пустое состояние.

### Username

- Тот же формат и список резервирования, что в `auth`: `^[a-z][a-z0-9_]{2,19}$`, нижний регистр, уникальность, анти-лексика, reserved-список.
- Смена не чаще одного раза в 30 дней (`PROFILE_USERNAME_CHANGE_DAYS=30`); старый username резервируется на 90 дней (`PROFILE_USERNAME_RESERVE_DAYS=90`) и не может быть занят другим пользователем.
- Ошибки: `429 USERNAME_CHANGE_TOO_SOON` («Имя пользователя можно менять раз в 30 дней»), `409 USERNAME_UNAVAILABLE`, `409 USERNAME_RESERVED`, `422 USERNAME_INVALID`.

### Интересы

- Источник — ответы `goals-onboarding`; хранятся как ссылки на `interest_areas` в `user_interests`, не как свободный текст.
- Главная область одна (`is_primary=true`), выделяется в UI.
- Ручное редактирование в MVP отсутствует; любые поля интересов в `PATCH /profile/me` отклоняются `422 INTERESTS_READONLY` («Интересы задаются в анкете»).
- Свободный тег «прочее» из анкеты хранится как запись `interest_areas` с `group=custom`, `is_custom=true`, `is_active=false`; в публичный справочник и автодополнение не попадает, но отображается как тег пользователя.

## Данные

| Сущность | Поля | Ограничения |
|---|---|---|
| `user_profiles` | `user_id` UUID PK, `avatar_id` enum(avatar_1..avatar_4), `theme_id` FK, `privacy_mode` enum(private, link), `share_token_hash` text, `share_token_created_at` timestamptz, `username_changed_at` timestamptz, `created_at`, `updated_at` | `user_id` = `users.id`; `share_token_hash` unique nullable |
| `user_interests` | `user_id` UUID, `interest_area_id` UUID FK, `is_primary` bool, `position` int | PK (`user_id`,`interest_area_id`); ровно один `is_primary=true` при непустом списке |
| `interest_areas` | `id` UUID, `slug` text, `name` text, `group` enum(stem, humanities, creative, practical, custom), `sort_order` int, `is_active` bool, `is_custom` bool | владелец — `goals-onboarding`; `slug` unique |
| `profile_themes` | `id` text PK, `name` text, `background_token` text, `accent_token` text, `frame_token` text, `is_premium` bool, `is_active` bool, `sort_order` int | `id` из каталога |
| `profile_avatars` | `id` text PK, `asset_path` text, `alt_text` text, `is_active` bool | ровно 4 активных |
| `profile_showcase` | `user_id` UUID, `achievement_id` UUID, `position` int | PK (`user_id`,`achievement_id`); `position < PROFILE_SHOWCASE_MAX` |
| `username_history` | `username` text, `user_id` UUID, `released_at` timestamptz, `reserved_until` timestamptz | `username` unique; резерв 90 дней |
| `student_profile` | `user_id` UUID, `type_id` enum, `birth_date` date, `confidence` numeric, `source` enum(llm, fallback), `classified_at`, `model_version`, `prompt_version` | владелец — `goals-onboarding`; профиль только читает при необходимости, никогда не сериализует |
| `daily_activity` | `user_id` UUID, `date` date, `count` int | заготовка будущего; PK (`user_id`,`date`) |

Данные `achievements` не дублируются: профиль хранит только ссылки витрины и читает карточки через зависимость.

## Состояния и переходы

- `privacy_mode`: `private` → `link` (при подтверждении, с выпуском токена) → `private` (отзыв или перевыпуск). `private` → `private` перевыпуском не сопровождается.
- `share_token`: `active` → `revoked` (отзыв, перевыпуск, смена приватности на private). Отозванный токен всегда `404`.
- `theme`: при понижении плана премиальная тема принудительно заменяется на `theme_default`.
- `username`: активный → в резерве на 90 дней после смены.

## Безопасность

- `user_id` — только из сессии; публичный профиль не содержит внутренних идентификаторов.
- Публичная страница: `X-Robots-Tag: noindex, nofollow`, HTML-мета `noindex,nofollow`, отсутствие в sitemap.
- Единый `404` для несуществующего и отозванного токена; ответ не раскрывает причину.
- Ответы собственного профиля — `Cache-Control: no-store`; Service Worker не кэширует приватные профили.
- Публичный эндпоинт защищён лимитом `RATE_PUBLIC_PROFILE` и не позволяет перебирать токены (энтропия 128 бит, лимит запросов).
- Тип студента не входит ни в одну клиентскую и публичную схему; сериализаторы профиля явно перечисляют поля (allow-list), а не отдают ORM-объект целиком.
- Загрузка файлов отсутствует; поля с URL/файлами отклоняются схемами.

## Ошибки

| Код | HTTP | Условие | Текст для пользователя |
|---|---:|---|---|
| `VALIDATION_ERROR` | 422 | схема/лишние поля | Проверьте правильность заполнения полей |
| `DISPLAY_NAME_INVALID` | 422 | 1–40 или символы | Укажите имя от 1 до 40 символов |
| `AVATAR_INVALID` | 422 | не avatar_1..avatar_4 | Выберите один из доступных аватаров |
| `THEME_INVALID` | 422 | id не из каталога | Выберите тему из каталога |
| `THEME_PREMIUM_REQUIRED` | 403 | премиальная тема без subs | Эта тема доступна по подписке |
| `CONFIRMATION_REQUIRED` | 422 | включение публичности без подтверждения | Подтвердите, какие данные станут видны |
| `INTERESTS_READONLY` | 422 | попытка менять интересы | Интересы задаются в анкете |
| `SHOWCASE_LIMIT_EXCEEDED` | 422 | больше N ачивок | В витрину можно добавить не больше N достижений |
| `ACHIEVEMENT_NOT_EARNED` | 422 | чужое/неполученное достижение | Это достижение ещё не получено |
| `USERNAME_INVALID` | 422 | формат username | 3–20 символов: латинские буквы, цифры и _, первый символ — буква |
| `USERNAME_UNAVAILABLE` | 409 | username занят | Это имя пользователя уже занято |
| `USERNAME_RESERVED` | 409 | reserved-список | Это имя пользователя недоступно |
| `USERNAME_CHANGE_TOO_SOON` | 429 | <30 дней с прошлой смены | Имя пользователя можно менять раз в 30 дней |
| `PUBLIC_PROFILE_NOT_FOUND` | 404 | нет/отозван токен | Профиль не найден |
| `RATE_LIMITED` | 429 | превышен лимит | Слишком много запросов. Попробуйте позже |
| `CSRF_INVALID` | 403 | нет/неверный CSRF | Запрос отклонён. Обновите страницу и повторите |
| `UNAUTHENTICATED` | 401 | нет сессии | Требуется вход |
| `NOT_FOUND` | 404 | чужой ресурс | Не найдено |
| `INTERNAL_ERROR` | 500 | внутренняя ошибка | Что-то пошло не так. Попробуйте позже |

## Нефункциональные требования

- `PROFILE_SHOWCASE_MAX` — значение конфигурации, по умолчанию 6.
- Каталог тем и аватаров отдаётся с ETag и `Cache-Control: public, max-age=3600`; приватные данные — `no-store`.
- `GET /profile/me` не более 150 мс при штатной нагрузке (без учёта сети).
- Публичный профиль не кэшируется общим CDN; допускается `Cache-Control: private, max-age=60`.
- Публичная страница — mobile-first, PWA-оболочка без офлайн-кэша приватных данных.
- Плановые лимиты токенов — только параметры конфигурации; конкретные значения задаёт команда до релиза.

### Конфигурация profile

| Ключ | Значение по умолчанию |
|---|---|
| `PROFILE_SHOWCASE_MAX` | 6 |
| `PROFILE_USERNAME_CHANGE_DAYS` | 30 |
| `PROFILE_USERNAME_RESERVE_DAYS` | 90 |
| `PLAN_FREE_DAILY_TOKENS` / `PLAN_FREE_MONTHLY_TOKENS` | задаёт команда |
| `PLAN_SUBS_DAILY_TOKENS` / `PLAN_SUBS_MONTHLY_TOKENS` | задаёт команда |

## Зависимости

- `goals-onboarding` — `get_user_interests(user_id) -> list[InterestRef]` с `is_primary`; `get_student_type_internal(user_id) -> StudentTypeInternal` (только внутренние модули, никогда не сериализуется в профиль).
- `achievements` — `list_earned(user_id) -> list[AchievementSummary {id, title, icon, earned_at}]`, `get_earned(user_id, ids) -> list[AchievementSummary]`. Модуль `achievements` не реализуется в этом батче; профиль использует только этот контракт.
- `auth` — сессия и `user_id`; `users.plan`; CSRF.
- `admin` (будущий) — смена плана и роли; сбрасывает премиальную тему при понижении.
- `security-baseline` — валидация, лимиты, заголовки, ошибки.

## Критерии приёмки

- **Дано** новый пользователь, **Когда** он открывает профиль, **Тогда** `privacy_mode=private`, публичный эндпоинт недоступен, профиль виден только владельцу.
- **Дано** владелец включает режим `link` без `confirm_visible_fields`, **Когда** отправляет запрос, **Тогда** `422 CONFIRMATION_REQUIRED`, профиль остаётся приватным.
- **Дано** владелец подтвердил публикацию, **Когда** запрос принят, **Тогда** возвращён `share_url`, и публичный ответ содержит ровно `avatar_id`, `display_name`, `username`, `interests`, `theme_id`, `showcase`, `is_subscriber`.
- **Дано** публичный ответ профиля, **Когда** он сериализуется, **Тогда** автотест не находит полей `student_type`, `type_id`, `birth_date`, `email`, `goal`, `answers`, `plan_limits`, `stats`.
- **Дано** отозванный или несуществующий `share_token`, **Когда** выполняется запрос, **Тогда** одинаковый `404 PUBLIC_PROFILE_NOT_FOUND`.
- **Дано** пользователь `plan=free`, **Когда** выбирает премиальную тему, **Тогда** `403 THEME_PREMIUM_REQUIRED`, тема не сохраняется.
- **Дано** пользователь `plan=subs`, **Когда** выбирает премиальную тему, **Тогда** тема сохраняется, публичная страница показывает премиальную рамку и значок подписчика.
- **Дано** попытка загрузить аватар файлом или передать `avatar_url`, **Когда** запрос поступает, **Тогда** `422 VALIDATION_ERROR`, файл не сохраняется.
- **Дано** попытка изменить интересы через `PATCH /profile/me`, **Когда** запрос поступает, **Тогда** `422 INTERESTS_READONLY`.
- **Дано** смена username менее чем через 30 дней, **Когда** запрос поступает, **Тогда** `429 USERNAME_CHANGE_TOO_SOON`; старый username зарезервирован на 90 дней.
- **Дано** витрина из N+1 достижения, **Когда** запрос поступает, **Тогда** `422 SHOWCASE_LIMIT_EXCEEDED`.
- **Дано** у пользователя нет достижений, **Когда** он открывает витрину, **Тогда** возвращается пустой список и на странице показывается пустое состояние.
- **Дано** публичная страница, **Когда** она отдаётся, **Тогда** присутствуют `X-Robots-Tag: noindex, nofollow` и мета `robots=noindex,nofollow`.

## Раздел «Будущее»

- Тепловая карта активности в стиле GitHub. Строится только по подтверждённым учебным действиям: выполненные шаги плана и пройденные проверки знаний. Число обращений к ИИ, сообщений в чате и время в приложении в активность не входят (требование кейса и `CRITERIA.md` MVP-08).
- Заготовка сущности: `daily_activity(user_id, date, count)`, где `count` — число подтверждённых учебных действий за день. Реализация карты и агрегация — вне этого батча.
- Источники `count`: `study-plan` (выполненные шаги) и `knowledge-check` (пройденные проверки); интерфейс записи будет объявлен этими модулями.

## Трассировка

- `CRITERIA.md` MVP-08 (подтверждаемые достижения, а не активность; витрина только полученных), MVP-10 (приватность и согласие на публикацию), DEF-03.
- `LEGAL.md` 3.1 (минимизация), 3.3 (публикация только по явному действию), 4 (данные несовершеннолетних не публикуются без согласия).
- `QUALITY-RUBRIC.md` QR-T11 (явное согласие на конкретные сведения).
- `PRODUCT.md` 10 (приватность и достижения).
- `security-baseline.md` (валидация, CSRF, лимиты, заголовки, ошибки).
