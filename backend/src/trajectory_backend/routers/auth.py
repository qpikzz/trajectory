from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, Response

from ..config import Settings
from ..deps import get_settings

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


@router.get("/csrf")
def issue_csrf(
    response: Response,
    settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    token = secrets.token_urlsafe(32)
    response.set_cookie(
        settings.csrf_cookie_name,
        token,
        secure=settings.is_production,
        samesite="lax",
        path="/",
    )
    return {"csrf_token": token}
