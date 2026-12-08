from __future__ import annotations

import re
from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import Request
from ..config import Settings
from ..errors import ApiError
from .auth_rate import attempt_state, fail_attempt, subject_ip
from .auth_validation import auth_error


async def require_eligible_age(request: Request, value: str, settings: Settings) -> None:
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise auth_error(422, "INVALID_DATE")
    try:
        birth_date = date.fromisoformat(value)
    except ValueError as exc:
        raise auth_error(422, "INVALID_DATE") from exc

    now = datetime.now(ZoneInfo(settings.onboarding_age_tz))
    today = now.date()
    if birth_date > today:
        raise auth_error(422, "INVALID_DATE")

    seconds = settings.onboarding_age_block_hours * 3600
    timestamp = int(now.timestamp())
    subject = subject_ip(request, truncate=True)
    birthday_passed = (today.month, today.day) >= (birth_date.month, birth_date.day)
    age = today.year - birth_date.year - int(not birthday_passed)
    eligible = settings.onboarding_age_min <= age <= settings.onboarding_age_max
    async with request.app.state.sessionmaker.begin() as session:
        state = await attempt_state(session, settings, "age.refusals", subject)
        if state.locked_until > timestamp:
            raise ApiError(
                429,
                "AGE_ATTEMPTS_BLOCKED",
                "auth.error.age_attempts_blocked",
                headers={"Retry-After": str(state.locked_until - timestamp)},
            )
        if not eligible:
            fail_attempt(
                state, timestamp, threshold=settings.onboarding_age_refusal_limit,
                window_seconds=seconds, initial_lock=seconds,
            )
    if not eligible:
        raise auth_error(403, "AGE_RESTRICTED")
