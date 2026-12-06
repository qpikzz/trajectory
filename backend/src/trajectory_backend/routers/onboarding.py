from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..onboarding_schemas import AnswerSaveRequest
from ..services import onboarding as onboarding_service
from ..services.auth_rate import rate_limit, subject_ip

router = APIRouter(prefix="/api/v1/onboarding", tags=["onboarding"])


@router.get("/catalogs")
async def catalogs(
    request: Request,
    response: Response,
    if_none_match: str | None = Header(default=None, alias="If-None-Match"),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    await rate_limit(
        request, "onboarding.catalogs.minute", subject_ip(request), 60, 60
    )
    payload = await onboarding_service.catalogs(session)
    etag = onboarding_service.catalog_etag(payload)
    headers = {"ETag": etag, "Cache-Control": "public, max-age=3600"}
    if if_none_match is not None and if_none_match.strip() == etag:
        return Response(status_code=304, headers=headers)
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "public, max-age=3600"
    return payload


@router.get("/state")
async def get_state(
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await onboarding_service.get_state(session, user_id, settings)


@router.put("/answers", dependencies=[Depends(require_csrf)])
async def save_answers(
    payload: AnswerSaveRequest,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    await rate_limit(
        request,
        "onboarding.save.minute",
        user_id,
        settings.rate_onboarding_save,
        60,
    )
    return await onboarding_service.save_answers(
        session, settings, user_id, payload.step, payload.data
    )


@router.post("/complete", dependencies=[Depends(require_csrf)])
async def complete(
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await onboarding_service.complete(session, settings, user_id)


@router.post("/restart", dependencies=[Depends(require_csrf)])
async def restart(
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await onboarding_service.restart(session, settings, user_id)


@router.get("/summary")
async def summary(
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> dict:
    return await onboarding_service.summary(session, user_id)
