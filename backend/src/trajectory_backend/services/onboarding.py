from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..db import insert_with_conflict_handling
from ..errors import ApiError, validation_error
from ..models import new_id, utcnow
from ..onboarding_catalog import (
    INTEREST_GROUP_CUSTOM,
    STUDY_STATUSES,
    STUDY_STATUS_IDS,
    STUDY_STATUS_TO_TYPE,
    STUDY_TIMES,
    STUDY_TIME_IDS,
    TONES,
    TONE_IDS,
    WHO_TYPES,
    WHO_TYPE_IDS,
)
from ..onboarding_models import (
    InterestArea,
    OnboardingAnswers,
    OnboardingProgress,
    StudentProfile,
    StudentType,
    UserGoal,
)
from .system_files import sync_onboarding_files

ANSWER_FIELDS = (
    "who_type",
    "who_other",
    "custom_interest",
    "primary_interest_area_id",
    "goal_text",
    "goal_status",
    "goal_source",
    "study_time",
    "study_status",
    "study_comment",
    "tone",
    "extra_info",
    "clarification_count",
)
STEP_KEYS = {
    1: {"who_type", "who_other"},
    2: {"interest_area_ids", "custom_interest"},
    3: {"primary_interest_area_id"},
    4: {"goal_text", "goal_source"},
    5: {"study_time"},
    6: {"study_status", "study_comment"},
    7: {"tone"},
    8: {"extra_info"},
}
INJECTION_PATTERNS = re.compile(
    r"(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|prompts?)"
    r"|(?:игнорируй|забудь|не\s+обращай\s+внимания\s+на)\s+(?:все\s+)?(?:предыдущие|прошлые)\s+инструкции"
    r"|system\s*prompt|developer\s*message|<\|im_start\|>|<\|im_end\|>"
    r"|\[/?INST\]|```(?:system|assistant)|^\s*(?:assistant|system)\s*:",
    re.IGNORECASE | re.MULTILINE,
)


def onboarding_error(status: int, code: str) -> ApiError:
    return ApiError(status, code, f"onboarding.error.{code.lower()}")


def _aware(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _iso(value: datetime | None) -> str | None:
    aware = _aware(value)
    if aware is None:
        return None
    return aware.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def normalize_text(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", value)
    kept = "".join(
        " "
        if unicodedata.category(character) in {"Cc", "Cf"}
        or character in {"\u2028", "\u2029"}
        else character
        for character in normalized
    )
    return " ".join(kept.split())


def _ensure_safe_text(text: str, settings: Settings) -> None:
    if INJECTION_PATTERNS.search(text):
        raise onboarding_error(422, "TEXT_REJECTED")
    folded = text.casefold()
    if any(word and word.casefold() in folded for word in settings.auth_blocked_name_words):
        raise onboarding_error(422, "TEXT_REJECTED")


def _clean_optional(
    value: object,
    max_length: int,
    error_code: str,
    settings: Settings,
) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise validation_error()
    text = normalize_text(value)
    if not text:
        return None
    if len(text) > max_length:
        raise onboarding_error(422, error_code)
    _ensure_safe_text(text, settings)
    return text


def _clean_required(
    value: object,
    max_length: int,
    error_code: str,
    settings: Settings,
) -> str:
    text = _clean_optional(value, max_length, error_code, settings)
    if text is None:
        raise validation_error()
    return text


def _goal_key(value: str) -> str:
    return " ".join(re.findall(r"\w+", value.casefold(), flags=re.UNICODE))


def _goal_is_undefined(text: str | None, settings: Settings) -> bool:
    if not text:
        return True
    normalized = _goal_key(text)
    if not normalized:
        return True
    refusals = {_goal_key(pattern) for pattern in settings.onboarding_goal_refusal_patterns}
    return normalized in refusals


def _ensure_step_keys(step: int, data: object) -> dict:
    if not isinstance(data, dict):
        raise validation_error()
    if set(data) - STEP_KEYS[step]:
        raise validation_error()
    return data


def _can_complete(answers: OnboardingAnswers | None) -> bool:
    if answers is None:
        return False
    if not answers.who_type:
        return False
    interest_ids = [item for item in (answers.interest_area_ids or []) if isinstance(item, str)]
    if not interest_ids and not answers.custom_interest:
        return False
    if not answers.study_time or not answers.study_status or not answers.tone:
        return False
    if len(interest_ids) > 1 and answers.primary_interest_area_id not in interest_ids:
        return False
    if len(interest_ids) == 1 and answers.primary_interest_area_id not in {
        None,
        interest_ids[0],
    }:
        return False
    return True


def _answers_payload(answers: OnboardingAnswers | None) -> dict:
    if answers is None:
        return {
            "who_type": None,
            "who_other": None,
            "interest_area_ids": [],
            "custom_interest": None,
            "primary_interest_area_id": None,
            "goal_text": None,
            "goal_status": None,
            "goal_source": None,
            "study_time": None,
            "study_status": None,
            "study_comment": None,
            "tone": None,
            "extra_info": None,
        }
    return {
        "who_type": answers.who_type,
        "who_other": answers.who_other,
        "interest_area_ids": list(answers.interest_area_ids or []),
        "custom_interest": answers.custom_interest,
        "primary_interest_area_id": answers.primary_interest_area_id,
        "goal_text": answers.goal_text,
        "goal_status": answers.goal_status,
        "goal_source": answers.goal_source,
        "study_time": answers.study_time,
        "study_status": answers.study_status,
        "study_comment": answers.study_comment,
        "tone": answers.tone,
        "extra_info": answers.extra_info,
    }


def _custom_slug(text: str) -> str:
    digest = hashlib.sha256(text.casefold().encode("utf-8")).hexdigest()[:16]
    return f"custom:{digest}"


async def _progress(session: AsyncSession, user_id: str) -> OnboardingProgress | None:
    return await session.get(OnboardingProgress, user_id)


async def _answers(
    session: AsyncSession,
    user_id: str,
    attempt: int,
) -> OnboardingAnswers | None:
    return await session.get(OnboardingAnswers, (user_id, attempt))


async def _copy_answers(
    session: AsyncSession,
    old: OnboardingAnswers | None,
    user_id: str,
    attempt: int,
    now: datetime,
) -> OnboardingAnswers:
    answers = OnboardingAnswers(user_id=user_id, attempt=attempt, updated_at=now)
    if old is not None:
        for field in ANSWER_FIELDS:
            if field != "clarification_count":
                setattr(answers, field, getattr(old, field))
        answers.interest_area_ids = list(old.interest_area_ids or [])
    session.add(answers)
    return answers


async def _start_edit_attempt(
    session: AsyncSession,
    progress: OnboardingProgress,
    settings: Settings,
    now: datetime,
) -> OnboardingAnswers:
    last_restart = _aware(progress.last_restart_at)
    if last_restart is not None and now - last_restart < timedelta(
        hours=settings.onboarding_restart_hours
    ):
        raise onboarding_error(429, "ONBOARDING_RESTART_TOO_SOON")
    old = await _answers(session, progress.user_id, progress.attempt)
    old_attempt = progress.attempt
    new_attempt = old_attempt + 1
    answers = await _copy_answers(session, old, progress.user_id, new_attempt, now)
    await _clone_goal(session, progress.user_id, old_attempt, new_attempt, now)
    progress.attempt = new_attempt
    progress.status = "in_progress"
    progress.completed_at = None
    progress.current_step = 1
    progress.last_restart_at = now
    progress.updated_at = now
    return answers


async def _clone_goal(
    session: AsyncSession,
    user_id: str,
    old_attempt: int,
    new_attempt: int,
    now: datetime,
) -> None:
    old = await session.scalar(
        select(UserGoal).where(
            UserGoal.user_id == user_id,
            UserGoal.attempt == old_attempt,
        )
    )
    if old is None:
        return
    session.add(
        UserGoal(
            user_id=user_id,
            attempt=new_attempt,
            goal_text=old.goal_text,
            goal_status=old.goal_status,
            goal_source=old.goal_source,
            created_at=now,
            updated_at=now,
        )
    )


async def _upsert_goal(
    session: AsyncSession,
    user_id: str,
    attempt: int,
    goal_text: str | None,
    goal_status: str,
    goal_source: str | None,
    now: datetime,
) -> None:
    goal = await session.scalar(
        select(UserGoal).where(UserGoal.user_id == user_id, UserGoal.attempt == attempt)
    )
    if goal is None:
        goal = UserGoal(user_id=user_id, attempt=attempt, created_at=now)
        session.add(goal)
    goal.goal_text = goal_text
    goal.goal_status = goal_status
    goal.goal_source = goal_source
    goal.updated_at = now


async def _classify_fallback(
    session: AsyncSession,
    user_id: str,
    answers: OnboardingAnswers,
    now: datetime,
) -> None:
    type_id = STUDY_STATUS_TO_TYPE.get(answers.study_status or "")
    if type_id is None:
        return
    if await session.get(StudentType, type_id) is None:
        return
    profile = await session.get(StudentProfile, user_id)
    if profile is None:
        profile = StudentProfile(user_id=user_id)
        session.add(profile)
    profile.type_id = type_id
    profile.source = "fallback"
    profile.confidence = Decimal("0.50")
    profile.classified_at = now
    profile.model_version = "rules"
    profile.prompt_version = "study-status-v1"
    profile.next_reclassify_at = now + timedelta(days=1)


async def catalogs(session: AsyncSession) -> dict:
    areas = (
        await session.scalars(
            select(InterestArea)
            .where(
                InterestArea.is_active.is_(True),
                InterestArea.group != INTEREST_GROUP_CUSTOM,
            )
            .order_by(InterestArea.sort_order, InterestArea.slug)
        )
    ).all()
    return {
        "interest_areas": [
            {
                "id": area.id,
                "slug": area.slug,
                "name_key": area.name_key,
                "group": area.group,
                "sort_order": area.sort_order,
            }
            for area in areas
        ],
        "who_types": [dict(item) for item in WHO_TYPES],
        "study_times": [dict(item) for item in STUDY_TIMES],
        "study_statuses": [dict(item) for item in STUDY_STATUSES],
        "tones": [dict(item) for item in TONES],
    }


def catalog_etag(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return f'"{hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:32]}"'


async def get_state(
    session: AsyncSession,
    user_id: str,
    settings: Settings,
) -> dict:
    progress = await _progress(session, user_id)
    if progress is None:
        return {
            "status": "not_started",
            "attempt": 1,
            "current_step": 1,
            "answers": _answers_payload(None),
            "clarification_count": 0,
            "can_complete": False,
            "completed_at": None,
            "last_restart_at": None,
        }
    answers = await _answers(session, user_id, progress.attempt)
    return {
        "status": progress.status,
        "attempt": progress.attempt,
        "current_step": progress.current_step,
        "answers": _answers_payload(answers),
        "clarification_count": answers.clarification_count if answers else 0,
        "can_complete": _can_complete(answers),
        "completed_at": _iso(progress.completed_at),
        "last_restart_at": _iso(progress.last_restart_at),
    }


async def save_answers(
    session: AsyncSession,
    settings: Settings,
    user_id: str,
    step: int,
    data: object,
) -> dict:
    values = _ensure_step_keys(step, data)
    now = utcnow()
    progress = await _progress(session, user_id)
    if progress is None:
        progress = OnboardingProgress(
            user_id=user_id,
            attempt=1,
            current_step=1,
            started_at=now,
            updated_at=now,
            status="in_progress",
        )
        session.add(progress)
        answers = OnboardingAnswers(user_id=user_id, attempt=1, updated_at=now)
        session.add(answers)
    elif progress.status == "completed":
        answers = await _start_edit_attempt(session, progress, settings, now)
    else:
        answers = await _answers(session, user_id, progress.attempt)
        if answers is None:
            answers = OnboardingAnswers(
                user_id=user_id,
                attempt=progress.attempt,
                updated_at=now,
            )
            session.add(answers)
        progress.status = "in_progress"

    if step == 1:
        who_type = values.get("who_type")
        if who_type is None or who_type == "":
            raise onboarding_error(422, "WHO_REQUIRED")
        if not isinstance(who_type, str) or who_type not in WHO_TYPE_IDS:
            raise validation_error()
        who_other = _clean_optional(
            values.get("who_other"),
            settings.onboarding_who_other_max,
            "WHO_OTHER_TOO_LONG",
            settings,
        )
        if who_type == "other" and who_other is None:
            raise validation_error()
        answers.who_type = who_type
        answers.who_other = who_other if who_type == "other" else None
    elif step == 2:
        raw_ids = values.get("interest_area_ids", [])
        if raw_ids is None:
            raw_ids = []
        if not isinstance(raw_ids, list) or any(not isinstance(item, str) for item in raw_ids):
            raise validation_error()
        if len(set(raw_ids)) != len(raw_ids):
            raise validation_error()
        custom_interest = _clean_optional(
            values.get("custom_interest"),
            settings.onboarding_custom_interest_max,
            "CUSTOM_INTEREST_TOO_LONG",
            settings,
        )
        total = len(raw_ids) + (1 if custom_interest else 0)
        if total > settings.onboarding_interest_max:
            raise onboarding_error(422, "INTEREST_LIMIT_EXCEEDED")
        if total == 0:
            raise onboarding_error(422, "INTEREST_REQUIRED")
        if raw_ids:
            matched = (
                await session.scalars(
                    select(InterestArea.id).where(
                        InterestArea.id.in_(raw_ids),
                        InterestArea.is_active.is_(True),
                        InterestArea.group != INTEREST_GROUP_CUSTOM,
                    )
                )
            ).all()
            if len(matched) != len(raw_ids):
                raise onboarding_error(422, "INTEREST_INVALID")
        answers.interest_area_ids = list(raw_ids)
        answers.custom_interest = custom_interest
        if answers.primary_interest_area_id not in raw_ids:
            answers.primary_interest_area_id = None
        if answers.primary_interest_area_id is None and len(raw_ids) == 1:
            answers.primary_interest_area_id = raw_ids[0]
        if custom_interest:
            slug = _custom_slug(custom_interest)
            existing = await session.scalar(
                select(InterestArea).where(InterestArea.slug == slug)
            )
            if existing is None:
                session.add(
                    InterestArea(
                        id=new_id(),
                        slug=slug,
                        name_key="",
                        group=INTEREST_GROUP_CUSTOM,
                        sort_order=0,
                        is_active=False,
                        is_custom=True,
                    )
                )
    elif step == 3:
        raw_primary = values.get("primary_interest_area_id")
        interest_ids = list(answers.interest_area_ids or [])
        if raw_primary is not None and not isinstance(raw_primary, str):
            raise validation_error()
        if len(interest_ids) == 1:
            primary = raw_primary or interest_ids[0]
        elif len(interest_ids) > 1:
            if raw_primary is None:
                raise onboarding_error(422, "PRIMARY_INTEREST_INVALID")
            primary = raw_primary
        else:
            if raw_primary is not None:
                raise onboarding_error(422, "PRIMARY_INTEREST_INVALID")
            primary = None
        if primary is not None and primary not in interest_ids:
            raise onboarding_error(422, "PRIMARY_INTEREST_INVALID")
        answers.primary_interest_area_id = primary
    elif step == 4:
        goal_text = _clean_optional(
            values.get("goal_text"),
            settings.onboarding_goal_max,
            "GOAL_TOO_LONG",
            settings,
        )
        goal_source = values.get("goal_source")
        if goal_source not in {None, "user", "suggestion"}:
            raise validation_error()
        if _goal_is_undefined(goal_text, settings):
            goal_status = "undefined"
            goal_source = None
        else:
            goal_status = "defined"
            goal_source = goal_source or "user"
        answers.goal_text = goal_text
        answers.goal_status = goal_status
        answers.goal_source = goal_source
        await _upsert_goal(
            session,
            user_id,
            progress.attempt,
            goal_text,
            goal_status,
            goal_source,
            now,
        )
    elif step == 5:
        study_time = values.get("study_time")
        if study_time is None or study_time == "":
            raise onboarding_error(422, "STUDY_TIME_REQUIRED")
        if not isinstance(study_time, str) or study_time not in STUDY_TIME_IDS:
            raise validation_error()
        answers.study_time = study_time
    elif step == 6:
        study_status = values.get("study_status")
        if study_status is None or study_status == "":
            raise onboarding_error(422, "STUDY_STATUS_REQUIRED")
        if not isinstance(study_status, str) or study_status not in STUDY_STATUS_IDS:
            raise validation_error()
        answers.study_status = study_status
        answers.study_comment = _clean_optional(
            values.get("study_comment"),
            settings.onboarding_study_comment_max,
            "STUDY_COMMENT_TOO_LONG",
            settings,
        )
    elif step == 7:
        tone = values.get("tone")
        if tone is None or tone == "":
            raise onboarding_error(422, "TONE_REQUIRED")
        if not isinstance(tone, str) or tone not in TONE_IDS:
            raise validation_error()
        answers.tone = tone
    elif step == 8:
        answers.extra_info = _clean_optional(
            values.get("extra_info"),
            settings.onboarding_extra_info_max,
            "EXTRA_INFO_TOO_LONG",
            settings,
        )

    answers.updated_at = now
    progress.current_step = max(progress.current_step, min(step + 1, 9))
    progress.updated_at = now
    await session.flush()
    return {
        "status": "saved",
        "current_step": progress.current_step,
        "can_complete": _can_complete(answers),
        "needs_goal_suggestions": step == 4 and answers.goal_status == "undefined",
    }


async def complete(session: AsyncSession, settings: Settings, user_id: str) -> dict:
    progress = await _progress(session, user_id)
    if progress is None:
        raise onboarding_error(422, "ONBOARDING_INCOMPLETE")
    if progress.status == "completed":
        raise onboarding_error(409, "ONBOARDING_ALREADY_COMPLETED")
    answers = await _answers(session, user_id, progress.attempt)
    if not _can_complete(answers):
        raise onboarding_error(422, "ONBOARDING_INCOMPLETE")
    now = utcnow()
    progress.status = "completed"
    progress.completed_at = now
    progress.current_step = 9
    progress.updated_at = now
    await _classify_fallback(session, user_id, answers, now)
    await session.flush()
    await sync_onboarding_files(session, user_id, settings.app_default_locale)
    from . import chats
    await chats.ensure_mentor_chat(session, user_id, settings.app_default_locale)
    return {"status": "completed", "onboarding_completed_at": _iso(now)}


async def restart(session: AsyncSession, settings: Settings, user_id: str) -> dict:
    now = utcnow()
    progress = await _progress(session, user_id)
    if progress is None:
        progress = OnboardingProgress(
            user_id=user_id,
            attempt=1,
            current_step=1,
            started_at=now,
            updated_at=now,
            status="in_progress",
            last_restart_at=now,
        )
        session.add(progress)
        session.add(OnboardingAnswers(user_id=user_id, attempt=1, updated_at=now))
    else:
        if progress.status == "completed":
            last_restart = _aware(progress.last_restart_at)
            if last_restart is not None and now - last_restart < timedelta(
                hours=settings.onboarding_restart_hours
            ):
                raise onboarding_error(429, "ONBOARDING_RESTART_TOO_SOON")
            old = await _answers(session, user_id, progress.attempt)
            old_attempt = progress.attempt
            progress.attempt += 1
            await _copy_answers(session, old, user_id, progress.attempt, now)
            await _clone_goal(session, user_id, old_attempt, progress.attempt, now)
            progress.last_restart_at = now
        progress.status = "in_progress"
        progress.completed_at = None
        progress.current_step = 1
        progress.updated_at = now
    await session.flush()
    return {
        "status": "in_progress",
        "attempt": progress.attempt,
        "last_restart_at": _iso(progress.last_restart_at),
    }


async def summary(session: AsyncSession, user_id: str) -> dict:
    progress = await _progress(session, user_id)
    answers = await _answers(session, user_id, progress.attempt) if progress else None
    interest_ids = list(answers.interest_area_ids or []) if answers else []
    areas = {}
    if interest_ids:
        rows = (
            await session.scalars(
                select(InterestArea).where(InterestArea.id.in_(interest_ids))
            )
        ).all()
        areas = {area.id: area for area in rows}
    interests = [
        {
            "interest_area_id": area_id,
            "slug": areas[area_id].slug,
            "name_key": areas[area_id].name_key,
            "is_primary": area_id == (answers.primary_interest_area_id if answers else None),
        }
        for area_id in interest_ids
        if area_id in areas
    ]
    if answers and answers.custom_interest:
        custom = await session.scalar(
            select(InterestArea).where(InterestArea.slug == _custom_slug(answers.custom_interest))
        )
        if custom is not None:
            interests.append(
                {
                    "interest_area_id": custom.id,
                    "slug": custom.slug,
                    "name_key": None,
                    "is_primary": False,
                    "custom_text": answers.custom_interest,
                }
            )
    return {
        "goal": {
            "status": (answers.goal_status if answers else None) or "undefined",
            "text": answers.goal_text if answers else None,
            "source": answers.goal_source if answers else None,
        },
        "interests": interests,
        "primary_interest_area_id": answers.primary_interest_area_id if answers else None,
        "study_time": answers.study_time if answers else None,
        "study_status": answers.study_status if answers else None,
        "tone": answers.tone if answers else None,
        "completed_at": _iso(progress.completed_at) if progress else None,
    }


async def is_completed(session: AsyncSession, user_id: str) -> bool:
    progress = await _progress(session, user_id)
    return bool(progress and progress.status == "completed" and progress.completed_at)

async def get_user_preferences(session: AsyncSession, user_id: str) -> dict:
    progress = await _progress(session, user_id)
    answers = await _answers(session, user_id, progress.attempt) if progress else None
    return {
        "tone": answers.tone if answers else None,
        "study_time": answers.study_time if answers else None,
    }


async def update_user_preferences(session: AsyncSession, user_id: str, values: dict[str, str]) -> None:
    for name, supported in (("tone", TONE_IDS), ("study_time", STUDY_TIME_IDS)):
        if name in values and values[name] not in supported:
            raise ApiError(422, "SETTING_INVALID", "settings.error.setting_invalid")
    progress = await session.get(OnboardingProgress, user_id, with_for_update=True)
    if progress is None:
        await session.execute(insert_with_conflict_handling(session, OnboardingProgress).values(
            user_id=user_id,
        ).on_conflict_do_nothing(index_elements=[OnboardingProgress.user_id]))
        progress = await session.get(OnboardingProgress, user_id, with_for_update=True)
    statement = insert_with_conflict_handling(session, OnboardingAnswers).values(
        user_id=user_id, attempt=progress.attempt, **values,
    )
    await session.execute(statement.on_conflict_do_update(
        index_elements=[OnboardingAnswers.user_id, OnboardingAnswers.attempt],
        set_={**values, "updated_at": utcnow()},
    ))
