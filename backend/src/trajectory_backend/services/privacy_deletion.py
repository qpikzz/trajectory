from __future__ import annotations

import asyncio
import hashlib
import logging
import secrets
from datetime import datetime, timedelta

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from ..config import Settings
from ..db import Base, set_database_owner
from ..deletion_models import DeletionCancelToken, DeletionJob, DeletionReceipt
from ..document_files import document_path
from ..document_models import StoredDocument
from ..errors import ApiError, not_found, validation_error
from ..models import new_id, utcnow
from ..storage_models import StorageExport
from . import accounts, verification
from .verification import as_utc
from . import exports as exports_service

logger = logging.getLogger(__name__)
WORKER_DELAY_SECONDS = 30
WORKER_INTERVAL_SECONDS = 10
EXCLUDED_TABLES = {"users", "deletion_receipt"}


def ensure_retention_configured(settings: Settings) -> None:
    if settings.is_production and not settings.privacy_retention_configured:
        raise ApiError(
            503, "DELETION_CONFIGURATION_REQUIRED", "privacy.deletion.configuration_required",
        )


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def cancel_link(settings: Settings, token: str) -> str:
    base = settings.app_public_url.rstrip("/")
    return f"{base}/settings/delete?cancel_token={token}"


def job_payload(job: DeletionJob | None, settings: Settings, now: datetime) -> dict:
    if job is None:
        return {"status": "none", "requested_at": None, "execute_after": None, "cancelable": False}
    cancelable = job.status == "scheduled" and as_utc(job.execute_after) > now
    return {
        "status": job.status,
        "requested_at": as_utc(job.requested_at).isoformat(),
        "execute_after": as_utc(job.execute_after).isoformat(),
        "cancelable": cancelable,
    }


async def latest_job(session: AsyncSession, owner: str) -> DeletionJob | None:
    return await session.scalar(
        select(DeletionJob).where(DeletionJob.user_id == owner).order_by(
            DeletionJob.requested_at.desc(), DeletionJob.id.desc(),
        ).limit(1)
    )


def requires_second_factor(user, settings: Settings) -> bool:
    return user.role == "admin" or (
        settings.auth_2fa_enabled and not accounts.is_password_only_account(user)
    )


async def start_step_up(
    session: AsyncSession, settings: Settings, user, current_password: str,
    password_hasher,
) -> tuple[str, verification.MailJob]:
    valid = await asyncio.to_thread(
        accounts.verify_password, password_hasher, user.password_hash, current_password,
    )
    if not valid:
        raise ApiError(403, "DELETION_REAUTH_REQUIRED", "privacy.deletion.reauth_required")
    return await verification.start_deletion_challenge(session, settings, user)


async def request_deletion(
    session: AsyncSession,
    settings: Settings,
    user,
    current_password: str,
    second_factor_code: str | None,
    challenge_id: str | None,
    confirm: bool,
    password_hasher,
    current_session_id: str | None = None,
) -> tuple[dict, verification.MailJob | None]:
    ensure_retention_configured(settings)
    if confirm is not True:
        raise validation_error("privacy.deletion.confirm_required")
    valid = await asyncio.to_thread(
        accounts.verify_password, password_hasher, user.password_hash, current_password,
    )
    if not valid:
        raise ApiError(403, "DELETION_REAUTH_REQUIRED", "privacy.deletion.reauth_required")

    if requires_second_factor(user, settings):
        if not challenge_id or not second_factor_code:
            raise ApiError(403, "DELETION_REAUTH_REQUIRED", "privacy.deletion.reauth_required")
        await session.commit()
        owner = await verification.verify_code(
            session, settings, verification.DELETION, challenge_id, second_factor_code,
        )
        if owner != user.id:
            await session.rollback()
            raise ApiError(403, "DELETION_REAUTH_REQUIRED", "privacy.deletion.reauth_required")

    existing = await session.scalar(
        select(DeletionJob).where(
            DeletionJob.user_id == user.id, DeletionJob.status.in_(("scheduled", "running")),
        )
    )
    if existing is not None:
        if existing.status == "running":
            raise ApiError(409, "DELETION_ALREADY_RUNNING", "privacy.deletion.already_running")
        # Idempotent repeat: return the same scheduled job without another email.
        return {
            "deletion_id": existing.id,
            "status": "scheduled",
            "execute_after": as_utc(existing.execute_after).isoformat(),
            "cancel_token_delivery": "email",
        }, None

    now = utcnow()
    execute_after = now + timedelta(hours=settings.privacy_deletion_delay_hours)
    job = DeletionJob(
        id=new_id(), user_id=user.id, requested_at=now, execute_after=execute_after,
        status="scheduled", step_state={}, failure_code=None,
    )
    session.add(job)
    await session.flush()
    token = secrets.token_urlsafe(32)
    session.add(DeletionCancelToken(
        token_hash=token_hash(token), deletion_job_id=job.id,
        expires_at=execute_after + timedelta(hours=settings.privacy_cancel_token_ttl_hours),
    ))
    await session.flush()

    from . import trusted_devices
    from ..auth_models import ServerSession
    query = update(ServerSession).where(
        ServerSession.user_id == user.id, ServerSession.revoked_at.is_(None),
    )
    if current_session_id:
        query = query.where(ServerSession.id != current_session_id)
    await session.execute(query.values(revoked_at=now))
    await trusted_devices.revoke_all(session, user.id)
    await session.commit()
    mail = verification.MailJob(
        "deletion_scheduled", user.email_normalized,
        {"link": cancel_link(settings, token), "delay_hours": settings.privacy_deletion_delay_hours},
        "security",
    )
    return {
        "deletion_id": job.id,
        "status": "scheduled",
        "execute_after": execute_after.isoformat(),
        "cancel_token_delivery": "email",
    }, mail


async def cancel_for_user(session: AsyncSession, owner: str, now: datetime | None = None) -> dict:
    now = now or utcnow()
    job = await session.scalar(
        select(DeletionJob).where(DeletionJob.user_id == owner).order_by(
            DeletionJob.requested_at.desc(), DeletionJob.id.desc(),
        ).limit(1).with_for_update()
    )
    if job is None:
        raise not_found()
    if job.status == "running":
        raise ApiError(409, "DELETION_ALREADY_RUNNING", "privacy.deletion.already_running")
    if job.status != "scheduled":
        raise not_found()
    job.status = "cancelled"
    job.cancelled_at = now
    await session.execute(update(DeletionCancelToken).where(
        DeletionCancelToken.deletion_job_id == job.id,
    ).values(consumed_at=now))
    await session.commit()
    return {"status": "cancelled"}


async def cancel_by_token(
    session: AsyncSession, settings: Settings, token: str, now: datetime | None = None,
) -> dict:
    now = now or utcnow()
    digest = token_hash(token)
    row = await session.get(DeletionCancelToken, digest)
    if row is None:
        raise ApiError(400, "DELETION_CANCEL_EXPIRED", "privacy.deletion.cancel_expired")
    job = await session.get(DeletionJob, row.deletion_job_id)
    if job is None:
        raise ApiError(400, "DELETION_CANCEL_EXPIRED", "privacy.deletion.cancel_expired")
    if job.status == "running":
        raise ApiError(409, "DELETION_ALREADY_RUNNING", "privacy.deletion.already_running")
    if row.consumed_at is not None or as_utc(row.expires_at) <= now or job.status != "scheduled":
        raise ApiError(400, "DELETION_CANCEL_EXPIRED", "privacy.deletion.cancel_expired")
    row.consumed_at = now
    job.status = "cancelled"
    job.cancelled_at = now
    await session.execute(update(DeletionCancelToken).where(
        DeletionCancelToken.deletion_job_id == job.id,
        DeletionCancelToken.token_hash != digest,
        DeletionCancelToken.consumed_at.is_(None),
    ).values(consumed_at=now))
    await session.commit()
    return {"status": "cancelled"}


def delete_user_files(settings: Settings, document_ids: list[str], export_ids: list[str]) -> None:
    for document_id in document_ids:
        document_path(settings.storage_document_root, "objects", document_id, "bin").unlink(missing_ok=True)
        for suffix in ("json", "phase"):
            document_path(settings.storage_document_root, "results", document_id, suffix).unlink(missing_ok=True)
    for export_id in export_ids:
        exports_service.export_path(settings, export_id).unlink(missing_ok=True)


def owner_tables() -> list:
    tables = []
    for table in reversed(Base.metadata.sorted_tables):
        if "user_id" in table.c and table.name not in EXCLUDED_TABLES and table.name != "deletion_job":
            tables.append(table)
    return tables


def schema_walk_tables() -> list:
    return [
        table for table in Base.metadata.sorted_tables
        if "user_id" in table.c and table.name != "deletion_receipt"
    ]


async def schema_walk(session: AsyncSession, user_id: str) -> dict[str, int]:
    residual: dict[str, int] = {}
    for table in schema_walk_tables():
        count = await session.scalar(
            select(func.count()).select_from(table).where(table.c.user_id == user_id)
        )
        if count:
            residual[table.name] = int(count)
    return residual


async def _delete_owned_rows(session: AsyncSession, settings: Settings, user_id: str) -> None:
    await set_database_owner(session, user_id)
    for table in owner_tables():
        await session.execute(delete(table).where(table.c.user_id == user_id))


async def _finish_job(
    sessionmaker, settings: Settings, job_id: str, user_id: str, requested_at: datetime,
) -> None:
    async with sessionmaker.begin() as session:
        await set_database_owner(session, user_id)
        await session.execute(delete(DeletionCancelToken).where(
            DeletionCancelToken.deletion_job_id == job_id,
        ))
        await session.flush()
        await session.execute(delete(DeletionJob).where(
            DeletionJob.id == job_id, DeletionJob.user_id == user_id,
        ))
        await session.execute(delete(Base.metadata.tables["users"]).where(
            Base.metadata.tables["users"].c.id == user_id,
        ))
        await session.flush()
        residual = await schema_walk(session, user_id)
        if residual:
            raise RuntimeError("deletion schema walk found residual rows")
        existing = await session.get(DeletionReceipt, job_id)
        if existing is None:
            session.add(DeletionReceipt(
                event_id=job_id, requested_at=requested_at, completed_at=utcnow(),
                result_code="DELETED", retention_policy_version=settings.retention_policy_version,
            ))


async def execute_job(sessionmaker, settings: Settings, job_id: str, user_id: str) -> None:
    async with sessionmaker() as session:
        await set_database_owner(session, user_id)
        job = await session.scalar(
            select(DeletionJob).where(DeletionJob.id == job_id, DeletionJob.user_id == user_id)
        )
        if job is None:
            return
        requested_at = job.requested_at
        if job.status == "scheduled":
            claimed = await session.execute(update(DeletionJob).where(
                DeletionJob.id == job_id, DeletionJob.status == "scheduled",
            ).values(status="running", failure_code=None).returning(DeletionJob.id))
            if claimed.scalar_one_or_none() is None:
                return
            state = dict(job.step_state or {})
            state["attempts"] = int(state.get("attempts", 0)) + 1
            job.step_state = state
            await session.commit()
        elif job.status == "running" and job.failure_code is not None:
            state = dict(job.step_state or {})
            attempts = int(state.get("attempts", 0))
            if attempts >= settings.privacy_deletion_max_attempts:
                return
            state["attempts"] = attempts + 1
            job.step_state = state
            job.failure_code = None
            await session.commit()
        else:
            return

        try:
            async with sessionmaker() as doc_session:
                await set_database_owner(doc_session, user_id)
                document_ids = list((await doc_session.scalars(
                    select(StoredDocument.id).where(StoredDocument.user_id == user_id)
                )).all())
                export_ids = list((await doc_session.scalars(
                    select(StorageExport.id).where(StorageExport.user_id == user_id)
                )).all())
            await asyncio.to_thread(delete_user_files, settings, document_ids, export_ids)
            async with sessionmaker.begin() as delete_session:
                await _delete_owned_rows(delete_session, settings, user_id)
            await _finish_job(sessionmaker, settings, job_id, user_id, requested_at)
        except Exception as exc:
            logger.warning(
                "privacy.deletion_failed",
                extra={"deletion_job_id": job_id, "error": type(exc).__name__},
            )
            async with sessionmaker.begin() as fail_session:
                await set_database_owner(fail_session, user_id)
                failed = await fail_session.scalar(
                    select(DeletionJob).where(DeletionJob.id == job_id, DeletionJob.user_id == user_id)
                )
                if failed is not None and failed.completed_at is None:
                    failed.failure_code = "DELETION_STEP_FAILED"
                    state = dict(failed.step_state or {})
                    state.setdefault("attempts", 0)
                    failed.step_state = state


async def process_due_deletions(
    sessionmaker, settings: Settings, *, now: datetime | None = None,
) -> int:
    now = now or utcnow()
    if settings.is_production and not settings.privacy_retention_configured:
        logger.warning("privacy.deletion_configuration_missing")
        return 0
    processed = 0
    cursor = ""
    while True:
        async with sessionmaker() as session:
            owners = (await session.scalars(
                select(Base.metadata.tables["users"].c.id).where(
                    Base.metadata.tables["users"].c.id > cursor,
                ).order_by(Base.metadata.tables["users"].c.id).limit(100)
            )).all()
            if not owners:
                break
            cursor = owners[-1]
        for owner in owners:
            async with sessionmaker() as session:
                await set_database_owner(session, owner)
                job = await session.scalar(
                    select(DeletionJob).where(
                        DeletionJob.user_id == owner,
                        or_(
                            (DeletionJob.status == "scheduled") & (DeletionJob.execute_after <= now),
                            (DeletionJob.status == "running") & DeletionJob.failure_code.is_not(None),
                        ),
                    ).order_by(DeletionJob.execute_after).limit(1)
                )
                job_id = job.id if job is not None else None
            if job_id is not None:
                await execute_job(sessionmaker, settings, job_id, owner)
                processed += 1
        if len(owners) < 100:
            break
    return processed


async def maintain_deletions(sessionmaker: async_sessionmaker[AsyncSession], settings: Settings) -> None:
    await asyncio.sleep(WORKER_DELAY_SECONDS)
    while True:
        try:
            await process_due_deletions(sessionmaker, settings)
        except Exception:
            logger.warning("privacy.deletion_maintenance_failed")
        await asyncio.sleep(WORKER_INTERVAL_SECONDS)
