from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..schemas import NodeCreate, NodeUpdate
from ..services import storage as storage_service
from ..services.documents import lock_owner

router = APIRouter(prefix="/api/v1/storage", tags=["storage"])


@router.get("/tree")
async def get_tree(
    parent_id: UUID | None = Query(default=None),
    include_system: bool = Query(default=True),
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict:
    return await storage_service.list_tree(
        session,
        settings,
        user_id,
        str(parent_id) if parent_id else None,
        include_system,
    )


@router.post("/nodes", status_code=201, dependencies=[Depends(require_csrf)])
async def create_node(
    payload: NodeCreate,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session),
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
    session: AsyncSession = Depends(get_session),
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
    session: AsyncSession = Depends(get_session),
) -> dict:
    await lock_owner(session, user_id)
    result = await storage_service.delete_node(session, user_id, str(node_id))
    await session.commit()
    return result
