# Страница achievements — достижения и уровень

## Маршрут

`/achievements`.

## Доступ

`auth`; private earned achievements, XP, level and status. Public sharing is a separate profile action with explicit consent.

## Компоненты

- `AchievementProgress` — current level and next configured threshold.
- `EarnedAchievementList` — earned date, i18n title/description and evidence category.
- `AchievementCatalog` — locked criteria summaries without private evidence.
- `CoinRewardBadge` — wallet balance; no monetary value/cash conversion.
- `ShowcaseSelectionLink` — navigates to existing profile showcase controls.

## Поля и валидация

- No client-side award generation or manual evidence selection.
- `showcase_achievement_ids` must be IDs already earned and within `PROFILE_SHOWCASE_MAX`.
- Do not show goal, question answers, mastery details or source document excerpts on public cards.

## Состояния

- `loading`, `empty`, `success`, `error`, `limit`.
- `level_progress`, `award_pending`, `wallet_pending`, `rate_limited`.
- No pressure copy for missed streak days.

## Вызываемые эндпоинты

1. `GET /api/v1/achievements/catalog`
2. `GET /api/v1/achievements/me`
3. `GET /api/v1/achievements/me/progress`
4. `GET /api/v1/profile/me/achievements` — existing profile showcase list
5. `GET /api/v1/wallet`

## Адаптивность

Mobile-first, PWA; achievements use a responsive list/card view, private responses are not cached offline.

## Доступность

Earned/locked states have text labels and semantic headings, not color-only badges; keyboard focus order; screen reader announces progress and new award without stealing focus.

## Визуал

Only tokens from `specs/DESIGN.md`; no colors/icons invented while it is empty.
