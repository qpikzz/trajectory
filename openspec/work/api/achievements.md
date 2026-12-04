# API achievements — каталог, earned awards и уровни

## Общие конвенции

`/api/v1`, JSON/error envelope, auth, user_id from session, RLS, foreign resources → `404 NOT_FOUND`, private no-store. Публичный профиль остаётся на profile API и не получает stats/evidence автоматически.

## GET /api/v1/achievements/catalog

- Rate `RATE_ACHIEVEMENT_READ`.
- Response `200`: `{items:[{id,key,title_key,description_key,icon_key,criteria_version,reward_coins,progress_hint_key}]}`; no user-specific evidence or goal text.
- Reward display is configurable/i18n and does not guarantee award.

## GET /api/v1/achievements/me

- Rate `RATE_ACHIEVEMENT_READ`.
- Response `200`: `{items:[{id,achievement_id,key,title_key,icon_key,earned_at,evidence_type}],next_cursor}`.
- `evidence_id`, source text and raw score are omitted; empty list is valid.

## GET /api/v1/achievements/me/progress

- Response `200`: `{total_xp,level,status_key,next_level_xp,earned_count,version}`.
- Private only; no student type or rationale.

## Ошибки и лимиты

`NOT_FOUND(404)`, `ACHIEVEMENT_EVIDENCE_INVALID(409)`, `ACHIEVEMENT_ALREADY_EARNED(409)`, `ACHIEVEMENT_REVOKE_FORBIDDEN(403)`, `VALIDATION_ERROR(422)`, `RATE_LIMITED(429)`.

Config: `RATE_ACHIEVEMENT_READ`, `RATE_ACHIEVEMENT_WRITE`, `ACHIEVEMENT_COIN_REWARD_*`, `ACHIEVEMENT_XP_REWARD_*`, `ACHIEVEMENT_LEVEL_THRESHOLDS`, `ACHIEVEMENT_STATUS_KEYS`, `ACHIEVEMENT_STREAK_DAYS`, `ACHIEVEMENT_WEEKLY_COMPLETION_MIN`, `ACHIEVEMENT_NO_DEBTS_MIN_TASKS`, `ACHIEVEMENT_CATALOG_VERSION`, `PROFILE_SHOWCASE_MAX`.

Admin revoke is an internal audited operation owned by admin module; this contract does not create an unauthenticated or user-facing revoke endpoint.

## Трассировка

`work/modules/achievements.md`, `coins-wallet.md`, `profile.md`; `CRITERIA.md` MVP-08, MVP-10.
