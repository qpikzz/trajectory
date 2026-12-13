import logging
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Request
from fastapi.responses import StreamingResponse
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..schemas import StrictModel
from ..services import exports
from ..services.accounts import verify_password
from ..services.auth_rate import rate_limit
from ..services.sessions import active_session

router = APIRouter(prefix="/api/v1/storage/export", tags=["storage"])


class Reauthenticate(StrictModel):
    current_password: str = Field(min_length=1, max_length=128, repr=False)


class SuppressDownloadAccess(logging.Filter):
    def filter(self, record):
        return not any(exports.DOWNLOAD_PREFIX in value for value in (record.msg, *record.args)
                       if isinstance(value, str))


@router.post("", status_code=202, dependencies=[Depends(require_csrf)])
async def create_export(
    owner: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    job = await exports.create(session, settings, owner)
    return {"export_id": job.id, "status": job.status}


@router.get("/{export_id}")
async def status(
    export_id: UUID, owner: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_session),
) -> dict:
    job = await exports.owned_job(session, owner, str(export_id))
    return {"export_id": job.id, "status": job.status, "size_bytes": job.size_bytes,
            "created_at": job.created_at, "expires_at": job.expires_at, "failure_code": job.failure_code}


@router.post("/{export_id}/download-link", dependencies=[Depends(require_csrf)])
async def link(
    export_id: UUID, payload: Reauthenticate, request: Request,
    session: AsyncSession = Depends(get_session), settings: Settings = Depends(get_settings),
) -> dict:
    _, user = await active_session(request, session, touch=False)
    await session.commit()
    await rate_limit(request, "storage.export.link", user.id, settings.rate_export_link, 60)
    valid = await run_in_threadpool(verify_password, request.app.state.password_hasher,
                                    user.password_hash, payload.current_password)
    if not valid:
        raise exports.failure(403, "REAUTH_REQUIRED")
    return await exports.issue_link(session, user.id, str(export_id), user.password_hash)


@router.get("/download/{token}")
async def download(
    token: str = Path(min_length=43, max_length=43, pattern=r"^[A-Za-z0-9_-]+$"),
    session: AsyncSession = Depends(get_session), settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    source, size = await exports.consume(session, settings, token)

    def stream():
        with source:
            while chunk := source.read(128 * 1024):
                yield chunk

    return StreamingResponse(stream(), media_type="application/zip", background=BackgroundTask(source.close), headers={
        "Content-Disposition": 'attachment; filename="trajectory-export.zip"',
        "Content-Length": str(size), "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    })
