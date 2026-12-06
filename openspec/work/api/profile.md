# API profile — контракты

## Общие конвенции

- Префикс `/api/v1`; JSON; формат ошибки `{"error": {"code", "message", "fields"}}`; `message` содержит i18n key, перевод выполняется по locale catalog.
- Изменяющие методы требуют `X-CSRF-Token` и проверку Origin/Referer.
- `user_id` — только из сессии; пути собственного профиля не содержат идентификатор пользователя.
- Request schemas use `extra=forbid`; clients cannot set `user_id`, `role`, `plan`, `type_id`, `student_type` or `birth_date`. `plan` is returned only in the authenticated profile response where explicitly listed.
- Ответы профиля собираются allow-list сериализатором; ORM-объект целиком не отдаётся.
- Приватные ответы — `Cache-Control: no-store`; каталоги — с ETag.
- Все подписи и API error presentation используют i18n keys; справочники возвращают `*_key`, а не локализованные строки.

## GET /api/v1/profile/themes

- Доступ: anonymous.
- Кэш: `ETag`, `Cache-Control: public, max-age=3600`; поддержка `If-None-Match` → `304`.
- Ответ `200`:

```json
{"themes": [{"id": "theme_default", "name_key": "profile.theme.default", "background_token": "profile.bg.default", "accent_token": "profile.accent.default", "frame_token": "profile.frame.default", "required_plan": null}]}
```

`required_plan` is `null|plus|pro`; an owned cosmetic item also unlocks only the asset it references.

- Ошибки: `429 RATE_LIMITED`.

## GET /api/v1/profile/avatars

- Доступ: anonymous.
- Кэш: `ETag`, `Cache-Control: public, max-age=3600`.
- Ответ `200`:

```json
{"avatars": [{"id": "avatar_1", "asset_path": "/avatars/avatar_1.svg", "alt_text_key": "profile.avatar.1.alt"}]}
```

- Ровно 4 записи `avatar_1`..`avatar_4`.
- Ошибки: `429 RATE_LIMITED`.

## GET /api/v1/profile/me

Первый этап DEV-06-06-001 возвращает поля `username`, `display_name`, `avatar_id`, `privacy_mode`, `plan` и `plan_badge`. Для существующих аккаунтов без записи профиля используются `avatar_1` и `private`. Остальные поля относятся к полному профилю.

- Доступ: `user`, `admin`.
- Ответ `200`:

| Поле | Тип | Описание |
|---|---|---|
| `username` | string | текущий username |
| `display_name` | string | отображаемое имя |
| `avatar_id` | string | `avatar_1`..`avatar_4` |
| `theme_id` | string | id из каталога |
| `background_id` | string \| null | текущий отдельно выбранный фон; `null` — token default |
| `frame_id` | string \| null | текущая отдельно выбранная рамка; `null` — token default |
| `privacy_mode` | string | `private` или `link` |
| `share_url` | string \| null | `/p/{share_token}` или `null` |
| `plan` | string | `free`, `plus` или `pro` |
| `plan_badge` | `null|plus|pro` | derives from plan; plus and pro use separate i18n keys/treatments |
| `interests` | array | `{interest_area_id, slug, name_key, group, is_primary}` |
| `primary_interest_area_id` | string \| null | главная область |
| `showcase` | array | `{achievement_id, title, icon, earned_at, position}` |
| `achievements_available_count` | integer | число полученных ачивок |
| `username_next_change_at` | string \| null | ISO-8601 |

- Никогда не содержит: `email`, `birth_date`, `type_id`, `student_type`, `goal`, `answers`, `stats`.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## PATCH /api/v1/profile/me

На этапе DEV-06-06-001 принимаются только `display_name` и `avatar_id`. Пустой объект, `null` в этих полях и любые дополнительные поля отклоняются с `422 VALIDATION_ERROR`.

- Доступ: `user`, `admin`.
- CSRF: обязателен.
- Лимит: `RATE_PROFILE_PATCH` (30/мин).
- Запрос (все поля необязательны, хотя бы одно):

| Поле | Тип | Ограничения |
|---|---|---|
| `display_name` | string | 1–40, допустимые символы |
| `avatar_id` | string | `avatar_1`..`avatar_4` |
| `theme_id` | string | id из активного каталога; premium доступна при entitlement или ownership |
| `background_id` | string \| null | ID активного/owned item; server проверяет plan entitlement или ownership |
| `frame_id` | string \| null | ID активного/owned item; server проверяет plan entitlement или ownership |
| `showcase_achievement_ids` | array[string] | ≤ `PROFILE_SHOWCASE_MAX`, только полученные |

- Ответ `200`: обновлённый объект той же схемы, что `GET /profile/me`.
- Приватность через этот эндпоинт не меняется; используйте `POST`/`DELETE /profile/me/share-link`.
- Ошибки: `422 VALIDATION_ERROR`, `422 DISPLAY_NAME_INVALID`, `422 AVATAR_INVALID`, `422 THEME_INVALID`, `403 THEME_PREMIUM_REQUIRED`, `403 PROFILE_ITEM_UNAVAILABLE`, `422 SHOWCASE_LIMIT_EXCEEDED`, `422 ACHIEVEMENT_NOT_EARNED`, `422 INTERESTS_READONLY` (при передаче интересов), `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## POST /api/v1/profile/me/username

- Доступ: `user`, `admin`.
- CSRF: обязателен.
- Лимит: `RATE_PROFILE_PATCH`.
- Запрос: `username` string, `^[a-z][a-z0-9_]{2,19}$`.
- Правила: не чаще 1 раза в 30 дней; старый username резервируется на 90 дней; reserved-список и анти-лексика.
- Ответ `200`: `{"username": "new_name", "username_next_change_at": "2027-01-03T00:00:00Z"}`.
- Ошибки: `422 USERNAME_INVALID`, `409 USERNAME_UNAVAILABLE`, `409 USERNAME_RESERVED`, `429 USERNAME_CHANGE_TOO_SOON`, `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## POST /api/v1/profile/me/share-link

- Доступ: `user`, `admin`.
- CSRF: обязателен.
- Назначение: включить режим «по ссылке» и/или перевыпустить токен.
- Запрос:

| Поле | Тип | Ограничения |
|---|---|---|
| `confirm_visible_fields` | boolean | обязателен `true` при переходе из `private`; при перевыпуске допускается `true` |

- Ответ `200`:

```json
{"share_url": "/p/token", "created_at": "2026-12-04T10:00:00Z", "visible_fields": ["avatar_id", "display_name", "username", "interests", "theme_id", "background_id", "frame_id", "showcase", "plan_badge"], "consent_id": "uuid", "consent_version": "..."}
```

- Поведение: при `private` выпускается новый токен и режим становится `link`; при `link` старый токен отзывается и выпускается новый. Сервер записывает versioned `public_profile` consent с точным `visible_fields` snapshot и audience `anyone_with_link`; версия выбирается сервером из `privacy-consent`.
- Ошибки: `422 CONFIRMATION_REQUIRED`, `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## DELETE /api/v1/profile/me/share-link

- Доступ: `user`, `admin`.
- CSRF: обязателен.
- Действие: отзывает текущий токен, режим становится `private`, а связанная public-profile consent authorization отзывается в `privacy-consent`; историческая запись не удаляется.
- Ответ `204`.
- Ошибки: `401 UNAUTHENTICATED`, `403 CSRF_INVALID`, `429 RATE_LIMITED`.

## GET /api/v1/profile/me/achievements

- Доступ: `user`, `admin`.
- Назначение: read-only список полученных достижений для витрины.
- Ответ `200`:

```json
{"achievements": [{"id": "uuid", "title_key": "achievements.first_topic_mastered.title", "icon": "icon_step", "earned_at": "2026-12-01T12:00:00Z"}]}
```

- Пустой список допустим и обязателен для нового пользователя.
- Ошибки: `401 UNAUTHENTICATED`, `429 RATE_LIMITED`.

## GET /api/v1/public/profiles/{share_token}

- Доступ: anonymous.
- Лимит: `RATE_PUBLIC_PROFILE` (60/мин на IP).
- Path: `share_token` string, URL-safe, 128-битная энтропия.
- Ответ `200`:

```json
{
  "avatar_id": "avatar_2",
  "display_name": "<user-provided>",
  "username": "ivan",
  "interests": [{"slug": "math", "name_key": "catalog.interest.math", "is_primary": true}],
  "theme_id": "theme_mint",
  "background_id": "background_stars",
  "frame_id": "frame_default",
  "showcase": [{"achievement_id": "uuid", "title_key": "achievements.first_topic_mastered.title", "icon": "icon_step", "earned_at": "2026-12-01T12:00:00Z"}],
  "plan_badge": "plus"
}
```

- Заголовки: `X-Robots-Tag: noindex, nofollow`, `Cache-Control: private, max-age=60`.
- Публичный ответ содержит отдельно экипированные слоты, но никогда не включает owned-item inventory или wallet данные.
- `plan_badge` is an explicit consent field (`null|plus|pro`); it is not the plan identifier and never exposes other plan limits. The `plus` and `pro` values map to distinct localized badges and design tokens.
- Никогда не содержит: `email`, `birth_date`, `type_id`, `student_type`, `goal`, `answers`, `plan`, `stats`, `user_id`.
- Ошибки: `404 PUBLIC_PROFILE_NOT_FOUND` (несуществующий и отозванный токен неразличимы), `429 RATE_LIMITED`.

## Сводная таблица ошибок

| Код | HTTP | Где |
|---|---:|---|
| `VALIDATION_ERROR` | 422 | все |
| `DISPLAY_NAME_INVALID` | 422 | PATCH |
| `AVATAR_INVALID` | 422 | PATCH |
| `THEME_INVALID` | 422 | PATCH |
| `THEME_PREMIUM_REQUIRED` | 403 | PATCH |
| `PROFILE_ITEM_UNAVAILABLE` | 403 | PATCH |
| `SHOWCASE_LIMIT_EXCEEDED` | 422 | PATCH |
| `ACHIEVEMENT_NOT_EARNED` | 422 | PATCH |
| `INTERESTS_READONLY` | 422 | PATCH |
| `USERNAME_INVALID` | 422 | username |
| `USERNAME_UNAVAILABLE` | 409 | username |
| `USERNAME_RESERVED` | 409 | username |
| `USERNAME_CHANGE_TOO_SOON` | 429 | username |
| `CONFIRMATION_REQUIRED` | 422 | share-link |
| `PUBLIC_PROFILE_NOT_FOUND` | 404 | public |
| `RATE_LIMITED` | 429 | все |
| `CSRF_INVALID` | 403 | изменяющие |
| `UNAUTHENTICATED` | 401 | защищённые |
| `NOT_FOUND` | 404 | чужой ресурс |
| `INTERNAL_ERROR` | 500 | все |

## Трассировка

- `work/modules/profile.md` — источник поведения и ограничений.
- `security-baseline.md` — формат ошибок, CSRF, лимиты, заголовки.
- `CRITERIA.md` MVP-08, MVP-10.
