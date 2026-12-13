from __future__ import annotations

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..errors import not_found
from ..models import new_id
from ..schemas import StrictModel
from ..services import weekly_plan as service
from ..services.auth_rate import rate_limit
from ..services.documents import lock_owner
from ..services.system_files import sync_plan_file
from ..weekly_plan_model import WeeklyPlan

router = APIRouter(prefix="/api/v1/plan", tags=["plan"])
Session = Annotated[AsyncSession, Depends(get_session, scope="function")]
Config = Annotated[Settings, Depends(get_settings)]
Match = Annotated[str | None, Header(alias="If-Match")]


class GenerateWeek(StrictModel):
    horizon: Literal["week"]
    start: date = Field(alias="from")
    end: date = Field(alias="to")
    base_version: int | None = Field(default=None, ge=0, strict=True)


async def prepare(request: Request, session: Session, owner: str, action: str, limit: int) -> None:
    await rate_limit(request, "plan." + action, owner, limit, 60)
    if action != "read":
        await lock_owner(session, owner)


async def find_week(session: Session, owner: str, start: date) -> WeeklyPlan | None:
    return await session.scalar(select(WeeklyPlan).where(WeeklyPlan.user_id == owner, WeeklyPlan.week_start == start))


async def find_proposal(session: Session, owner: str, proposal_id: UUID) -> WeeklyPlan:
    row = await session.scalar(select(WeeklyPlan).where(WeeklyPlan.user_id == owner, WeeklyPlan.proposal_id == str(proposal_id)))
    if row is None or row.proposal is None:
        raise not_found()
    return row


def summary(row: WeeklyPlan | None, timezone: str) -> dict:
    snapshot = row.confirmed if row and row.confirmed else {}
    return {
        "plan_id": row.id if snapshot else None, "version": row.version if row else 0,
        "timezone": timezone, "horizon": "week", "tasks": [], "rest_windows": [], "warnings": [],
        "unscheduled_tasks": [], "week_budgets": [], "milestones": [],
        **snapshot, "proposal_id": row.proposal_id if row else None,
    }


def proposal_view(row: WeeklyPlan, response: Response) -> dict:
    token = f'"{row.proposal_id}"'
    response.headers["ETag"] = token
    old = row.confirmed["tasks"] if row.confirmed else []
    proposed = row.proposal["tasks"]
    previous_by_id = {task["id"]: task for task in old}
    proposed_by_id = {task["id"]: task for task in proposed}
    return {
        "proposal_id": row.proposal_id, "etag": token, "status": "proposed", "base_plan_version": row.version,
        "diff": {
            "add": [task for task in proposed if task["id"] not in previous_by_id],
            "update": [task for task in proposed if task["id"] in previous_by_id and previous_by_id[task["id"]] != task],
            "remove": [task["id"] for task in old if task["id"] not in proposed_by_id],
        },
        **row.proposal,
    }


def check_version(row: WeeklyPlan, if_match: str | None) -> None:
    if if_match != f'"{row.proposal_id}"':
        raise service.plan_error(409, "PLAN_VERSION_CONFLICT")


@router.get("")
async def get_week(
    request: Request, session: Session, settings: Config, start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")], view: Literal["week"] = "week", owner: str = Depends(get_current_user_id),
) -> dict:
    service.week_end(start, end)
    await prepare(request, session, owner, "read", settings.rate_plan_read)
    return summary(await find_week(session, owner, start), settings.schedule_timezone)


@router.post("/generate", status_code=202, dependencies=[Depends(require_csrf)])
async def generate(
    request: Request, response: Response, payload: GenerateWeek, session: Session, settings: Config,
    owner: str = Depends(get_current_user_id),
) -> dict:
    service.week_end(payload.start, payload.end)
    await prepare(request, session, owner, "generate", settings.rate_plan_generate)
    row = await find_week(session, owner, payload.start)
    if payload.base_version is not None and payload.base_version != (row.version if row else 0):
        raise service.plan_error(409, "PLAN_VERSION_CONFLICT")
    snapshot = await service.build_snapshot(session, settings, owner, payload.start)
    if row is None:
        row = WeeklyPlan(user_id=owner, week_start=payload.start, version=0)
        session.add(row)
    row.proposal_id, row.proposal = new_id(), snapshot
    await session.flush()
    return proposal_view(row, response)


@router.get("/proposals/{proposal_id}")
async def read_proposal(
    request: Request, response: Response, proposal_id: UUID, session: Session, settings: Config,
    owner: str = Depends(get_current_user_id),
) -> dict:
    await prepare(request, session, owner, "read", settings.rate_plan_read)
    return proposal_view(await find_proposal(session, owner, proposal_id), response)


@router.post("/proposals/{proposal_id}/confirm", dependencies=[Depends(require_csrf)])
async def confirm(
    request: Request, proposal_id: UUID, session: Session, settings: Config,
    if_match: Match = None, owner: str = Depends(get_current_user_id),
) -> dict:
    await prepare(request, session, owner, "write", settings.rate_plan_write)
    row = await find_proposal(session, owner, proposal_id)
    check_version(row, if_match)
    current = await service.build_snapshot(session, settings, owner, row.week_start)
    if current != row.proposal:
        raise service.plan_error(409, "PLAN_VERSION_CONFLICT")
    row.confirmed = current
    row.version += 1
    row.proposal_id = row.proposal = None
    await sync_plan_file(session, owner, settings.app_default_locale, row)
    return summary(row, settings.schedule_timezone)


@router.post("/proposals/{proposal_id}/reject", status_code=204, dependencies=[Depends(require_csrf)])
async def reject(
    request: Request, proposal_id: UUID, session: Session, settings: Config,
    if_match: Match = None, owner: str = Depends(get_current_user_id),
) -> None:
    await prepare(request, session, owner, "write", settings.rate_plan_write)
    row = await find_proposal(session, owner, proposal_id)
    check_version(row, if_match)
    row.proposal_id = row.proposal = None
    if row.confirmed is None:
        await session.delete(row)
