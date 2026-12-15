from __future__ import annotations

import asyncio
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse
from pydantic import StrictBool, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import UploadFile

from ..config import Settings
from ..deps import get_session, get_settings, require_csrf
from ..document_files import FORMATS, GENERIC_MIME, copy_upload, document_path
from ..errors import ApiError, not_found, validation_error
from ..schemas import DocumentUpload, StrictModel
from ..services import documents
from ..services.auth_rate import rate_limit
from ..services.sessions import active_session

router = APIRouter(prefix="/api/v1/storage", tags=["storage"])
FORM_OVERHEAD = 16 * 1024


class DocumentIndexing(StrictModel):
    indexed: StrictBool


@router.post("/documents", status_code=202, dependencies=[Depends(require_csrf)])
async def upload(
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    _, user = await active_session(request, session, touch=False)
    if request.headers.get("content-type", "").split(";", 1)[0].lower() != "multipart/form-data":
        raise validation_error()
    size_header = request.headers.get("x-document-size")
    length_header = request.headers.get("content-length")
    if length_header is None or not length_header.isascii() or not length_header.isdecimal():
        raise ApiError(411, "LENGTH_REQUIRED", "storage.length_required")
    # Cap header digits before conversion to avoid unbounded integers.
    if len(length_header) > 12:
        raise ApiError(413, "FILE_TOO_LARGE", "storage.file_too_large")
    length = int(length_header)
    if size_header is None or not size_header.isascii() or not size_header.isdecimal() or len(size_header) > 12:
        raise validation_error()
    size = int(size_header)
    if size > settings.storage_max_file_bytes or length > size + FORM_OVERHEAD:
        raise ApiError(413, "FILE_TOO_LARGE", "storage.file_too_large")
    if size <= 0 or length <= size:
        raise validation_error()

    await rate_limit(request, "storage.upload.minute", user.id, settings.rate_storage_upload, 60)
    sessionmaker = request.app.state.sessionmaker
    document_id = await documents.reserve(sessionmaker, settings, user, size)
    root = settings.storage_document_root
    saved = False
    try:
        try:
            async with asyncio.timeout(60), request.form(max_files=1, max_fields=3, max_part_size=8192) as form:
                file = form.get("file")
                if not isinstance(file, UploadFile) or not file.filename or file.size != size:
                    raise validation_error()
                fields = dict(form)
                if len(form.multi_items()) != len(fields):
                    raise validation_error()
                del fields["file"]
                try:
                    payload = DocumentUpload.model_validate(fields)
                except ValidationError:
                    raise validation_error() from None
                extension = Path(file.filename).suffix[1:].lower()
                mime = (file.content_type or "").lower().split(";", 1)[0]
                if extension not in FORMATS or (mime not in FORMATS[extension] and mime not in GENERIC_MIME):
                    raise ApiError(415, "FILE_TYPE_FORBIDDEN", "storage.file_type_forbidden")
                media_type = {
                    "pdf": "application/pdf",
                    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "md": "text/markdown",
                }[extension]
                try:
                    checksum = await asyncio.to_thread(copy_upload, file.file, root, document_id, size)
                except ValueError:
                    raise validation_error() from None
        except TimeoutError:
            raise ApiError(408, "UPLOAD_TIMEOUT", "storage.upload_timeout") from None

        document = await documents.create_document(
            sessionmaker, settings, user.id, document_id, file.filename,
            str(payload.parent_id) if payload.parent_id else None,
            payload.document_type, extension, media_type, checksum,
        )
        saved = True
        return {
            "document_id": document.id, "node_id": document.node_id,
            "status": document.status, "size_bytes": document.size_bytes,
        }
    finally:
        if not saved and await documents.release(sessionmaker, user.id, document_id):
            await asyncio.to_thread(documents.forget_files, root, document_id, original=True)


@router.get("/documents/{document_id}")
async def metadata(document_id: UUID, request: Request, session: AsyncSession = Depends(get_session, scope="function")) -> dict:
    _, user = await active_session(request, session)
    document, node = await documents.owned_document(session, user.id, str(document_id))
    return {
        "id": document.id, "node_id": node.id, "name": node.display_name,
        "document_type": document.document_type, "size_bytes": document.size_bytes,
        "status": document.status, "indexed": document.indexed, "failure_code": document.failure_code,
        "created_at": document.created_at, "updated_at": document.updated_at,
    }


@router.patch("/documents/{document_id}/indexing", dependencies=[Depends(require_csrf)])
async def indexing(
    document_id: UUID, payload: DocumentIndexing, request: Request,
    session: AsyncSession = Depends(get_session), settings: Settings = Depends(get_settings),
) -> dict:
    _, user = await active_session(request, session, touch=False)
    await session.commit()
    await rate_limit(request, "storage.indexing", user.id, settings.rate_storage_index, 60)
    return await documents.set_indexing(
        session, settings, user.id, str(document_id), payload.indexed,
        getattr(request.app.state, "llm_gateway", None),
    )


@router.get("/documents/{document_id}/chunks")
async def chunks(
    document_id: UUID, request: Request,
    after: int = Query(default=-1, ge=-1), limit: int = Query(default=30, ge=1, le=100),
    session: AsyncSession = Depends(get_session),
) -> dict:
    _, user = await active_session(request, session)
    return await documents.chunk_source(session, user.id, str(document_id), after, limit)


@router.get("/documents/{document_id}/download")
async def download(
    document_id: UUID,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    _, user = await active_session(request, session)
    document, node = await documents.owned_document(session, user.id, str(document_id))
    if document.status == "quarantined":
        raise ApiError(409, "DOCUMENT_QUARANTINED", "storage.document_quarantined")
    if document.status != "ready":
        raise ApiError(409, "DOCUMENT_NOT_READY", "storage.document_not_ready")
    path = document_path(settings.storage_document_root, "objects", document.id, "bin")
    if not path.is_file():
        raise not_found("storage.not_found")
    return FileResponse(
        path, media_type=document.media_type, filename=node.display_name,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.get("/quota")
async def get_quota(
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    settings: Settings = Depends(get_settings),
) -> dict:
    _, user = await active_session(request, session)
    return await documents.quota(session, settings, user.id, user.plan)
