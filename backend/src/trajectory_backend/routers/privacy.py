from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from ..auth_schemas import AuthRequest
from ..config import Settings
from ..deps import get_session, get_settings, require_csrf
from ..models import utcnow
from ..services import legal_documents, privacy_deletion, sessions, verification
from ..services.auth_rate import rate_limit, subject_ip
from ..services.auth_validation import auth_error

router = APIRouter(prefix="/api/v1/privacy", tags=["privacy"])


class DeletionRequest(AuthRequest):
    current_password: str = Field(max_length=128, repr=False)
    second_factor_code: str | None = Field(default=None, pattern=r"^[0-9]{6}$", repr=False)
    challenge_id: str | None = Field(default=None, min_length=1, max_length=128, repr=False)
    confirm: bool


class DeletionStepUp(AuthRequest):
    current_password: str = Field(max_length=128, repr=False)


class DeletionCancelRequest(AuthRequest):
    cancel_token: str = Field(min_length=1, max_length=256, repr=False)


@router.get("/documents/{document_type}")
async def document(
    document_type: str, locale: Literal["ru", "en", "zh"], version: str | None = None,
    config: Settings = Depends(get_settings),
) -> dict:
    if document_type not in legal_documents.DOCUMENT_TYPES:
        raise auth_error(404, "DOCUMENT_VERSION_NOT_FOUND")
    selected = version or legal_documents.current_version(config, document_type)
    result = await run_in_threadpool(
        legal_documents.published_document, config.privacy_documents_dir, document_type, selected, locale,
    )
    if result is None:
        raise auth_error(404, "DOCUMENT_VERSION_NOT_FOUND")
    return result


@router.get("/deletion")
async def read_deletion(
    request: Request,
    session: AsyncSession = Depends(get_session),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "privacy.read", user.id, config.rate_privacy_read, 60)
    job = await privacy_deletion.latest_job(session, user.id)
    return privacy_deletion.job_payload(job, config, utcnow())


@router.post("/deletion/step-up", status_code=202, dependencies=[Depends(require_csrf)])
async def deletion_step_up(
    payload: DeletionStepUp,
    request: Request,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    privacy_deletion.ensure_retention_configured(config)
    await rate_limit(request, "account.delete", user.id, config.rate_account_delete, 3600)
    challenge, mail = await privacy_deletion.start_step_up(
        session, config, user, payload.current_password, request.app.state.password_hasher,
    )
    background_tasks.add_task(verification.deliver, request.app.state.mail_sender, mail)
    return {
        "challenge_id": challenge,
        "expires_in": verification.ttl_seconds(config, verification.DELETION),
    }


@router.post("/deletion", status_code=202, dependencies=[Depends(require_csrf)])
async def request_deletion(
    payload: DeletionRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    current, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "account.delete", user.id, config.rate_account_delete, 3600)
    result, mail = await privacy_deletion.request_deletion(
        session, config, user, payload.current_password, payload.second_factor_code,
        payload.challenge_id, payload.confirm, request.app.state.password_hasher,
        current_session_id=current.id,
    )
    if mail is not None:
        background_tasks.add_task(verification.deliver, request.app.state.mail_sender, mail)
    return result


@router.delete("/deletion", dependencies=[Depends(require_csrf)])
async def cancel_deletion(
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "privacy.write", user.id, config.rate_privacy_write, 60)
    return await privacy_deletion.cancel_for_user(session, user.id)


@router.post("/deletion/cancel")
async def cancel_deletion_by_token(
    payload: DeletionCancelRequest,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    if config.session_cookie_name in request.cookies:
        require_csrf(request)
    await rate_limit(request, "deletion.cancel.ip", subject_ip(request), config.rate_deletion_cancel, 3600)
    digest = privacy_deletion.token_hash(payload.cancel_token)
    await rate_limit(request, "deletion.cancel.token", digest, config.rate_deletion_cancel_token, 3600)
    return await privacy_deletion.cancel_by_token(session, config, payload.cancel_token)
