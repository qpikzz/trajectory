from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..onboarding_schemas import AnswerSaveRequest, ClarificationAnswerRequest, ClarificationRequest, GoalSuggestionsRequest
from ..services import onboarding as onboarding_service
from ..services import onboarding_llm
from ..services.auth_rate import rate_limit, subject_ip
from ..services.documents import lock_owner

router = APIRouter(prefix="/api/v1/onboarding", tags=["onboarding"])


async def limit_after_auth(
    request: Request, session: AsyncSession, user_id: str, bucket: str, maximum: int, seconds: int,
) -> None:
    # Session renewal may have taken SQLite's write lock. The rate counter
    # uses its own transaction so it survives a later validation failure.
    await session.commit()
    await rate_limit(request, bucket, user_id, maximum, seconds)


@router.get("/catalogs")
async def catalogs(
    request: Request,
    response: Response,
    if_none_match: str | None = Header(default=None, alias="If-None-Match"),
    session: AsyncSession = Depends(get_session, scope="function"),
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
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    state = await onboarding_service.get_state(session, user_id, settings)
    if state["status"] == "in_progress" and state["current_step"] == 9:
        state["pending_clarification"] = await onboarding_llm.pending_question(session, user_id, state["attempt"])
    return state


@router.put("/answers", dependencies=[Depends(require_csrf)])
async def save_answers(
    payload: AnswerSaveRequest,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await limit_after_auth(
        request,
        session,
        user_id,
        "onboarding.save.minute",
        settings.rate_onboarding_save,
        60,
    )
    await lock_owner(session, user_id)
    return await onboarding_service.save_answers(
        session, settings, user_id, payload.step, payload.data
    )


@router.post("/goal-suggestions", dependencies=[Depends(require_csrf)])
async def goal_suggestions(
    payload: GoalSuggestionsRequest, request: Request,
    user_id: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await limit_after_auth(request, session, user_id, "onboarding.llm.daily", settings.rate_llm_onboarding, 86400)
    return await onboarding_llm.goal_suggestions(session, onboarding_llm.OnboardingLLM(request.app.state, user_id), payload)


@router.post("/clarifications", dependencies=[Depends(require_csrf)])
async def clarifications(
    payload: ClarificationRequest, request: Request,
    user_id: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await limit_after_auth(request, session, user_id, "onboarding.llm.daily", settings.rate_llm_onboarding, 86400)
    return await onboarding_llm.clarification(session, onboarding_llm.OnboardingLLM(request.app.state, user_id), payload)


@router.post("/clarifications/answer", dependencies=[Depends(require_csrf)])
async def clarification_answer(
    payload: ClarificationAnswerRequest, request: Request,
    user_id: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await limit_after_auth(request, session, user_id, "onboarding.answer.minute", settings.rate_onboarding_save, 60)
    return await onboarding_llm.answer_question(session, onboarding_llm.OnboardingLLM(request.app.state, user_id), payload)


@router.post("/complete", dependencies=[Depends(require_csrf)])
async def complete(
    request: Request,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    return await onboarding_llm.finish(session, onboarding_llm.OnboardingLLM(request.app.state, user_id))


@router.post("/restart", dependencies=[Depends(require_csrf)])
async def restart(
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    await lock_owner(session, user_id)
    return await onboarding_service.restart(session, settings, user_id)


@router.get("/summary")
async def summary(
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    return await onboarding_service.summary(session, user_id)
