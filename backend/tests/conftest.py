from __future__ import annotations

import secrets
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from trajectory_backend.auth_models import ServerSession, User
from trajectory_backend.config import Settings
from trajectory_backend.main import create_app
from trajectory_backend.models import utcnow
from trajectory_backend.services.sessions import token_hash

CSRF = "test-csrf-token"
USER_A = str(uuid.uuid4())
USER_B = str(uuid.uuid4())


class RecordingMail:
    """Stands in for MailSender so tests never open an SMTP connection."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, str, dict, str]] = []
        self.fail = False

    async def send(self, template, to, payload=None, priority="transactional", *, locale=None):
        if self.fail:
            raise ConnectionError("simulated SMTP outage")
        self.sent.append((template, to, dict(payload or {}), priority))

    def codes(self, template: str, to: str | None = None) -> list[str]:
        return [
            payload["code"] for name, address, payload, _ in self.sent
            if name == template and (to is None or address == to)
        ]


@pytest.fixture
def client(tmp_path):
    settings = Settings(
        _env_file=None,
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'test.db'}",
        argon2_memory_kib=1024,
        note_max_bytes=4096,
        storage_document_root=tmp_path / "objects-root",
    )
    app = create_app(settings)
    app.state.mail_sender = RecordingMail()
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def registration_documents(client, tmp_path):
    root = tmp_path / "legal-documents"
    client.app.state.settings.privacy_documents_dir = root
    for kind in ("privacy_policy", "terms", "pd_processing"):
        folder = root / kind / "_" / "v0.1"
        folder.mkdir(parents=True)
        (folder / "metadata.json").write_text('{"effective_at":"2020-01-01T00:00:00Z"}', encoding="utf-8")
        (folder / "ru.md").write_text("Synthetic registration fixture.", encoding="utf-8")
    return root


@pytest.fixture
def mail(client) -> RecordingMail:
    return client.app.state.mail_sender


@pytest.fixture
def seed_account(client):
    async def create_account(username, user_id, password, token):
        state = client.app.state
        now = utcnow()
        async with state.sessionmaker.begin() as session:
            session.add(User(
                id=user_id,
                email_normalized=f"{username}@example.ru",
                username=username,
                display_name="Test Account",
                password_hash=state.password_hasher.hash(password),
                status="active",
                email_verified_at=now,
            ))
            await session.flush()
            if token:
                session.add(ServerSession(
                    user_id=user_id,
                    token_hash=token_hash(token),
                    created_at=now,
                    last_seen_at=now,
                    absolute_expires_at=now + timedelta(hours=1),
                ))

    def seed(username, user_id=None, *, with_session=False):
        user_id = user_id or str(uuid.uuid4())
        password = secrets.token_urlsafe(24)
        token = secrets.token_urlsafe(32) if with_session else None
        client.portal.call(create_account, username, user_id, password, token)
        return password, token

    return seed


@pytest.fixture
def auth_a(seed_account) -> dict[str, str]:
    _, token = seed_account("owner_a", USER_A, with_session=True)
    return {"sid": token, "csrf": CSRF}


@pytest.fixture
def auth_b(seed_account) -> dict[str, str]:
    _, token = seed_account("owner_b", USER_B, with_session=True)
    return {"sid": token, "csrf": CSRF}


@pytest.fixture
def csrf_headers() -> dict[str, str]:
    return {"X-CSRF-Token": CSRF, "Origin": "http://testserver"}
