from __future__ import annotations

import asyncio
import logging
import secrets
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import SecretStr
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import Settings
from .db import create_engine, create_sessionmaker, init_models
from .errors import ApiError
from .llm_gateway import LLMGateway, ModelRegistry, OpenRouterProvider
from .llm_gateway.usage import TokenUsage
from .routers import achievements as achievements_router
from .routers import auth as auth_router
from .routers import billing as billing_router
from .routers import chats as chats_router
from .routers import curriculum as curriculum_router
from .routers import documents as documents_router
from .routers import exports as exports_router
from .routers import guide as guide_router
from .routers import knowledge as knowledge_router
from .routers import llm_keys as llm_keys_router
from .routers import notes as notes_router
from .routers import onboarding as onboarding_router
from .routers import privacy as privacy_router
from .routers import profile as profile_router
from .routers import schedule as schedule_router
from .routers import settings as settings_router
from .routers import stats as stats_router
from .routers import storage as storage_router
from .routers import system_files as system_files_router
from .routers import usage as usage_router
from .routers import wallet as wallet_router
from .routers import weekly_plan as weekly_plan_router
from .services.accounts import password_hasher
from .services.achievements import seed_achievements
from .services.documents import maintain_documents
from .services.exports import maintain_exports
from .services.mail import create_mail_sender
from .services.onboarding_seed import seed_onboarding
from .services.profile import seed_profile_catalogs
from .services.wallet import seed_shop_catalog
from .services.privacy_deletion import maintain_deletions
from .services.verification import maintain_auth

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    if not settings.auth_hmac_key.get_secret_value() and not settings.is_production:
        settings = settings.model_copy(update={"auth_hmac_key": SecretStr(secrets.token_urlsafe(48))})

    engine = create_engine(settings)
    sessionmaker = create_sessionmaker(engine)
    onboarding_provider = (
        OpenRouterProvider.from_settings(settings)
        if settings.openrouter_api_key.get_secret_value()
        else None
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        await init_models(engine)
        async with sessionmaker.begin() as session:
            await seed_onboarding(session)
            await seed_profile_catalogs(session)
            await seed_achievements(session, settings)
            await seed_shop_catalog(session, settings)
        maintenance = asyncio.create_task(maintain_documents(sessionmaker, settings.storage_document_root))
        auth_maintenance = asyncio.create_task(maintain_auth(sessionmaker, settings))
        export_maintenance = asyncio.create_task(maintain_exports(sessionmaker, settings))
        deletion_maintenance = asyncio.create_task(maintain_deletions(sessionmaker, settings))
        provider = None
        try:
            if settings.openrouter_api_key.get_secret_value():
                provider = OpenRouterProvider.from_settings(settings)
                application.state.llm_gateway = LLMGateway(provider, ModelRegistry(settings), application.state.token_usage)
            yield
        finally:
            if provider is not None:
                await provider.aclose()
            maintenance.cancel()
            auth_maintenance.cancel()
            export_maintenance.cancel()
            deletion_maintenance.cancel()
            for task in (maintenance, auth_maintenance, export_maintenance, deletion_maintenance):
                with suppress(asyncio.CancelledError):
                    await task
            if onboarding_provider is not None:
                await onboarding_provider.aclose()
            await engine.dispose()

    app = FastAPI(title="trajectory API", lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker
    app.state.token_usage = TokenUsage(sessionmaker, settings)
    app.state.onboarding_llm_gateway = LLMGateway(onboarding_provider, ModelRegistry(settings)) if onboarding_provider else None
    app.state.password_hasher = password_hasher(settings)
    app.state.dummy_password_hash = app.state.password_hasher.hash(secrets.token_urlsafe(32))
    app.state.mail_sender = create_mail_sender(settings, sessionmaker)
    if settings.is_production and settings.mail_provider == "mailpit":
        logger.warning("mail.mailpit_in_production")

    if settings.allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.allowed_origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Content-Type", "X-CSRF-Token", "X-Reauth-Token", "If-Match", "X-Document-Size"],
        )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    @app.exception_handler(ApiError)
    async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=exc.payload(), headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        fields: dict[str, str] = {}
        for error in exc.errors():
            location = ".".join(
                str(part) for part in error.get("loc", ()) if part not in {"body", "query", "path"}
            )
            fields[location or "body"] = "common.error.validation"
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "common.error.validation",
                    "fields": fields,
                }
            },
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_error_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        if exc.status_code == 404:
            code, message = "NOT_FOUND", "common.error.not_found"
        elif exc.status_code == 401:
            code, message = "UNAUTHENTICATED", "common.error.unauthenticated"
        elif exc.status_code == 403:
            code, message = "FORBIDDEN", "common.error.forbidden"
        else:
            code, message = "INTERNAL_ERROR", "common.error.internal"
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": code, "message": message, "fields": None}},
        )

    app.include_router(auth_router.router)
    app.include_router(billing_router.router)
    app.include_router(settings_router.router)
    app.include_router(storage_router.router)
    app.include_router(system_files_router.router)
    app.include_router(documents_router.router)
    app.include_router(exports_router.router)
    app.include_router(achievements_router.router)
    app.include_router(guide_router.router)
    app.include_router(knowledge_router.router)
    app.include_router(llm_keys_router.router)
    app.include_router(notes_router.router)
    app.include_router(chats_router.router)
    app.include_router(curriculum_router.router)
    app.include_router(onboarding_router.router)
    app.include_router(privacy_router.router)
    app.include_router(profile_router.router)
    app.include_router(profile_router.public_router)
    app.include_router(schedule_router.router)
    app.include_router(stats_router.router)
    app.include_router(weekly_plan_router.router)
    app.include_router(usage_router.router)
    app.include_router(wallet_router.router)
    return app


logging.getLogger("uvicorn.access").addFilter(exports_router.SuppressDownloadAccess())
app = create_app()
