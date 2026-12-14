from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import Field
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from ..auth_models import User
from ..auth_schemas import AuthRequest
from ..config import Settings
from ..deps import get_session, get_settings, require_csrf
from ..models import utcnow
from ..services import consents, privacy_deletion, sessions, verification
from ..services.auth_rate import rate_limit, subject_ip
from ..services.auth_validation import auth_error
from ..settings_models import ConsentDecision

router = APIRouter(prefix="/api/v1/privacy", tags=["privacy"])
Scope = Literal["openrouter", "claude"]
ACCEPTABLE = Literal["pd_processing", "terms_acceptance", "ai_provider_processing", "cross_border_transfer"]


class ConsentAcceptance(AuthRequest):
    consent_type: ACCEPTABLE
    scope: Scope | None = None
    document_version: str = Field(min_length=1, max_length=32)
    accepted: bool


class DeletionRequest(AuthRequest):
    current_password: str = Field(max_length=128, repr=False)
    second_factor_code: str | None = Field(default=None, pattern=r"^[0-9]{6}$", repr=False)
    challenge_id: str | None = Field(default=None, min_length=1, max_length=128, repr=False)
    confirm: bool


class DeletionStepUp(AuthRequest):
    current_password: str = Field(max_length=128, repr=False)


class DeletionCancelRequest(AuthRequest):
    cancel_token: str = Field(min_length=1, max_length=256, repr=False)


def require_scope(kind: str, scope: str | None) -> str:
    if (kind == "cross_border_transfer") != (scope is not None):
        raise auth_error(422, "VALIDATION_ERROR")
    return scope or ""


@router.get("/documents/{document_type}")
async def document(
    document_type: str, locale: Literal["ru", "en", "zh"], version: str | None = None,
    scope: Scope | None = None, config: Settings = Depends(get_settings),
) -> dict:
    if document_type not in consents.DOCUMENT_TYPES:
        raise auth_error(404, "DOCUMENT_VERSION_NOT_FOUND")
    normalized_scope = require_scope(document_type, scope)
    selected = version or consents.current_version(config, document_type, normalized_scope)
    result = await run_in_threadpool(
        consents.published_document, config.privacy_documents_dir, document_type, normalized_scope, selected, locale,
    )
    if result is None:
        raise auth_error(404, "DOCUMENT_VERSION_NOT_FOUND")
    return result


@router.get("/consents")
async def read_consents(
    request: Request,
    session: AsyncSession = Depends(get_session),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "privacy.read", user.id, config.rate_privacy_read, 60)
    records = [row.payload(config) for row in await consents.consent_history(session, user.id)]
    required = [
        {"consent_type": kind, "document_version": consents.current_version(config, kind)}
        for kind in ("pd_processing", "terms_acceptance")
        if not any(row["consent_type"] == kind and row["is_current"] for row in records)
    ]
    return {"consents": records, "required": required}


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


async def lock_consent_owner(session: AsyncSession, user_id: str) -> None:
    users = User.__table__
    await session.execute(update(users).where(users.c.id == user_id).values(updated_at=users.c.updated_at))


@router.post("/consents", status_code=201, dependencies=[Depends(require_csrf)])
async def accept_consent(
    payload: ConsentAcceptance,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "privacy.write", user.id, config.rate_privacy_write, 60)
    if not payload.accepted:
        raise auth_error(422, "CONSENT_REQUIRED")
    kind = payload.consent_type
    scope = require_scope(kind, payload.scope)
    version = consents.current_version(config, kind, scope)
    if version != payload.document_version:
        raise auth_error(409, "CONSENT_VERSION_OUTDATED")
    document_type = "terms" if kind == "terms_acceptance" else kind
    for locale in ("ru", "en", "zh"):
        if await run_in_threadpool(
            consents.published_document, config.privacy_documents_dir, document_type, scope, version, locale,
        ):
            break
    else:
        raise auth_error(422, "CONSENT_REQUIRED")

    await lock_consent_owner(session, user.id)
    previous = next((
        row for row in reversed(await consents.consent_history(session, user.id))
        if (row.consent_type, row.scope, row.document_version) == (kind, scope, version)
        and row.withdrawn_at is None
    ), None)
    if previous:
        return previous.payload(config)
    decision = ConsentDecision(
        user_id=user.id, consent_type=kind, scope=scope, document_version=version, accepted=True, created_at=utcnow(),
    )
    session.add(decision)
    await session.flush()
    return consents.ConsentPeriod(decision.event_id, kind, scope, version, decision.created_at, "settings").payload(config)


@router.delete("/consents/{consent_type}", dependencies=[Depends(require_csrf)])
async def withdraw_consent(
    consent_type: str,
    request: Request,
    scope: Scope | None = None,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "privacy.write", user.id, config.rate_privacy_write, 60)
    await lock_consent_owner(session, user.id)
    history = await consents.consent_history(session, user.id)
    if consent_type == "public_profile_sharing":
        active = [row for row in history
                  if row.consent_type == consent_type and row.withdrawn_at is None]
        if not active:
            raise auth_error(404, "NOT_FOUND")
        from ..services import profile as profile_service
        now = await profile_service.revoke_share_link(session, user)
        return {"consent_type": consent_type, "scope": None, "withdrawn_at": now.isoformat()}
    normalized_scope = require_scope(consent_type, scope)
    active = [row for row in history
              if row.consent_type == consent_type and row.scope == normalized_scope and row.withdrawn_at is None]
    if not active:
        raise auth_error(404, "NOT_FOUND")
    if consent_type not in consents.REVOCABLE_TYPES:
        raise auth_error(409, "CONSENT_NOT_REVOCABLE")
    now = utcnow()
    session.add_all(ConsentDecision(
        user_id=user.id, consent_type=consent_type, scope=normalized_scope,
        document_version=row.document_version, accepted=False, created_at=now,
    ) for row in active)
    return {"consent_type": consent_type, "scope": scope, "withdrawn_at": now.isoformat()}
