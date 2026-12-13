from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..mentor_locale import request_locale
from ..schemas import NodeCreate, NodeUpdate
from ..services import storage as storage_service

router = APIRouter(prefix="/api/v1/storage", tags=["storage"])


@router.get("/search")
async def search_storage(
    response: Response,
    q: str = Query(default="", max_length=180),
    parent_id: UUID | None = Query(default=None),
    kind: Literal["folder", "note", "document"] | None = Query(default=None),
    status: Literal["uploaded", "scanning", "parsing", "ready", "failed", "quarantined"] | None = Query(default=None),
    sort: Literal["name", "kind", "created_at", "status"] = Query(default="name"),
    order: Literal["asc", "desc"] = Query(default="asc"),
    cursor: UUID | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return await storage_service.search_nodes(
        session, user_id, q.strip(), str(parent_id) if parent_id else None,
        kind, status, sort, order == "desc", str(cursor) if cursor else None, limit,
    )


@router.get("/tree")
async def get_tree(
    request: Request,
    parent_id: UUID | None = Query(default=None),
    include_system: bool = Query(default=True),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await storage_service.list_tree(
        session,
        settings,
        user_id,
        str(parent_id) if parent_id else None,
        include_system,
        request_locale(request.headers.get("Accept-Language", "")),
    )


@router.post("/nodes", status_code=201, dependencies=[Depends(require_csrf)])
async def create_node(
    payload: NodeCreate,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await storage_service.create_folder(
        session,
        settings,
        user_id,
        payload.name,
        str(payload.parent_id) if payload.parent_id else None,
    )


@router.patch("/nodes/{node_id}", dependencies=[Depends(require_csrf)])
async def update_node(
    node_id: UUID,
    payload: NodeUpdate,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await storage_service.update_node(
        session,
        settings,
        user_id,
        str(node_id),
        payload.model_dump(exclude_unset=True),
    )


@router.delete("/nodes/{node_id}", status_code=202, dependencies=[Depends(require_csrf)])
async def delete_node(
    node_id: UUID,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> dict:
    result = await storage_service.delete_node(session, user_id, str(node_id))
    await session.commit()
    return result
