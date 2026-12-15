from __future__ import annotations

import time
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..schemas import StrictModel
from ..services import stats
from ..services.auth_rate import rate_limit


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/v1/stats", tags=["stats"], dependencies=[Depends(no_store)])
Session = Annotated[AsyncSession, Depends(get_session, scope="function")]
Owner = Annotated[str, Depends(get_current_user_id)]
Config = Annotated[Settings, Depends(get_settings)]
Period = Literal["week", "month", "all_time"]


class RestReport(StrictModel):
    kept: bool


async def throttle(request: Request, settings: Settings, owner: str) -> None:
    await rate_limit(request, "stats.read", owner, settings.rate_stats_read, 60)


@router.get("/summary")
async def summary(
    request: Request, response: Response, session: Session, settings: Config, owner: Owner,
    period: Period = "week",
) -> dict:
    started = time.perf_counter()
    await throttle(request, settings, owner)
    payload = await stats.summary(session, settings, owner, period)
    stats.enforce_budget(started, payload, settings)
    return payload


@router.get("/mastery")
async def mastery(
    request: Request, session: Session, settings: Config, owner: Owner,
    period: Period | None = None, subject_id: Annotated[str | None, Query(max_length=64)] = None,
    cursor: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int | None, Query(ge=1)] = None,
) -> dict:
    started = time.perf_counter()
    await throttle(request, settings, owner)
    payload = await stats.mastery(session, settings, owner, period, subject_id, cursor, limit)
    stats.enforce_budget(started, payload, settings)
    return payload


@router.get("/plan-actual")
async def plan_actual(
    request: Request, session: Session, settings: Config, owner: Owner,
    start: Annotated[date, Query(alias="from")], end: Annotated[date, Query(alias="to")],
) -> dict:
    started = time.perf_counter()
    await throttle(request, settings, owner)
    payload = await stats.plan_actual(session, settings, owner, start, end)
    stats.enforce_budget(started, payload, settings)
    return payload


@router.get("/activity")
async def activity(
    request: Request, session: Session, settings: Config, owner: Owner,
    weeks: Annotated[int | None, Query(ge=1)] = None,
) -> dict:
    started = time.perf_counter()
    await throttle(request, settings, owner)
    payload = await stats.activity(session, settings, owner, weeks)
    stats.enforce_budget(started, payload, settings)
    return payload


@router.get("/check-trend")
async def check_trend(
    request: Request, session: Session, settings: Config, owner: Owner,
    period: Period = "week", subject_id: Annotated[str | None, Query(max_length=64)] = None,
) -> dict:
    started = time.perf_counter()
    await throttle(request, settings, owner)
    payload = await stats.check_trend(session, settings, owner, period, subject_id)
    stats.enforce_budget(started, payload, settings)
    return payload


@router.get("/note-graph")
async def note_graph(
    request: Request, session: Session, settings: Config, owner: Owner,
    root_id: Annotated[str | None, Query(max_length=64)] = None,
    node_limit: Annotated[int | None, Query(ge=1)] = None,
    edge_limit: Annotated[int | None, Query(ge=1)] = None,
) -> dict:
    started = time.perf_counter()
    await throttle(request, settings, owner)
    payload = await stats.note_graph(session, settings, owner, root_id, node_limit, edge_limit)
    stats.enforce_budget(started, payload, settings)
    return payload


@router.put("/rest-reports/{plan_task_id}", dependencies=[Depends(require_csrf)])
async def put_rest_report(
    plan_task_id: str, payload: RestReport, request: Request, response: Response,
    session: Session, settings: Config, owner: Owner,
    if_match: Annotated[str | None, Header(alias="If-Match")] = None,
) -> dict:
    await rate_limit(request, "stats.write", owner, settings.rate_stats_read, 60)
    result = await stats.put_rest_report(session, owner, plan_task_id, payload.kept, if_match)
    version = result.pop("version")
    response.headers["ETag"] = f'"{version}"'
    return result
