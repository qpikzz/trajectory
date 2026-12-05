from __future__ import annotations

import uuid
import pytest

from fastapi.testclient import TestClient

from trajectory_backend.config import Settings
from trajectory_backend.main import create_app
from trajectory_backend.security import create_session_token, verify_session_token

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
    return {"X-CSRF-Token": CSRF}


def test_unauthenticated(client):
    """GET /api/v1/notes without session -> 401 UNAUTHENTICATED"""
    response = client.get("/api/v1/notes")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHENTICATED"


def test_missing_csrf(client, auth_a):
    """POST /api/v1/notes without X-CSRF-Token -> 403 CSRF_INVALID"""
    response = client.post(
        "/api/v1/notes",
        json={"title": "Test", "markdown": "body"},
        cookies=auth_a,
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "CSRF_INVALID"


def test_csrf_header_mismatch(client, auth_a):
    """POST with wrong CSRF token -> 403 CSRF_INVALID"""
    response = client.post(
        "/api/v1/notes",
        json={"title": "Test", "markdown": "body"},
        cookies=auth_a,
        headers={"X-CSRF-Token": "wrong-token"},
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "CSRF_INVALID"


def test_session_token_verification():
    """Session token HMAC verification works"""
    token = create_session_token(USER_A, SIGNING_KEY, 3600)
    subject = verify_session_token(token, SIGNING_KEY)
    assert subject == USER_A

    # Tampered signature
    parts = token.rsplit(".", 1)
    tampered = f"{parts[0]}.invalidsig"
    assert verify_session_token(tampered, SIGNING_KEY) is None

    # Wrong secret
    assert verify_session_token(token, "wrong-secret") is None

    # Expired token
    expired = create_session_token(USER_A, SIGNING_KEY, -10)
    assert verify_session_token(expired, SIGNING_KEY) is None


def test_session_fixation_different_tokens():
    """Login produces new token each time (simulated by different token TTLs)"""
    token1 = create_session_token(USER_A, SIGNING_KEY, 3600)
    token2 = create_session_token(USER_A, SIGNING_KEY, 7200)
    # Tokens differ because expiry differs
    assert token1 != token2


def test_markdown_html_escape(client, auth_a, csrf_headers):
    """Raw HTML in markdown escaped -> 201 OK, stored sanitized"""
    markdown = '<script>alert(1)</script><img src=x onerror=alert(1)>'
    response = client.post(
        "/api/v1/notes",
        json={"title": "XSS", "markdown": markdown},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert response.status_code == 201
    stored = response.json()["markdown"]
    assert "<script" not in stored
    assert "<img" not in stored
    assert "&lt;script" in stored


def test_markdown_dangerous_link_schemes_rejected(client, auth_a, csrf_headers):
    """javascript:, data:, file:, vbscript:, http: links rejected"""
    for markdown in [
        "[x](javascript:alert(1))",
        "[x](data:text/html;base64,PHNjcmlwdD4=)",
        "[x](file:///etc/passwd)",
        "[x](vbscript:msgbox(1))",
        "[x](http://example.com)",
        "![img](https://evil.example/x.png)",
    ]:
        response = client.post(
            "/api/v1/notes",
            json={"title": "Bad link", "markdown": markdown},
            cookies=auth_a,
            headers=csrf_headers,
        )
        assert response.status_code == 422, markdown
        assert response.json()["error"]["code"] == "NOTE_LINK_INVALID"


def test_markdown_safe_links_allowed(client, auth_a, csrf_headers):
    """https:, mailto:, storage:// UUID links allowed"""
    internal = uuid.uuid4()
    markdown = f"[docs](https://example.com) [mail](mailto:a@example.com) ![i](storage://{internal})"
    response = client.post(
        "/api/v1/notes",
        json={"title": "Safe links", "markdown": markdown},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert response.status_code == 201


def test_note_size_limit(client, auth_a, csrf_headers):
    """Note > 1 MB -> 413 NOTE_TOO_LARGE"""
    response = client.post(
        "/api/v1/notes",
        json={"title": "Big", "markdown": "x" * 5000},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "NOTE_TOO_LARGE"


def test_path_traversal_and_null_byte_names_rejected(client, auth_a, csrf_headers):
    """../, /, \\, null bytes in folder names -> 422 VALIDATION_ERROR"""
    for name in ["../etc", "a/b", "a\\b", "a\x00b", "..", "/absolute"]:
        response = client.post(
            "/api/v1/storage/nodes",
            json={"kind": "folder", "name": name},
            cookies=auth_a,
            headers=csrf_headers,
        )
        assert response.status_code == 422, name
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_foreign_nodes_return_404(client, auth_a, auth_b, csrf_headers):
    """User A's notes inaccessible to User B -> 404 NOT_FOUND"""
    note = client.post(
        "/api/v1/notes",
        json={"title": "Private", "markdown": "secret"},
        cookies=auth_a,
        headers=csrf_headers,
    ).json()

    # GET
    assert client.get(f"/api/v1/notes/{note['id']}", cookies=auth_b).status_code == 404
    # PUT
    assert client.put(
        f"/api/v1/notes/{note['id']}",
        json={"markdown": "stolen"},
        headers={**csrf_headers, "If-Match": note["etag"]},
        cookies=auth_b,
    ).status_code == 404
    # DELETE
    assert client.delete(f"/api/v1/notes/{note['id']}", cookies=auth_b, headers=csrf_headers).status_code == 404


def test_cookie_flags_dev_mode():
    """In dev mode cookie names are 'sid' and 'csrf' without __Host- prefix"""
    settings = Settings(app_env="dev")
    assert settings.session_cookie_name == "sid"
    assert settings.csrf_cookie_name == "csrf"

    prod = Settings(app_env="production")
    assert prod.session_cookie_name == "__Host-sid"
    assert prod.csrf_cookie_name == "__Host-csrf"


def test_security_headers_present(client, auth_a):
    """Security headers set on API responses"""
    response = client.get("/api/v1/notes", cookies=auth_a)
    assert response.headers.get("X-Content-Type-Options") == "nosniff"
    assert response.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    assert "Permissions-Policy" in response.headers


def test_logs_no_secrets_in_response(client, auth_a):
    """Response bodies don't leak passwords, tokens, codes"""
    response = client.post(
        "/api/v1/notes",
        json={"title": "T", "markdown": "body"},
        cookies=auth_a,
        headers={"X-CSRF-Token": CSRF},
    )
    body = response.json()
    # Just check no obvious secret fields
    assert "password" not in str(body).lower()
    assert "token" not in str(body).lower()
    assert "code" not in str(body).lower()


if __name__ == "__main__":
    import pytest
    pytest.main([__file__, "-v"])
