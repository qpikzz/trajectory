from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import User
from ..config import Settings
from ..deps import get_current_user_id, get_session, get_settings, require_csrf
from ..errors import not_found
from ..schemas import StrictModel
from ..services import wallet
from ..services.auth_rate import rate_limit


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/v1/wallet", tags=["wallet"], dependencies=[Depends(no_store)])
Session = Annotated[AsyncSession, Depends(get_session, scope="function")]
Owner = Annotated[str, Depends(get_current_user_id)]
Config = Annotated[Settings, Depends(get_settings)]


class PurchaseInput(StrictModel):
    item_id: UUID


async def current_user(session: AsyncSession, owner: str) -> User:
    user = await session.get(User, owner)
    if user is None:
        raise not_found("common.not_found")
    return user


@router.get("")
async def read_wallet(
    request: Request, session: Session, settings: Config, owner: Owner,
) -> dict:
    await rate_limit(request, "wallet.read", owner, settings.rate_wallet_read, 60)
    await wallet.reconcile(session, owner)
    return await wallet.balance_payload(session, owner)


@router.get("/transactions")
async def transactions(
    request: Request, session: Session, settings: Config, owner: Owner,
    cursor: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int | None, Query(ge=1)] = None,
) -> dict:
    await rate_limit(request, "wallet.read", owner, settings.rate_wallet_read, 60)
    return await wallet.transactions(session, settings, owner, cursor, limit)


@router.get("/catalog")
async def catalog(
    request: Request, session: Session, settings: Config, owner: Owner,
    item_type: Annotated[str | None, Query(alias="type", max_length=16)] = None,
    cursor: Annotated[str | None, Query(max_length=64)] = None,
    limit: Annotated[int | None, Query(ge=1)] = None,
) -> dict:
    await rate_limit(request, "wallet.read", owner, settings.rate_wallet_read, 60)
    user = await current_user(session, owner)
    return await wallet.catalog(session, settings, user, item_type, cursor, limit)


@router.get("/owned")
async def owned(
    request: Request, session: Session, settings: Config, owner: Owner,
) -> dict:
    await rate_limit(request, "wallet.read", owner, settings.rate_wallet_read, 60)
    return await wallet.owned_items(session, owner)


@router.post("/purchases", status_code=201, dependencies=[Depends(require_csrf)])
async def purchase(
    payload: PurchaseInput, request: Request, response: Response, session: Session,
    settings: Config, owner: Owner,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> dict:
    await rate_limit(request, "wallet.write", owner, settings.rate_wallet_write, 60)
    user = await current_user(session, owner)
    result = await wallet.purchase(session, settings, user, str(payload.item_id), idempotency_key)
    return result
