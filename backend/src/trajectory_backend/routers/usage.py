from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_current_user_id, get_session
from ..llm_gateway.usage import UsageSummary
from ..services.auth_rate import rate_limit

router = APIRouter(prefix="/api/v1/llm", tags=["llm"])


@router.get("/usage")
async def usage(
    request: Request,
    user_id: str = Depends(get_current_user_id),
    session: AsyncSession = Depends(get_session, scope="function"),
) -> UsageSummary:
    await session.commit()  # Release a possible session last-seen write before independent transactions.
    await rate_limit(request, "llm.usage.read", user_id, request.app.state.settings.rate_llm_usage_read, 60)
    return await request.app.state.token_usage.summary(user_id)
