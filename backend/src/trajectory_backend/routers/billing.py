from __future__ import annotations

import hmac
import secrets
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Request, Response
from pydantic import Field
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from ..auth_models import User
from ..auth_schemas import AuthRequest
from ..billing_models import AdminReauth, PlanChangeAudit
from ..config import Settings
from ..db import insert_with_conflict_handling
from ..deps import get_session, get_settings, require_csrf
from ..errors import ApiError, not_found
from ..models import utcnow
from ..services import billing, sessions, storage_quota, verification
from ..services.accounts import verify_password
from ..services.auth_rate import auth_digest, rate_limit, subject_ip
from ..services.storage import lock_owner

router = APIRouter(prefix="/api/v1", tags=["billing"])
ACTION = "change_plan"
PROOF_TTL = 600


@router.get("/billing/plans")
async def plans(request: Request, settings: Settings = Depends(get_settings)) -> dict:
    await rate_limit(request, "billing.public", subject_ip(request), settings.rate_billing_read, 60)
    return {
        "plans": [billing.plan_config(settings, plan).payload() for plan in billing.PLANS],
        "version": settings.plan_config_version,
        "payment_status": "payment_in_development",
    }


@router.get("/billing/me")
async def my_plan(
    request: Request,
    settings: Settings = Depends(get_settings),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "billing.me", user.id, settings.rate_billing_read, 60)
    limits = billing.plan_config(settings, user.plan)
    usage = await request.app.state.token_usage.summary_for(session, user, utcnow())
    storage = await storage_quota.quota(session, settings, user.id, user.plan)
    return {
        "plan": user.plan,
        "limits": limits.payload(),
        "effective_at": verification.as_utc(user.plan_changed_at or user.created_at),
        "usage": {
            "tokens_used": None if usage.key_source == "own" else usage.tokens_used,
            "tokens_limit": None if usage.key_source == "own" else usage.tokens_limit,
            "storage_used_bytes": storage["used_bytes"],
            "storage_limit_bytes": limits.storage_bytes,
            "extra_chats_used": await billing.extra_chats_used(session, user.id),
            "extra_chats_limit": limits.extra_chats,
        },
    }


class ReauthRequest(AuthRequest):
    current_password: str = Field(min_length=1, max_length=128, repr=False)
    second_factor_code: str | None = Field(default=None, pattern=r"^[0-9]{6}$", repr=False)
    action: Literal["change_plan"]


class ChangeRequest(AuthRequest):
    plan: str = Field(max_length=16)
    reason_code: str = Field(default="", max_length=32)


async def require_admin(request: Request, session: AsyncSession):
    current, user = await sessions.active_session(request, session, touch=False)
    if user.role != "admin" or user.email_verified_at is None:
        raise ApiError(403, "FORBIDDEN", "common.error.forbidden")
    return current, user


def reauth_error(status: int = 403) -> ApiError:
    return ApiError(status, "ADMIN_REAUTH_REQUIRED", "billing.reauthRequired")


@router.post("/admin/reauth", dependencies=[Depends(require_csrf)])
async def reauthenticate(
    payload: ReauthRequest, request: Request, response: Response, background: BackgroundTasks,
    settings: Settings = Depends(get_settings),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    current, user = await require_admin(request, session)
    await rate_limit(request, "admin.reauth", user.id, settings.rate_admin_reauth, 60)
    if not await run_in_threadpool(
        verify_password, request.app.state.password_hasher, user.password_hash, payload.current_password,
    ):
        raise reauth_error(400)
    now = utcnow()
    namespace = f"admin.{ACTION}.{current.id}"
    if payload.second_factor_code is None:
        code = verification.new_code()
        values = {
            "code_hmac": auth_digest(settings, namespace, code), "attempts": 0,
            "token_hash": None, "expires_at": now + timedelta(seconds=PROOF_TTL),
        }
        statement = insert_with_conflict_handling(session, AdminReauth).values(
            session_id=current.id, user_id=user.id, action=ACTION, **values,
        )
        await session.execute(statement.on_conflict_do_update(
            index_elements=[AdminReauth.session_id, AdminReauth.action], set_=values,
        ))
        job = verification.MailJob("admin_plan_code", user.email_normalized, {
            "code": code, "ttl_minutes": PROOF_TTL // 60,
        })
        background.add_task(verification.deliver, request.app.state.mail_sender, job)
        response.status_code = 202
        return {"status": "code_sent", "expires_in": PROOF_TTL}

    conditions = (
        AdminReauth.session_id == current.id, AdminReauth.user_id == user.id,
        AdminReauth.action == ACTION, AdminReauth.expires_at > now, AdminReauth.code_hmac.is_not(None),
    )
    stored = await session.scalar(update(AdminReauth).where(
        *conditions, AdminReauth.attempts < settings.auth_code_max_attempts,
    ).values(attempts=AdminReauth.attempts + 1).returning(AdminReauth.code_hmac))
    if not stored or not hmac.compare_digest(stored, auth_digest(settings, namespace, payload.second_factor_code)):
        await session.commit()  # Count incorrect codes even though the HTTP response is an error.
        raise reauth_error(400)
    token = secrets.token_urlsafe(32)
    await session.execute(update(AdminReauth).where(*conditions).values(
        code_hmac=None, token_hash=sessions.token_hash(token), expires_at=now + timedelta(seconds=PROOF_TTL),
    ))
    return {"reauth_token": token, "expires_in": PROOF_TTL}


@router.patch("/admin/users/{target_id}/plan", dependencies=[Depends(require_csrf)])
async def change_plan(
    target_id: str, payload: ChangeRequest, request: Request,
    proof: str | None = Header(default=None, alias="X-Reauth-Token"),
    settings: Settings = Depends(get_settings),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    current, actor = await require_admin(request, session)
    await rate_limit(request, "admin.plan", actor.id, settings.rate_admin_mutation, 60)
    if payload.plan not in billing.PLANS:
        raise ApiError(422, "PLAN_INVALID", "billing.invalidPlan")
    if payload.reason_code not in {"pilot", "support", "correction"}:
        raise ApiError(422, "ADMIN_REASON_REQUIRED", "billing.reasonRequired")
    digest = sessions.token_hash(proof)
    if not digest:
        raise reauth_error()
    consumed = await session.scalar(delete(AdminReauth).where(
        AdminReauth.session_id == current.id, AdminReauth.user_id == actor.id,
        AdminReauth.action == ACTION, AdminReauth.token_hash == digest, AdminReauth.expires_at > utcnow(),
    ).returning(AdminReauth.session_id))
    if not consumed:
        raise reauth_error()

    billing.plan_config(settings, payload.plan)
    # This row lock is shared with new chat, upload and export reservations.
    await lock_owner(session, target_id)
    row = (await session.execute(
        select(User.plan, User.plan_changed_at, User.created_at).where(User.id == target_id)
    )).one_or_none()
    if row is None:
        raise not_found()
    effective = verification.as_utc(row.plan_changed_at or row.created_at)
    if row.plan != payload.plan:
        effective = utcnow()
        await session.execute(update(User).where(User.id == target_id).values(
            plan=payload.plan, plan_changed_at=effective, updated_at=effective,
        ))
        session.add(PlanChangeAudit(
            actor_ref=auth_digest(settings, "plan.actor", actor.id),
            target_ref=auth_digest(settings, "plan.target", target_id),
            old_plan=row.plan, new_plan=payload.plan,
            reason_code=payload.reason_code, created_at=effective,
        ))
    return {"id": target_id, "old_plan": row.plan, "new_plan": payload.plan, "effective_at": effective}
