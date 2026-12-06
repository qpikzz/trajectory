from __future__ import annotations

import uuid
from typing import Any

INTEREST_GROUP_STEM = "stem"
INTEREST_GROUP_HUMANITIES = "humanities"
INTEREST_GROUP_CREATIVE = "creative"
INTEREST_GROUP_PRACTICAL = "practical"
INTEREST_GROUP_CUSTOM = "custom"
INTEREST_GROUPS = (
    INTEREST_GROUP_STEM,
    INTEREST_GROUP_HUMANITIES,
    INTEREST_GROUP_CREATIVE,
    INTEREST_GROUP_PRACTICAL,
    INTEREST_GROUP_CUSTOM,
)


def interest_area_id(slug: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"trajectory:interest:{slug}"))


INTEREST_AREA_SEED: tuple[dict[str, Any], ...] = (
    {"slug": "math", "name_key": "catalog.interest.math", "group": INTEREST_GROUP_STEM, "sort_order": 10},
    {"slug": "cs_it", "name_key": "catalog.interest.cs_it", "group": INTEREST_GROUP_STEM, "sort_order": 20},
    {"slug": "ai_data", "name_key": "catalog.interest.ai_data", "group": INTEREST_GROUP_STEM, "sort_order": 30},
    {"slug": "cybersecurity", "name_key": "catalog.interest.cybersecurity", "group": INTEREST_GROUP_STEM, "sort_order": 40},
    {"slug": "robotics", "name_key": "catalog.interest.robotics", "group": INTEREST_GROUP_STEM, "sort_order": 50},
    {"slug": "physics", "name_key": "catalog.interest.physics", "group": INTEREST_GROUP_STEM, "sort_order": 60},
    {"slug": "chemistry", "name_key": "catalog.interest.chemistry", "group": INTEREST_GROUP_STEM, "sort_order": 70},
    {"slug": "biology_ecology", "name_key": "catalog.interest.biology_ecology", "group": INTEREST_GROUP_STEM, "sort_order": 80},
    {"slug": "engineering", "name_key": "catalog.interest.engineering", "group": INTEREST_GROUP_STEM, "sort_order": 90},
    {"slug": "architecture", "name_key": "catalog.interest.architecture", "group": INTEREST_GROUP_STEM, "sort_order": 100},
    {"slug": "psychology", "name_key": "catalog.interest.psychology", "group": INTEREST_GROUP_HUMANITIES, "sort_order": 110},
    {"slug": "economics_finance", "name_key": "catalog.interest.economics_finance", "group": INTEREST_GROUP_HUMANITIES, "sort_order": 120},
    {"slug": "entrepreneurship", "name_key": "catalog.interest.entrepreneurship", "group": INTEREST_GROUP_HUMANITIES, "sort_order": 130},
    {"slug": "law", "name_key": "catalog.interest.law", "group": INTEREST_GROUP_HUMANITIES, "sort_order": 140},
    {"slug": "education", "name_key": "catalog.interest.education", "group": INTEREST_GROUP_HUMANITIES, "sort_order": 150},
    {"slug": "languages", "name_key": "catalog.interest.languages", "group": INTEREST_GROUP_HUMANITIES, "sort_order": 160},
    {"slug": "literature_journalism", "name_key": "catalog.interest.literature_journalism", "group": INTEREST_GROUP_HUMANITIES, "sort_order": 170},
    {"slug": "history_social", "name_key": "catalog.interest.history_social", "group": INTEREST_GROUP_HUMANITIES, "sort_order": 180},
    {"slug": "art_design", "name_key": "catalog.interest.art_design", "group": INTEREST_GROUP_CREATIVE, "sort_order": 190},
    {"slug": "music", "name_key": "catalog.interest.music", "group": INTEREST_GROUP_CREATIVE, "sort_order": 200},
    {"slug": "media_cinema", "name_key": "catalog.interest.media_cinema", "group": INTEREST_GROUP_CREATIVE, "sort_order": 210},
    {"slug": "gamedev", "name_key": "catalog.interest.gamedev", "group": INTEREST_GROUP_CREATIVE, "sort_order": 220},
    {"slug": "culinary", "name_key": "catalog.interest.culinary", "group": INTEREST_GROUP_CREATIVE, "sort_order": 230},
    {"slug": "medicine_health", "name_key": "catalog.interest.medicine_health", "group": INTEREST_GROUP_PRACTICAL, "sort_order": 240},
    {"slug": "sport_fitness", "name_key": "catalog.interest.sport_fitness", "group": INTEREST_GROUP_PRACTICAL, "sort_order": 250},
    {"slug": "transport_logistics", "name_key": "catalog.interest.transport_logistics", "group": INTEREST_GROUP_PRACTICAL, "sort_order": 260},
)

INTEREST_AREAS: tuple[dict[str, Any], ...] = tuple(
    {
        "id": interest_area_id(area["slug"]),
        "slug": area["slug"],
        "name_key": area["name_key"],
        "group": area["group"],
        "sort_order": area["sort_order"],
        "is_active": True,
        "is_custom": False,
    }
    for area in INTEREST_AREA_SEED
)

WHO_TYPES: tuple[dict[str, str], ...] = (
    {"id": "school_middle", "name_key": "onboarding.who.school_middle"},
    {"id": "school_senior", "name_key": "onboarding.who.school_senior"},
    {"id": "uni_first", "name_key": "onboarding.who.uni_first"},
    {"id": "uni_senior", "name_key": "onboarding.who.uni_senior"},
    {"id": "other", "name_key": "onboarding.who.other"},
)
WHO_TYPE_IDS = frozenset(item["id"] for item in WHO_TYPES)

STUDY_TIMES: tuple[dict[str, Any], ...] = (
    {"id": "lt_1h", "label_key": "onboarding.study_time.lt_1h", "min_minutes": 15, "max_minutes": 60, "target_minutes": 45},
    {"id": "h1_2", "label_key": "onboarding.study_time.h1_2", "min_minutes": 61, "max_minutes": 120, "target_minutes": 90},
    {"id": "h3_4", "label_key": "onboarding.study_time.h3_4", "min_minutes": 121, "max_minutes": 240, "target_minutes": 180},
    {"id": "h5_6", "label_key": "onboarding.study_time.h5_6", "min_minutes": 241, "max_minutes": 360, "target_minutes": 300},
    {"id": "h7_8", "label_key": "onboarding.study_time.h7_8", "min_minutes": 361, "max_minutes": 480, "target_minutes": 420},
    {"id": "h8_plus", "label_key": "onboarding.study_time.h8_plus", "min_minutes": 481, "max_minutes": None, "target_minutes": 540},
)
STUDY_TIME_IDS = frozenset(item["id"] for item in STUDY_TIMES)

STUDY_STATUSES: tuple[dict[str, str], ...] = (
    {"id": "excellent", "label_key": "onboarding.study_status.excellent"},
    {"id": "ok", "label_key": "onboarding.study_status.ok"},
    {"id": "formal", "label_key": "onboarding.study_status.formal"},
    {"id": "behind", "label_key": "onboarding.study_status.behind"},
    {"id": "failing", "label_key": "onboarding.study_status.failing"},
)
STUDY_STATUS_IDS = frozenset(item["id"] for item in STUDY_STATUSES)

TONES: tuple[dict[str, str], ...] = (
    {"id": "supportive", "label_key": "onboarding.tone.supportive"},
    {"id": "motivational", "label_key": "onboarding.tone.motivational"},
    {"id": "factual", "label_key": "onboarding.tone.factual"},
)
TONE_IDS = frozenset(item["id"] for item in TONES)

STUDY_STATUS_TO_TYPE = {
    "excellent": "driven",
    "ok": "diligent",
    "formal": "pragmatic",
    "behind": "struggling",
    "failing": "struggling",
}

STUDENT_TYPES: tuple[dict[str, Any], ...] = (
    {
        "id": "driven",
        "name_key": "student_type.driven.name",
        "description_key": "student_type.driven.description",
        "signals": {"study_status": ["excellent", "ok"], "goal": "strong"},
        "advice_principles": ["deepen", "projects", "olympiads", "rest_windows"],
        "load_guide": {"max_ratio": 0.8, "rest_min_ratio": 0.2, "step_minutes": [45, 60], "checks_per_week": [1, 2]},
        "is_active": True,
    },
    {
        "id": "diligent",
        "name_key": "student_type.diligent.name",
        "description_key": "student_type.diligent.description",
        "signals": {"study_status": ["ok"], "goal": "responsible"},
        "advice_principles": ["link_subjects_to_goals", "spaced_repetition", "prioritize"],
        "load_guide": {"max_ratio": 0.7, "rest_min_ratio": 0.2, "step_minutes": [30, 45], "checks_per_week": [2, 2]},
        "is_active": True,
    },
    {
        "id": "scattered",
        "name_key": "student_type.scattered.name",
        "description_key": "student_type.scattered.description",
        "signals": {"interests": "many", "texts": "short", "focus": "switching"},
        "advice_principles": ["priorities", "limit_parallel", "short_sprints", "follow_through"],
        "load_guide": {"max_ratio": 0.6, "rest_min_ratio": 0.2, "step_minutes": [15, 25], "checks_per_week": [2, 3]},
        "is_active": True,
    },
    {
        "id": "pragmatic",
        "name_key": "student_type.pragmatic.name",
        "description_key": "student_type.pragmatic.description",
        "signals": {"study_status": ["formal"], "goal": "utility"},
        "advice_principles": ["show_value", "quick_wins", "minimal_sufficient", "gamification"],
        "load_guide": {"max_ratio": 0.6, "rest_min_ratio": 0.25, "step_minutes": [20, 30], "checks_per_week": [2, 2]},
        "is_active": True,
    },
    {
        "id": "struggling",
        "name_key": "student_type.struggling.name",
        "description_key": "student_type.struggling.description",
        "signals": {"study_status": ["behind", "failing"], "goal": "overload"},
        "advice_principles": ["reduce_load", "micro_steps", "restore_routine", "supportive"],
        "load_guide": {"max_ratio": 0.4, "rest_min_ratio": 0.35, "step_minutes": [10, 15], "checks_per_week": [1, 1]},
        "is_active": True,
    },
)

ONBOARDING_STEPS = 9
REQUIRED_STEPS = frozenset({1, 2, 5, 6, 7})
