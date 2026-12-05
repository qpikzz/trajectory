from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from trajectory_backend.config import Settings
from trajectory_backend.main import create_app
from trajectory_backend.security import create_session_token

SIGNING_KEY = "test-signing-key"
CSRF = "test-csrf-token"
USER_A = str(uuid.uuid4())
USER_B = str(uuid.uuid4())


@pytest.fixture
def client(tmp_path):
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'test.db'}",
        session_secret=SIGNING_KEY,
        note_max_bytes=4096,
    )
    app = create_app(settings)
    with TestClient(app) as test_client:
        yield test_client


def _cookies(user_id: str) -> dict[str, str]:
    return {
        "sid": create_session_token(user_id, SIGNING_KEY, 3600),
        "csrf": CSRF,
    }


@pytest.fixture
def auth_a() -> dict[str, str]:
    return _cookies(USER_A)


@pytest.fixture
def auth_b() -> dict[str, str]:
    return _cookies(USER_B)


@pytest.fixture
def csrf_headers() -> dict[str, str]:
    return {"X-CSRF-Token": CSRF, "Origin": "http://testserver"}
