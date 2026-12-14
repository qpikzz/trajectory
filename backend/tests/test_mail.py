from __future__ import annotations

import asyncio
import logging
import smtplib
from email.message import EmailMessage

import pytest
from sqlalchemy import func, select

from trajectory_backend.config import Settings
from trajectory_backend.mail_models import EmailDeliveryLog
from trajectory_backend.services.mail import (
    MAIL_LOCALES,
    MAIL_TEMPLATES,
    MailConfigurationError,
    MailSender,
    SMTPTransport,
    build_message,
    build_transport,
    load_catalog,
    mask_email,
    render_email,
)


class FakeTransport:
    def __init__(self, error: Exception | None = None) -> None:
        self.messages: list[EmailMessage] = []
        self.error = error

    def send(self, message: EmailMessage) -> None:
        if self.error is not None:
            raise self.error
        self.messages.append(message)


def _sender(client, transport: FakeTransport) -> MailSender:
    return MailSender(client.app.state.settings, client.app.state.sessionmaker, transport)


def _send(client, sender: MailSender, *args, **kwargs):
    async def run():
        return await sender.send(*args, **kwargs)

    return client.portal.call(run)


def _count_rows(client) -> int:
    async def count():
        async with client.app.state.sessionmaker() as session:
            return int(
                await session.scalar(
                    select(func.count()).select_from(EmailDeliveryLog)
                )
                or 0
            )

    return client.portal.call(count)


def _rows(client) -> list[EmailDeliveryLog]:
    async def fetch():
        async with client.app.state.sessionmaker() as session:
            return list(await session.scalars(select(EmailDeliveryLog).order_by(EmailDeliveryLog.id)))

    return client.portal.call(fetch)


def test_catalogs_have_the_same_complete_template_set():
    catalogs = {locale: load_catalog(locale) for locale in MAIL_LOCALES}
    for catalog in catalogs.values():
        assert set(catalog) == set(MAIL_TEMPLATES)
    assert catalogs["ru"].keys() == catalogs["en"].keys() == catalogs["zh"].keys()

    payload = {
        "code": "000123", "ttl_minutes": 10, "link": "trajectory.local/cancel?token=abc",
        "delay_hours": 1,
    }
    for locale, catalog in catalogs.items():
        for template in MAIL_TEMPLATES:
            rendered = render_email(template, locale, payload)
            assert rendered.subject
            assert "$" not in rendered.subject
            assert "$" not in rendered.text
            assert "$" not in rendered.html
            assert "<img" not in rendered.html.lower()
            assert "http://" not in rendered.html.lower()
            assert "https://" not in rendered.html.lower()
            assert catalog[template]["subject"] == rendered.subject


def test_render_escapes_payload_in_html_but_not_in_text():
    rendered = render_email("verify_email", "ru", {"code": "<b>123456</b>", "ttl_minutes": 10})
    assert "<b>123456</b>" in rendered.text
    assert "&lt;b&gt;123456&lt;/b&gt;" in rendered.html
    assert "<b>123456</b>" not in rendered.html


def test_mask_email_hides_local_part_and_domain():
    assert mask_email("student@example.ru") == "s***@e***.ru"
    assert mask_email("broken") == "***"


def test_build_transport_uses_mailpit_without_tls_or_auth():
    mailpit = build_transport(Settings(_env_file=None, mail_provider="mailpit"))
    assert isinstance(mailpit, SMTPTransport)
    assert mailpit.starttls is False
    assert mailpit.use_ssl is False
    assert mailpit.username == ""

    smtp = build_transport(
        Settings(
            _env_file=None,
            mail_provider="smtp",
            mail_smtp_host="smtp.example.ru",
            mail_smtp_port=465,
            mail_smtp_username="mailer",
            mail_smtp_password="secret",
            mail_smtp_starttls=False,
            mail_smtp_ssl=True,
        )
    )
    assert isinstance(smtp, SMTPTransport)
    assert smtp.host == "smtp.example.ru"
    assert smtp.port == 465
    assert smtp.username == "mailer"
    assert smtp.use_ssl is True


def test_build_message_rejects_header_injection():
    settings = Settings(_env_file=None)
    rendered = render_email("password_changed", "ru", {})
    with pytest.raises(MailConfigurationError):
        build_message(settings, "student@example.ru\r\nBcc: other@example.ru", rendered)


def test_send_renders_delivers_and_logs_without_the_code(client, caplog):
    transport = FakeTransport()
    sender = _sender(client, transport)
    code = "482915"

    with caplog.at_level(logging.DEBUG):
        result = _send(
            client,
            sender,
            "verify_email",
            "student@example.ru",
            {"code": code, "ttl_minutes": 10},
            "security",
            locale="en",
        )

    assert result.status == "sent"
    assert len(transport.messages) == 1
    message = transport.messages[0]
    assert message["To"] == "student@example.ru"
    assert "Verify your email" in message["Subject"]
    plain = message.get_body(preferencelist=("plain",)).get_content()
    html = message.get_body(preferencelist=("html",)).get_content()
    assert code in plain
    assert code in html
    assert "<img" not in html.lower()
    assert code not in caplog.text

    rows = _rows(client)
    assert len(rows) == 1
    assert rows[0].recipient_masked == "s***@e***.ru"
    assert rows[0].template == "verify_email"
    assert rows[0].priority == "security"


def test_failed_delivery_is_not_logged_and_does_not_expose_the_code(client, caplog):
    code = "731004"
    transport = FakeTransport(error=RuntimeError(code))
    sender = _sender(client, transport)

    with caplog.at_level(logging.DEBUG):
        result = _send(
            client,
            sender,
            "login_code",
            "student@example.ru",
            {"code": code, "ttl_minutes": 10},
            "security",
        )

    assert result.status == "failed"
    assert _count_rows(client) == 0
    assert "mail.send_failed" in caplog.text
    assert code not in caplog.text


def test_transactional_mail_is_deferred_at_the_daily_quota_but_security_mail_is_sent(client, caplog):
    settings = client.app.state.settings
    settings.mail_daily_quota = 1
    settings.mail_warn_threshold = 1
    transport = FakeTransport()
    sender = _sender(client, transport)
    payload = {"code": "102030", "ttl_minutes": 10}

    with caplog.at_level(logging.WARNING):
        first = _send(client, sender, "password_changed", "student@example.ru", None, "transactional")
        second = _send(client, sender, "registration_attempt", "student@example.ru", None, "transactional")
        security = _send(client, sender, "login_code", "student@example.ru", payload, "security")

    assert first.status == "sent"
    assert second.status == "deferred"
    assert security.status == "sent"
    assert len(transport.messages) == 2
    assert "mail.daily_warning" in caplog.text
    assert "mail.quota_deferred" in caplog.text

    rows = _rows(client)
    assert len(rows) == 2
    assert [row.priority for row in rows] == ["transactional", "security"]


def test_concurrent_transactional_mail_cannot_exceed_quota(client):
    client.app.state.settings.mail_daily_quota = 1
    transport = FakeTransport()
    sender = _sender(client, transport)

    async def send_concurrently():
        return await asyncio.gather(*(
            sender.send("password_changed", "student@example.ru") for _ in range(6)
        ))

    results = client.portal.call(send_concurrently)
    assert sorted(result.status for result in results) == ["deferred"] * 5 + ["sent"]
    assert len(transport.messages) == 1
    assert _count_rows(client) == 1


def test_ambiguous_smtp_failure_keeps_the_quota_slot(client):
    settings = client.app.state.settings
    settings.mail_daily_quota = 1
    sender = _sender(client, FakeTransport(error=smtplib.SMTPServerDisconnected("connection lost")))

    first = _send(client, sender, "password_changed", "student@example.ru", None, "transactional")
    second = _send(client, sender, "password_changed", "student@example.ru", None, "transactional")

    assert first.status == "failed"
    assert second.status == "deferred"
    assert _count_rows(client) == 1


def test_invalid_locale_falls_back_to_the_default(client, caplog):
    transport = FakeTransport()
    sender = _sender(client, transport)

    with caplog.at_level(logging.WARNING):
        result = _send(client, sender, "password_changed", "student@example.ru", None, "security", locale="de")

    assert result.status == "sent"
    assert "Пароль изменён" in transport.messages[0]["Subject"]
    assert "mail.locale_invalid" in caplog.text
