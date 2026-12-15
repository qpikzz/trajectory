from __future__ import annotations

import json
import logging
import smtplib
import string
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from email.message import EmailMessage
from email.utils import format_datetime, formataddr, make_msgid
from functools import lru_cache
from html import escape
from importlib.resources import files
from typing import Literal, Protocol

from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.concurrency import run_in_threadpool

from ..config import Settings
from ..mail_models import EmailDeliveryLog
from ..models import utcnow

logger = logging.getLogger(__name__)
MAIL_QUOTA_LOCK_NAMESPACE = 0x4D41494C

MAIL_LOCALES = ("ru", "en", "zh")
MAIL_TEMPLATES = (
    "verify_email",
    "login_code",
    "admin_plan_code",
    "password_reset_code",
    "password_changed",
    "registration_attempt",
    "email_change_code",
    "email_changed",
    "deletion_code",
    "deletion_scheduled",
)
DeliveryPriority = Literal["transactional", "security"]
DeliveryStatus = Literal["sent", "deferred", "failed"]
PayloadValue = str | int


class MailError(RuntimeError):
    """Base error for mail configuration and template failures."""


class MailConfigurationError(MailError):
    pass


class MailTemplateError(MailError):
    pass


@dataclass(frozen=True)
class DeliveryResult:
    status: DeliveryStatus
    template: str
    recipient_masked: str
    day: date


@dataclass(frozen=True)
class RenderedEmail:
    subject: str
    text: str
    html: str


class MailTransport(Protocol):
    def send(self, message: EmailMessage) -> None: ...


class SMTPTransport:
    def __init__(
        self,
        *,
        host: str,
        port: int,
        username: str = "",
        password: str = "",
        starttls: bool = False,
        use_ssl: bool = False,
        timeout: float = 15.0,
    ) -> None:
        self.host = host
        self.port = port
        self.username = username
        self.password = password
        self.starttls = starttls
        self.use_ssl = use_ssl
        self.timeout = timeout

    def send(self, message: EmailMessage) -> None:
        if not self.host:
            raise MailConfigurationError("SMTP host is not configured")
        client_class = smtplib.SMTP_SSL if self.use_ssl else smtplib.SMTP
        accepted = False
        try:
            with client_class(self.host, self.port, timeout=self.timeout) as client:
                client.ehlo()
                if self.starttls and not self.use_ssl:
                    client.starttls()
                    client.ehlo()
                if self.username:
                    client.login(self.username, self.password)
                client.send_message(message)
                accepted = True
        except OSError:
            # A failed QUIT does not change successful acceptance of the message.
            if not accepted:
                raise


def build_transport(settings: Settings) -> MailTransport:
    if settings.mail_provider == "mailpit":
        return SMTPTransport(
            host=settings.mail_smtp_host,
            port=settings.mail_smtp_port,
            starttls=False,
            use_ssl=False,
            timeout=settings.mail_smtp_timeout_seconds,
        )
    return SMTPTransport(
        host=settings.mail_smtp_host,
        port=settings.mail_smtp_port,
        username=settings.mail_smtp_username,
        password=settings.mail_smtp_password.get_secret_value(),
        starttls=settings.mail_smtp_starttls,
        use_ssl=settings.mail_smtp_ssl,
        timeout=settings.mail_smtp_timeout_seconds,
    )


@lru_cache(maxsize=None)
def load_catalog(locale: str) -> dict[str, dict[str, str]]:
    path = files("trajectory_backend").joinpath("locales", locale, "emails.json")
    catalog = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(catalog, dict):
        raise MailTemplateError(f"mail catalog for {locale} must be an object")
    if set(catalog) != set(MAIL_TEMPLATES):
        raise MailTemplateError(f"mail catalog for {locale} has an unexpected template set")
    for template, entry in catalog.items():
        if not isinstance(entry, dict) or set(entry) != {"subject", "text", "html"}:
            raise MailTemplateError(f"mail template {template}/{locale} is incomplete")
        if not all(isinstance(value, str) and value for value in entry.values()):
            raise MailTemplateError(f"mail template {template}/{locale} must use non-empty strings")
    return catalog


def resolve_locale(settings: Settings, locale: str | None) -> str:
    if locale in MAIL_LOCALES:
        return locale
    if locale:
        logger.warning("mail.locale_invalid", extra={"mail_locale": locale})
    return settings.app_default_locale


def mask_email(email: str) -> str:
    local, separator, domain = email.partition("@")
    if not separator or not local or not domain:
        return "***"
    suffix = f".{domain.rsplit('.', 1)[-1]}" if "." in domain else ""
    return f"{local[0]}***@{domain[0]}***{suffix}"


def render_email(
    template: str,
    locale: str,
    payload: Mapping[str, PayloadValue],
) -> RenderedEmail:
    if template not in MAIL_TEMPLATES:
        raise MailTemplateError("unknown mail template")
    catalog = load_catalog(locale)
    entry = catalog[template]
    values = {key: str(value) for key, value in payload.items()}
    html_values = {key: escape(value) for key, value in values.items()}
    try:
        return RenderedEmail(
            subject=string.Template(entry["subject"]).substitute(values),
            text=string.Template(entry["text"]).substitute(values),
            html=string.Template(entry["html"]).substitute(html_values),
        )
    except (KeyError, ValueError) as exc:
        raise MailTemplateError(f"mail template {template}/{locale} cannot be rendered") from exc


def _assert_header_safe(value: str) -> None:
    if "\r" in value or "\n" in value:
        raise MailConfigurationError("mail header contains a line break")


def build_message(settings: Settings, to: str, rendered: RenderedEmail) -> EmailMessage:
    for value in (to, settings.mail_from_email, settings.mail_from_name, rendered.subject):
        _assert_header_safe(value)
    message = EmailMessage()
    message["Subject"] = rendered.subject
    message["From"] = formataddr((settings.mail_from_name, settings.mail_from_email))
    message["To"] = to
    message["Date"] = format_datetime(utcnow())
    message["Message-ID"] = make_msgid(domain=settings.mail_from_email.rsplit("@", 1)[-1])
    message["Auto-Submitted"] = "auto-generated"
    message["X-Auto-Response-Suppress"] = "All"
    message.set_content(rendered.text)
    message.add_alternative(rendered.html, subtype="html")
    return message


class MailSender:
    def __init__(
        self,
        settings: Settings,
        sessionmaker: async_sessionmaker[AsyncSession],
        transport: MailTransport,
    ) -> None:
        self.settings = settings
        self.sessionmaker = sessionmaker
        self.transport = transport

    async def send(
        self,
        template: str,
        to: str,
        payload: Mapping[str, PayloadValue] | None = None,
        priority: DeliveryPriority = "transactional",
        *,
        locale: str | None = None,
    ) -> DeliveryResult:
        recipient_masked = mask_email(to)
        day = utcnow().date()
        if priority not in ("transactional", "security"):
            raise ValueError("unknown delivery priority")
        if template not in MAIL_TEMPLATES:
            raise ValueError("unknown mail template")

        try:
            rendered = render_email(template, resolve_locale(self.settings, locale), payload or {})
            message = build_message(self.settings, to, rendered)
        except Exception as exc:
            logger.warning(
                "mail.send_failed",
                extra={
                    "mail_template": template,
                    "mail_priority": priority,
                    "mail_error": type(exc).__name__,
                },
            )
            return DeliveryResult("failed", template, recipient_masked, day)

        reservation = await self._reserve(recipient_masked, template, priority, day)
        if reservation is None:
            logger.warning(
                "mail.quota_deferred",
                extra={"mail_template": template, "mail_priority": priority},
            )
            return DeliveryResult("deferred", template, recipient_masked, day)
        delivery_id, count = reservation

        try:
            await run_in_threadpool(self.transport.send, message)
        except Exception as exc:
            # A dropped connection or timeout may occur after the server accepted the message.
            rejected = isinstance(exc, (smtplib.SMTPResponseException, smtplib.SMTPRecipientsRefused))
            if rejected or not isinstance(exc, OSError):
                try:
                    async with self.sessionmaker.begin() as session:
                        await session.execute(delete(EmailDeliveryLog).where(EmailDeliveryLog.id == delivery_id))
                except SQLAlchemyError:
                    logger.warning("mail.quota_release_failed")
            logger.warning(
                "mail.send_failed",
                extra={
                    "mail_template": template,
                    "mail_priority": priority,
                    "mail_error": type(exc).__name__,
                },
            )
            return DeliveryResult("failed", template, recipient_masked, day)

        if count == self.settings.mail_warn_threshold:
            logger.warning(
                "mail.daily_warning",
                extra={"mail_day": day.isoformat(), "mail_day_count": count},
            )
        return DeliveryResult("sent", template, recipient_masked, day)

    async def _reserve(
        self, recipient_masked: str, template: str, priority: DeliveryPriority, day: date,
    ) -> tuple[int, int] | None:
        async with self.sessionmaker.begin() as session:
            if session.get_bind().dialect.name == "postgresql":
                await session.execute(
                    text("SELECT pg_advisory_xact_lock(:namespace, :day)"),
                    {"namespace": MAIL_QUOTA_LOCK_NAMESPACE, "day": day.toordinal()},
                )
            else:
                await session.execute(text("BEGIN IMMEDIATE"))
            count = await session.scalar(
                select(func.count()).select_from(EmailDeliveryLog).where(EmailDeliveryLog.day == day)
            )
            used = int(count or 0)
            if priority != "security" and used >= self.settings.mail_daily_quota:
                return None
            delivery = EmailDeliveryLog(
                recipient_masked=recipient_masked,
                template=template,
                priority=priority,
                day=day,
            )
            session.add(delivery)
            await session.flush()
            return delivery.id, used + 1


def create_mail_sender(
    settings: Settings,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> MailSender:
    return MailSender(settings, sessionmaker, build_transport(settings))
