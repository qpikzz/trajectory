from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_current_user_id, get_session
from ..errors import not_found
from ..mentor_locale import request_locale
from ..services import system_files
from ..storage_models import SystemFile

router = APIRouter(prefix="/api/v1/storage/system", tags=["storage"])


def metadata(row: SystemFile) -> dict:
    return {"id": row.id, "file_name": row.file_name, "kind": row.kind, "locale": row.locale,
            "name_key": system_files.NAME_KEYS[row.kind], "version": row.version, "updated_at": row.updated_at}


async def request_files(request: Request, session: AsyncSession, owner: str) -> list[SystemFile]:
    return await system_files.list_files(session, owner, request_locale(request.headers.get("Accept-Language", "")))


@router.get("")
async def list_system_files(
    request: Request, owner: str = Depends(get_current_user_id), session: AsyncSession = Depends(get_session),
) -> dict:
    return {"files": [metadata(row) for row in await request_files(request, session, owner)]}


async def owned_file(request: Request, session: AsyncSession, owner: str, file_id: UUID) -> SystemFile:
    match = next((row for row in await request_files(request, session, owner) if row.id == str(file_id)), None)
    if match is None:
        raise not_found("storage.not_found")
    return match


@router.get("/{file_id}")
async def read_system_file(
    file_id: UUID, request: Request, owner: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> dict:
    row = await owned_file(request, session, owner, file_id)
    return {**metadata(row), "content": row.content}


@router.get("/{file_id}/download")
async def download_system_file(
    file_id: UUID, request: Request, owner: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> Response:
    row = await owned_file(request, session, owner, file_id)
    return Response(row.content, media_type="text/markdown", headers={
        "Content-Disposition": f'attachment; filename="{row.file_name}"',
        "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
    })
