from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from starlette.concurrency import run_in_threadpool
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_schemas import AuthRequest
from ..config import Settings
from ..db import insert_with_conflict_handling
from ..deps import get_session, get_settings, require_csrf
from ..models import utcnow
from ..services import accounts, email_change, onboarding, sessions, verification
from ..services.auth_rate import rate_limit, subject_ip
from ..services.auth_validation import auth_error, normalize_email
from ..services.mail import mask_email
from ..services.verification import as_utc
from ..settings_models import UserSettings

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])
DEFAULTS = {"theme": "system", "locale": "ru", "timezone": "Europe/Moscow"}


class SettingsPatch(AuthRequest):
    theme: Literal["system", "light", "dark"] | None = None
    locale: Literal["ru", "en", "zh"] | None = None
    timezone: str | None = Field(default=None, max_length=64)
    tone: str | None = None
    study_time: str | None = None


async def settings_payload(session: AsyncSession, user) -> dict:
    settings = await session.get(UserSettings, user.id)
    interface = {name: getattr(settings, name) for name in DEFAULTS} if settings else DEFAULTS
    return {
        **interface, **await onboarding.get_user_preferences(session, user.id),
        "updated_at": as_utc(settings.updated_at if settings else user.created_at).isoformat(),
    }


@router.get("/me")
async def read_settings(
    request: Request,
    session: AsyncSession = Depends(get_session),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "settings.read", user.id, config.rate_settings_read, 60)
    return await settings_payload(session, user)


@router.patch("/me", dependencies=[Depends(require_csrf)])
async def patch_settings(
    payload: SettingsPatch,
    request: Request,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "settings.write", user.id, config.rate_settings_write, 60)
    values = payload.model_dump(exclude_unset=True)
    if not values or None in values.values():
        raise auth_error(422, "SETTING_INVALID")
    if "timezone" in values:
        try:
            ZoneInfo(values["timezone"])
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise auth_error(422, "SETTING_INVALID") from exc

    now = utcnow()
    interface = {name: values[name] for name in DEFAULTS if name in values}
    preferences = {name: values[name] for name in ("tone", "study_time") if name in values}
    statement = insert_with_conflict_handling(session, UserSettings).values(
        **(DEFAULTS | interface), user_id=user.id, updated_at=now,
    )
    await session.execute(statement.on_conflict_do_update(
        index_elements=[UserSettings.user_id], set_={**interface, "updated_at": now},
    ))
    if preferences:
        await onboarding.update_user_preferences(session, user.id, preferences)
    return await settings_payload(session, user)


class EmailChangeStart(AuthRequest):
    new_email: str = Field(max_length=254)
    current_password: str = Field(max_length=128, repr=False)


class EmailChangeConfirm(AuthRequest):
    change_id: str = Field(min_length=1, max_length=128, repr=False)
    old_email_code: str = Field(pattern=r"^[0-9]{6}$", repr=False)
    new_email_code: str = Field(pattern=r"^[0-9]{6}$", repr=False)


@router.post("/email-change", status_code=202, dependencies=[Depends(require_csrf)])
async def start_email_change(
    payload: EmailChangeStart,
    request: Request,
    tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    _, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "email.change.start", user.id, config.rate_email_change, 3600)
    valid = await run_in_threadpool(
        accounts.verify_password, request.app.state.password_hasher, user.password_hash, payload.current_password,
    )
    if not valid:
        raise auth_error(400, "INVALID_CREDENTIALS")
    if user.email_verified_at is None:
        raise auth_error(409, "EMAIL_CHANGE_REQUIRES_VERIFIED_EMAIL")
    new_email = normalize_email(payload.new_email)
    if new_email == user.email_normalized:
        raise auth_error(422, "EMAIL_INVALID")

    change_id, mail = await email_change.start(session, config, user, new_email)
    for job in mail:
        tasks.add_task(verification.deliver, request.app.state.mail_sender, job)
    return {"change_id": change_id, "expires_in": email_change.TTL}


@router.post("/email-change/confirm", dependencies=[Depends(require_csrf)])
async def confirm_email_change(
    payload: EmailChangeConfirm,
    request: Request,
    tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_session, scope="function"),
    config: Settings = Depends(get_settings),
) -> dict:
    current, user = await sessions.active_session(request, session, touch=False)
    await rate_limit(request, "code.verify.ip.hour", subject_ip(request), config.rate_code_verify, 3600)
    email, mail = await email_change.confirm(
        session, config, user.id, current.id, payload.change_id, payload.old_email_code, payload.new_email_code,
    )
    for job in mail:
        tasks.add_task(verification.deliver, request.app.state.mail_sender, job)
    return {"status": "email_changed", "email_masked": mask_email(email)}
