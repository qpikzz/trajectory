from sqlalchemy import func, select

from ..auth_models import User
from ..document_models import DocumentReservation, StoredDocument
from ..errors import ApiError
from ..models import StorageNode, utcnow
from .billing import plan_config


async def quota(session, settings, user_id: str, plan: str) -> dict:
    limit = plan_config(settings, plan).storage_bytes
    used = await session.scalar(
        select(func.coalesce(func.sum(StoredDocument.size_bytes), 0))
        .join(StorageNode, (StorageNode.id == StoredDocument.node_id) & (StorageNode.user_id == user_id))
        .where(StoredDocument.user_id == user_id, StorageNode.deleted_at.is_(None))
    )
    reserved = await session.scalar(
        select(func.coalesce(func.sum(DocumentReservation.size_bytes), 0))
        .where(DocumentReservation.user_id == user_id, DocumentReservation.expires_at > utcnow())
    )
    # PostgreSQL SUM(bigint) returns Decimal, which serializes as a JSON string.
    used, reserved = int(used), int(reserved)
    return {
        "plan": plan, "limit_bytes": limit, "used_bytes": used, "reserved_bytes": reserved,
        "upload_allowed": used + reserved < limit,
    }


async def current_quota(session, settings, user_id: str) -> dict:
    plan = (await session.execute(select(User.plan).where(User.id == user_id))).scalar_one()
    return await quota(session, settings, user_id, plan)


async def require_writable(session, settings, user_id: str) -> None:
    current = await current_quota(session, settings, user_id)
    if current["used_bytes"] > current["limit_bytes"]:
        raise ApiError(409, "STORAGE_READ_ONLY", "storage.quota_read_only")
