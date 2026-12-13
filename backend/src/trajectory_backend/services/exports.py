from __future__ import annotations

import asyncio
import logging
import secrets
from datetime import timedelta
from pathlib import Path

from sqlalchemy import delete, or_, select, text, update
from sqlalchemy.exc import SQLAlchemyError

from ..auth_models import User
from ..db import set_database_owner
from ..document_files import document_path
from ..errors import ApiError, not_found
from ..models import new_id, utcnow
from ..storage_models import StorageExport, StorageExportLink
from .export_archive import ExportTooLarge, build
from .sessions import token_hash
from .storage import lock_owner
from .verification import as_utc

logger = logging.getLogger(__name__)
DOWNLOAD_PREFIX = "/api/v1/storage/export/download/"
LEASE_TIMEOUT = timedelta(minutes=5)


def failure(status: int, code: str) -> ApiError:
    return ApiError(status, code, "storage." + code.lower())


def export_path(settings, export_id: str) -> Path:
    return document_path(settings.storage_document_root, "exports", export_id, "zip")


async def create(session, settings, owner: str) -> StorageExport:
    await lock_owner(session, owner)
    now = utcnow()
    recent = (await session.scalars(select(StorageExport.created_at).where(
        StorageExport.user_id == owner, StorageExport.created_at > now - timedelta(hours=1),
    ).order_by(StorageExport.created_at).limit(settings.storage_export_rate_per_hour))).all()
    if len(recent) >= settings.storage_export_rate_per_hour:
        retry_after = int((as_utc(recent[0]) + timedelta(hours=1) - now).total_seconds()) + 1
        raise ApiError(429, "RATE_LIMITED", "common.error.rate_limited", headers={"Retry-After": str(retry_after)})
    job = StorageExport(id=new_id(), user_id=owner, status="queued", created_at=now,
                        expires_at=now + timedelta(hours=settings.storage_export_ttl_hours))
    session.add(job)
    await session.flush()
    return job


async def owned_job(session, owner: str, export_id: str) -> StorageExport:
    job = await session.scalar(select(StorageExport).where(
        StorageExport.id == export_id, StorageExport.user_id == owner,
    ))
    if not job:
        raise not_found("storage.not_found")
    if as_utc(job.expires_at) <= utcnow():
        raise failure(410, "EXPORT_EXPIRED")
    return job


async def issue_link(session, owner: str, export_id: str, verified_hash: str) -> dict:
    await lock_owner(session, owner)
    current_hash = await session.scalar(select(User.password_hash).where(
        User.id == owner, User.status == "active",
    ))
    if current_hash is None or not secrets.compare_digest(current_hash, verified_hash):
        raise failure(403, "REAUTH_REQUIRED")
    job = await owned_job(session, owner, export_id)
    if job.status != "ready":
        raise failure(409, "EXPORT_NOT_READY")
    now = utcnow()
    expires = now + timedelta(hours=24)
    job.expires_at = max(expires, as_utc(job.expires_at))
    token = secrets.token_urlsafe(32)
    await session.execute(update(StorageExportLink).where(
        StorageExportLink.export_id == export_id, StorageExportLink.user_id == owner,
        StorageExportLink.consumed_at.is_(None),
    ).values(consumed_at=now))
    session.add(StorageExportLink(token_hash=token_hash(token), export_id=export_id, user_id=owner, expires_at=expires))
    return {"download_url": DOWNLOAD_PREFIX + token, "expires_at": expires}


async def consume(session, settings, token: str):
    digest = token_hash(token)
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(text("SELECT set_config('trajectory.export_link_hash', :digest, true)"), {"digest": digest})
    link = await session.get(StorageExportLink, digest)
    if link is None:
        raise not_found("storage.not_found")
    await set_database_owner(session, link.user_id)
    await lock_owner(session, link.user_id)
    if await session.scalar(select(User.status).where(User.id == link.user_id)) != "active":
        raise not_found("storage.not_found")
    link = await session.get(StorageExportLink, digest, populate_existing=True)
    if link is None:
        raise not_found("storage.not_found")
    now = utcnow()
    if as_utc(link.expires_at) <= now:
        raise failure(410, "EXPORT_LINK_EXPIRED")
    if link.consumed_at is not None:
        raise failure(409, "EXPORT_LINK_USED")
    job = await owned_job(session, link.user_id, link.export_id)
    if job.status != "ready":
        raise failure(409, "EXPORT_NOT_READY")
    try:
        source = export_path(settings, job.id).open("rb")
    except FileNotFoundError:
        raise not_found("storage.not_found") from None
    try:
        result = await session.execute(update(StorageExportLink).where(
            StorageExportLink.token_hash == digest, StorageExportLink.user_id == link.user_id,
            StorageExportLink.consumed_at.is_(None), StorageExportLink.expires_at > now,
        ).values(consumed_at=now).returning(StorageExportLink.token_hash).execution_options(synchronize_session=False))
        if result.scalar_one_or_none() is None:
            raise failure(409, "EXPORT_LINK_USED")
        await session.commit()
    except BaseException:
        source.close()
        raise
    return source, job.size_bytes


async def claim(sessionmaker, owner: str):
    async with sessionmaker.begin() as session:
        await set_database_owner(session, owner)
        now = utcnow()
        available = or_(StorageExport.lease_until.is_(None), StorageExport.lease_until <= now)
        candidates = select(StorageExport.id).where(
            StorageExport.user_id == owner, StorageExport.status == "queued",
            StorageExport.expires_at > now, available,
        ).order_by(StorageExport.created_at, StorageExport.id).limit(1).scalar_subquery()
        lease = new_id()
        job_id = await session.scalar(update(StorageExport).where(
            StorageExport.id == candidates, available,
        ).values(lease_id=lease, lease_until=now + LEASE_TIMEOUT).returning(StorageExport.id))
        return (job_id, lease) if job_id else None


async def run_one(sessionmaker, settings, owner: str) -> None:
    claimed = await claim(sessionmaker, owner)
    if claimed is None:
        return
    job_id, lease = claimed
    target = export_path(settings, job_id)
    temp = target.with_suffix("." + lease + ".tmp")
    failure_code = None
    size = None
    try:
        target.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
        async with asyncio.timeout(90), sessionmaker.begin() as session:
            await set_database_owner(session, owner)
            plan = (await session.execute(select(User.plan).where(User.id == owner))).scalar_one()
            plan_limit = getattr(settings, "storage_export_max_bytes_" + plan)
            size = await build(session, settings, owner, temp, min(settings.storage_export_max_bytes, plan_limit))
    except ExportTooLarge:
        failure_code = "EXPORT_TOO_LARGE"
    except (OSError, ValueError, TimeoutError, SQLAlchemyError):
        failure_code = "EXPORT_FAILED"
        logger.warning("storage.export_failed")
    try:
        async with sessionmaker.begin() as session:
            await set_database_owner(session, owner)
            await lock_owner(session, owner)
            job = await session.scalar(select(StorageExport).where(
                StorageExport.id == job_id, StorageExport.user_id == owner, StorageExport.lease_id == lease,
            ).with_for_update())
            if (job is not None and job.status == "queued" and job.lease_until
                    and as_utc(job.lease_until) > utcnow() and as_utc(job.expires_at) > utcnow()):
                active = await session.scalar(select(User.status).where(User.id == owner)) == "active"
                if not active:
                    failure_code, size = "EXPORT_FAILED", None
                if failure_code is None:
                    temp.replace(target)
                job.status = "failed" if failure_code else "ready"
                job.failure_code = failure_code
                job.size_bytes = size
                job.completed_at = utcnow()
                job.lease_id = job.lease_until = None
    finally:
        temp.unlink(missing_ok=True)


async def expire_jobs(sessionmaker, settings, owner: str) -> None:
    async with sessionmaker.begin() as session:
        await set_database_owner(session, owner)
        now = utcnow()
        due = (await session.scalars(select(StorageExport.id).where(
            StorageExport.user_id == owner, StorageExport.expires_at <= now,
            StorageExport.status != "expired",
        ).limit(25))).all()
        if due:
            await lock_owner(session, owner)
        expired = (await session.scalars(select(StorageExport).where(
            StorageExport.user_id == owner, StorageExport.id.in_(due), StorageExport.expires_at <= now,
            StorageExport.status != "expired",
        ).with_for_update())).all() if due else ()
        for job in expired:
            export_path(settings, job.id).unlink(missing_ok=True)
            job.status = "expired"
        # Keep a short tombstone so status polls can distinguish expiry from an unknown ID.
        await session.execute(delete(StorageExport).where(
            StorageExport.user_id == owner, StorageExport.status == "expired",
            StorageExport.expires_at < now - timedelta(days=1),
        ))


async def maintain_exports(sessionmaker, settings) -> None:
    cursor = ""
    next_cleanup = utcnow()
    while True:
        try:
            if utcnow() >= next_cleanup:
                await asyncio.to_thread(expire_temporary_files, settings)
                next_cleanup = utcnow() + timedelta(minutes=5)
            async with sessionmaker() as session:
                owners = (await session.scalars(select(User.id).where(
                    User.id > cursor,
                ).order_by(User.id).limit(50))).all()
            for owner in owners:
                cursor = owner
                await expire_jobs(sessionmaker, settings, owner)
                await run_one(sessionmaker, settings, owner)
            if len(owners) < 50:
                cursor = ""
        except (OSError, SQLAlchemyError):
            logger.warning("storage.export_maintenance_failed")
        await asyncio.sleep(2)


def expire_temporary_files(settings) -> None:
    directory = settings.storage_document_root / "exports"
    cutoff = (utcnow() - LEASE_TIMEOUT).timestamp()
    for path in directory.glob("*.tmp"):
        try:
            if path.stat().st_mtime < cutoff:
                path.unlink(missing_ok=True)
        except FileNotFoundError:
            continue
