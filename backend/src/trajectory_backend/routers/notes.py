from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..schemas import NoteCreate, NoteUpdate, ResolveRequest
from ..services import notes as notes_service

router = APIRouter(prefix="/api/v1/notes", tags=["notes"])


@router.get("")
async def list_notes(
    parent_id: UUID | None = Query(default=None),
    cursor: str | None = Query(default=None),
    limit: int | None = Query(default=None, ge=1),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await notes_service.list_notes(
        session,
        settings,
        user_id,
        str(parent_id) if parent_id else None,
        cursor,
        limit,
    )


@router.get("/search")
async def search_notes(
    q: str = Query(min_length=1),
    limit: int | None = Query(default=None, ge=1),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await notes_service.search(session, settings, user_id, q, limit)


@router.post("", status_code=201, dependencies=[Depends(require_csrf)])
async def create_note(
    payload: NoteCreate,
    response: Response,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    result = await notes_service.create_note(
        session,
        settings,
        user_id,
        payload.title,
        payload.markdown,
        str(payload.parent_id) if payload.parent_id else None,
    )
    response.headers["ETag"] = result["etag"]
    return result


@router.get("/{note_id}")
async def get_note(
    note_id: UUID,
    response: Response,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    result = await notes_service.get_note(session, user_id, str(note_id))
    response.headers["ETag"] = result["etag"]
    return result


@router.put("/{note_id}", dependencies=[Depends(require_csrf)])
async def update_note(
    note_id: UUID,
    payload: NoteUpdate,
    response: Response,
    if_match: str | None = Header(default=None, alias="If-Match"),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    result = await notes_service.update_note(
        session,
        settings,
        user_id,
        str(note_id),
        payload.model_dump(exclude_unset=True),
        if_match,
    )
    response.headers["ETag"] = result["etag"]
    return result


@router.delete("/{note_id}", status_code=202, dependencies=[Depends(require_csrf)])
async def delete_note(
    note_id: UUID,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    return await notes_service.delete_note(session, user_id, str(note_id))


@router.post("/{note_id}/links/resolve", dependencies=[Depends(require_csrf)])
async def resolve_links(
    note_id: UUID,
    payload: ResolveRequest,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    references = [item.model_dump() for item in payload.references]
    return await notes_service.resolve_links(
        session, settings, user_id, str(note_id), references
    )


@router.get("/{note_id}/backlinks")
async def get_backlinks(
    note_id: UUID,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    return await notes_service.backlinks(session, user_id, str(note_id))


@router.get("/{note_id}/versions")
async def get_versions(
    note_id: UUID,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await notes_service.versions(session, settings, user_id, str(note_id))


@router.post("/{note_id}/versions/{version}/restore", dependencies=[Depends(require_csrf)])
async def restore_version(
    note_id: UUID,
    version: int,
    response: Response,
    if_match: str | None = Header(default=None, alias="If-Match"),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    result = await notes_service.restore_version(
        session, settings, user_id, str(note_id), version, if_match
    )
    response.headers["ETag"] = result["etag"]
    return result
