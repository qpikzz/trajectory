from __future__ import annotations

import hashlib
import hmac
import ipaddress
import math
import time

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import AuthAttemptState, AuthRateCounter
from ..config import Settings
from ..db import insert_with_conflict_handling
from ..errors import ApiError
from .auth_validation import auth_error


def subject_ip(request: Request, *, truncate: bool = False) -> str:
    try:
        address = ipaddress.ip_address(request.client.host if request.client else "")
    except ValueError:
        return "unknown"
    if truncate:
        return str(ipaddress.ip_network((address, 24 if address.version == 4 else 48), strict=False))
    return str(address)


def auth_digest(settings: Settings, namespace: str, value: str) -> str:
    key = settings.auth_hmac_key.get_secret_value()
    if not key:
        raise auth_error(503, "AUTH_UNAVAILABLE")
    return hmac.new(key.encode(), f"{namespace}\0{value}".encode(), hashlib.sha256).hexdigest()


async def increment(
    request: Request,
    bucket: str,
    subject: str,
    seconds: int,
    *,
    session: AsyncSession | None = None,
) -> tuple[int, int]:
    now = time.time()
    start = int(now // seconds) * seconds
    subject_hash = auth_digest(request.app.state.settings, bucket, subject)

    def statement_for(target: AsyncSession):
        counter = AuthRateCounter.__table__
        statement = insert_with_conflict_handling(target, counter).values(
            bucket=bucket, subject_hash=subject_hash, window_start=start, count=1,
        )
        return statement.on_conflict_do_update(
            index_elements=[counter.c.bucket, counter.c.subject_hash, counter.c.window_start],
            set_={"count": counter.c.count + 1},
        ).returning(counter.c.count)

    if session is not None:
        count = (await session.execute(statement_for(session))).scalar_one()
    else:
        async with request.app.state.sessionmaker.begin() as own_session:
            count = (await own_session.execute(statement_for(own_session))).scalar_one()
    return count, math.ceil(start + seconds - now)


async def rate_limit(
    request: Request,
    bucket: str,
    subject: str,
    maximum: int,
    seconds: int,
    *,
    session: AsyncSession | None = None,
) -> None:
    count, retry_after = await increment(request, bucket, subject, seconds, session=session)
    if count > maximum:
        raise ApiError(
            429,
            "RATE_LIMITED",
            "common.error.rate_limited",
            headers={"Retry-After": str(retry_after)},
        )


async def attempt_state(
    session: AsyncSession,
    settings: Settings,
    bucket: str,
    subject: str,
) -> AuthAttemptState:
    digest = auth_digest(settings, bucket, subject)
    statement = insert_with_conflict_handling(session, AuthAttemptState).values(
        bucket=bucket, subject_hash=digest,
    )
    statement = statement.on_conflict_do_update(
        index_elements=[AuthAttemptState.bucket, AuthAttemptState.subject_hash],
        set_={"subject_hash": digest},
    ).returning(AuthAttemptState)
    return (await session.scalars(statement)).one()


def fail_attempt(
    state: AuthAttemptState,
    now: int,
    *,
    threshold: int,
    window_seconds: int,
    initial_lock: int,
    lock_multiplier: int = 1,
    max_lock: int | None = None,
) -> None:
    state.failures = [when for when in state.failures if when > now - window_seconds] + [now]
    if len(state.failures) < threshold:
        return
    lock = initial_lock if max_lock is None else min(initial_lock, max_lock)
    if max_lock is not None and state.last_lock_at and state.last_lock_at > now - 86400:
        lock = min(state.last_lock_duration * lock_multiplier, max_lock)
    state.locked_until = now + lock
    state.last_lock_at = now
    state.last_lock_duration = lock
    state.failures = []
