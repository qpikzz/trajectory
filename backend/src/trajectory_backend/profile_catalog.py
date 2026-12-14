from __future__ import annotations

PROFILE_THEMES = (
    {
        "id": "theme_default",
        "name_key": "profile.theme.default",
        "background_token": "profile.bg.default",
        "accent_token": "profile.accent.default",
        "frame_token": "profile.frame.default",
        "required_plan": None,
        "sort_order": 10,
    },
    {
        "id": "theme_mint",
        "name_key": "profile.theme.mint",
        "background_token": "profile.bg.mint",
        "accent_token": "profile.accent.mint",
        "frame_token": "profile.frame.default",
        "required_plan": None,
        "sort_order": 20,
    },
    {
        "id": "theme_ocean",
        "name_key": "profile.theme.ocean",
        "background_token": "profile.bg.ocean",
        "accent_token": "profile.accent.ocean",
        "frame_token": "profile.frame.default",
        "required_plan": None,
        "sort_order": 30,
    },
    {
        "id": "theme_forest",
        "name_key": "profile.theme.forest",
        "background_token": "profile.bg.forest",
        "accent_token": "profile.accent.forest",
        "frame_token": "profile.frame.default",
        "required_plan": None,
        "sort_order": 40,
    },
    {
        "id": "theme_sunset",
        "name_key": "profile.theme.sunset",
        "background_token": "profile.bg.sunset",
        "accent_token": "profile.accent.sunset",
        "frame_token": "profile.frame.default",
        "required_plan": None,
        "sort_order": 50,
    },
    {
        "id": "theme_aurora",
        "name_key": "profile.theme.aurora",
        "background_token": "profile.bg.aurora",
        "accent_token": "profile.accent.aurora",
        "frame_token": "profile.frame.plus",
        "required_plan": "plus",
        "sort_order": 60,
    },
    {
        "id": "theme_galaxy",
        "name_key": "profile.theme.galaxy",
        "background_token": "profile.bg.galaxy",
        "accent_token": "profile.accent.galaxy",
        "frame_token": "profile.frame.pro",
        "required_plan": "pro",
        "sort_order": 70,
    },
)

PROFILE_BACKGROUNDS = (
    {
        "id": "background_default",
        "asset_key": "profile.bg.default",
        "required_plan": None,
        "sort_order": 10,
    },
    {
        "id": "background_stars",
        "asset_key": "profile.bg.stars",
        "required_plan": "plus",
        "sort_order": 20,
    },
    {
        "id": "background_galaxy",
        "asset_key": "profile.bg.galaxy",
        "required_plan": "pro",
        "sort_order": 30,
    },
)

PROFILE_FRAMES = (
    {
        "id": "frame_default",
        "asset_key": "profile.frame.default",
        "required_plan": None,
        "sort_order": 10,
    },
    {
        "id": "frame_plus",
        "asset_key": "profile.frame.plus",
        "required_plan": "plus",
        "sort_order": 20,
    },
    {
        "id": "frame_pro",
        "asset_key": "profile.frame.pro",
        "required_plan": "pro",
        "sort_order": 30,
    },
)

PROFILE_AVATARS = (
    {
        "id": "avatar_1",
        "asset_path": "/avatars/avatar_1.svg",
        "alt_text_key": "profile.avatar.1.alt",
    },
    {
        "id": "avatar_2",
        "asset_path": "/avatars/avatar_2.svg",
        "alt_text_key": "profile.avatar.2.alt",
    },
    {
        "id": "avatar_3",
        "asset_path": "/avatars/avatar_3.svg",
        "alt_text_key": "profile.avatar.3.alt",
    },
    {
        "id": "avatar_4",
        "asset_path": "/avatars/avatar_4.svg",
        "alt_text_key": "profile.avatar.4.alt",
    },
)

VISIBLE_FIELDS = (
    "avatar_id",
    "display_name",
    "username",
    "interests",
    "theme_id",
    "background_id",
    "frame_id",
    "showcase",
    "plan_badge",
)

PLAN_RANK = {"free": 0, "plus": 1, "pro": 2}
