# Страница admin-users — поиск и ограниченные действия с аккаунтом

## Маршрут

`/admin/users`, `/admin/users/:targetId`.

## Доступ

Только `admin`; block/unblock, plan change, coin correction, penalty removal и cooldown reset требуют повторного пароля не старше 10 минут.

## Состав компонентов

- `AdminUserSearch` — username или email search.
- `UserMetadataCard` — masked email, status, plan, dates и ограниченные usage aggregates.
- `UserActionPanel` — block/unblock, смена тарифа, допустимая coin correction, снять token penalty, reset safety cooldown.
- `AdminReasonDialog` — enum reason code, не свободный комментарий.
- `StepUpDialog` — подтверждение паролем; 2FA policy из `auth`.

## Поля и валидация

- Search не хранится в URL/history дольше необходимого и не логируется plaintext.
- Email в результатах маскирован; дата рождения, тип студента, личная цель и usage contents скрыты.
- Coin correction обязана выбрать существующий confirmed reward evidence/source и допустимую сумму; произвольное начисление запрещено.
- План — только `free|plus|pro`; тариф немедленно применяется сервером.
- Reason — стабильный enum и соответствующий i18n key.

## Состояния

- `loading`, `search_empty`, `not_found`, `ready`, `action_confirm`, `reauth_required`, `action_success`, `validation_error`, `server_error`.
- Смена плана и block revoke sessions не считаются успешными до подтверждения транзакции/audit.

## Вызываемые эндпоинты

1. `GET /api/v1/admin/users?q=...&cursor=...`.
2. `POST /api/v1/admin/users/{targetId}/block`, `/unblock`.
3. `PATCH /api/v1/admin/users/{targetId}/plan`.
4. `POST /api/v1/admin/users/{targetId}/coin-corrections`.
5. `DELETE /api/v1/admin/llm/penalties/{penaltyId}` (существующий LLM API).
6. `DELETE /api/v1/admin/users/{targetId}/safety-cooldown`.
7. Каждая мутация передаёт `reauth_token`/fresh proof и `reason_code`; actor ID не входит в запрос.

## Адаптивность (mobile-first, PWA)

- Результаты представлены карточками на узком экране; таблица имеет список-альтернативу.
- User search response и admin pages не кэшируются Service Worker.

## Доступность

- Destructive actions требуют подтверждения, keyboard navigation и видимого фокуса.
- Status changes объявляются `aria-live`; маскированный email размечен как sensitive field.

## Визуал

Только токены из `specs/DESIGN.md`.
