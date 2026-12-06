# Страница profile-own — собственный профиль

## Маршрут

`/profile`.

## Доступ

`auth`. Владелец видит только свой профиль; чужой профиль через этот маршрут недоступен.

В DEV-06-06-001 страница показывает имя, username, тариф и приватность. Можно сохранить имя и выбрать один из четырёх аватаров. Для тегов пока отображается пустое состояние. Компоненты ниже описывают полный профиль.

## Состав компонентов

- `ProfileHeader` — аватар, display_name, username, отдельный i18n plan badge и оформление для `plus` и `pro`.
- `LearningStatusBadge` — личный уровень и статус из achievements API; не публикуется на странице по ссылке.
- `AvatarPicker` — ровно 4 предустановленных аватара (`avatar_1`..`avatar_4`), без загрузки файлов.
- `ThemePicker` — каталог тем; темы доступны по соответствующему `required_plan` или владению косметическим предметом через `coins-wallet`.
- `BackgroundPicker` и `FramePicker` — отдельные slots; каталоги и ownership/plan availability из wallet catalog. Купленный предмет экипируется здесь, покупка сама не меняет профиль.
- `InterestsBlock` — теги интересов из анкеты, главная область выделена.
- `AchievementsShowcase` — витрина полученных достижений, выбор до N; пустое состояние.
- `PrivacyPanel` — режим приватности, кнопка включения, подтверждение, ссылка, отзыв/перевыпуск.
- `UsernameEditor` — смена username с таймером следующей доступной даты.
- `DisplayNameEditor` — inline-редактирование.
- `ConfirmPublicDialog` — список того, что станет видно.
- `Toast`, `InlineError`, `Skeleton`.

## Поля и валидация

| Поле | Тип | Валидация | Текст ошибки |
|---|---|---|---|
| `display_name` | text | 1–40; буквы, пробел, дефис, апостроф, точка | `profile.display_name_invalid` |
| `avatar_id` | radio | `avatar_1`..`avatar_4` | `profile.avatar_invalid` |
| `theme_id` | radio | id из каталога; premium при entitlement или ownership | `profile.theme_invalid` / `profile.theme_premium_required` |
| `background_id` | radio/clear | активный или owned фон; plan-exclusive — при соответствующем entitlement | `profile.background_unavailable` |
| `frame_id` | radio/clear | активная или owned рамка; plan-exclusive — при соответствующем entitlement | `profile.frame_unavailable` |
| `showcase_achievement_ids` | checkbox | ≤ `PROFILE_SHOWCASE_MAX`; только полученные | `profile.showcase.limit_exceeded` / `profile.achievement_not_earned` |
| `username` | text | `^[a-z][a-z0-9_]{2,19}$`; не чаще 1 раза в 30 дней | `profile.username.change_too_soon` / `profile.username.unavailable` |

Все отображаемые подписи, placeholders, статусы, aria labels и ошибки разрешаются по i18n keys; буквальные тексты не задаются в странице.

- Интересы не редактируются: блок read-only со ссылкой `profile.interests.edit_in_onboarding` (переход в `/onboarding`).
- Загрузка собственных изображений отсутствует; поля файлов/URL не отображаются и не отправляются.

## Приватность

1. По умолчанию профиль `private`.
2. При включении публикации открывается `ConfirmPublicDialog` со списком ключей видимых полей: аватар, display_name, username, теги интересов, тема, выбранные фон и рамка, витрина и plan badge. Кнопка `profile.share.confirm` активна только после подтверждения.
   Подтверждение создаёт versioned `public_profile_sharing` consent с точным snapshot полей и audience; consent version показывается в dialog и остаётся в `/settings#privacy`.
3. После включения показывается `share_url` вида `/p/{share_token}` с кнопкой `profile.share.copy`.
4. `profile.share.rotate` создаёт новый токен и отзывает старый; `profile.share.revoke` возвращает режим `private`.
5. Никогда не показываются и не публикуются: email, возраст и дата рождения, тип студента, цели, ответы анкеты, планы, файлы, статистика.

## Состояния

- `loading` — скелетоны блоков.
- `idle` — данные профиля.
- `saving` — блокировка изменяемого блока, индикатор.
- `field_error` — inline ошибки; фокус на поле.
- `theme_locked` — тема без соответствующего entitlement и ownership, с пояснением по i18n key.
- `showcase_empty` — состояние и пояснение через `profile.showcase.empty.*`.
- `public_confirmed` — ссылка активна; статус через `profile.share.active`.
- `private` — статус через `profile.visibility.private`.
- `rate_limited` / `server_error`.

## Вызываемые эндпоинты

1. `GET /api/v1/profile/me` — данные профиля.
2. `GET /api/v1/profile/themes`, `GET /api/v1/profile/avatars` — базовые каталоги (ETag).
3. `GET /api/v1/wallet/catalog?type=theme`, `GET /api/v1/wallet/catalog?type=background`, `GET /api/v1/wallet/catalog?type=frame` — profile asset IDs, ownership и entitlement для выбора.
4. `PATCH /api/v1/profile/me` — display_name, avatar_id, theme_id, background_id, frame_id, showcase.
5. `POST /api/v1/profile/me/username` — смена username.
6. `POST /api/v1/profile/me/share-link` — включение/перевыпуск ссылки.
7. `DELETE /api/v1/profile/me/share-link` — отзыв ссылки.
8. `GET /api/v1/privacy/documents/public_profile_sharing` — версия описания публикации для подтверждения.
9. `GET /api/v1/profile/me/achievements` — витрина и пустое состояние.
10. `GET /api/v1/auth/csrf` — при открытии.
11. `GET /api/v1/achievements/me/progress` — статус/уровень только для владельца.

## Ошибки и отображение

- `422` поля — под соответствующим контролом.
- `403 THEME_PREMIUM_REQUIRED` — замок на теме и пояснение, тема не применяется.
- `403 PROFILE_ITEM_UNAVAILABLE` — пояснение о недоступном фоне/рамке; профиль не меняется.
- `422 SHOWCASE_LIMIT_EXCEEDED` — счётчик N/N и подсветка лимита.
- `429 USERNAME_CHANGE_TOO_SOON` — дата следующей смены.
- `422 INTERESTS_READONLY` — при попытке изменить интересы (не должно возникать в UI).
- `422 CONFIRMATION_REQUIRED` — диалог остаётся открытым.
- `404 PUBLIC_PROFILE_NOT_FOUND` — на публичной странице, не в собственном профиле.

## Адаптивность (mobile-first, PWA)

- Одна колонка; блоки складываются вертикально; каталог тем и отдельные каталоги фонов/рамок — горизонтальные карусели с доступной прокруткой.
- Кнопки не меньше 44×44 px; диалог подтверждения — полноэкранный на мобильных.
- Приватные данные не кэшируются Service Worker; офлайн показывается последний безопасный скелетон без данных.

## Доступность

- Все контролы с подписями; группы — `fieldset`/`legend`.
- Диалог подтверждения — фокус-трап, Escape, возврат фокуса.
- Ошибки — `role=alert`; успех — `role=status`.
- Видимый фокус, контраст по токенам `DESIGN.md`.
- Изображения аватаров имеют alt-текст из каталога; тема не является единственным носителем смысла.
- Ссылка на публичный профиль доступна с клавиатуры и имеет понятную подпись.

## Визуал

Токены `specs/DESIGN.md`, включая `profile.bg.*`, `profile.accent.*`, `profile.frame.*`; локальные значения не вводятся.

## Будущее

Тепловая карта активности в профиле не входит в MVP; источник будущей визуализации — `progress-stats.daily_activity`, только подтверждённые учебные действия.
