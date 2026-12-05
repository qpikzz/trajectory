from __future__ import annotations

import logging
import secrets
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select, update

from trajectory_backend.auth_models import ServerSession
from trajectory_backend.config import Settings
from trajectory_backend.models import utcnow
from trajectory_backend.services.sessions import token_hash


def _issue_csrf_headers(client, origin="http://testserver"):
    token = client.get(f"{origin}/api/v1/auth/csrf").json()["csrf_token"]
    return {"Origin": origin, "X-CSRF-Token": token}


def test_login_lock_applies_across_account_aliases_and_limits_ip(client, seed_account, caplog):
    password, _ = seed_account("protected_student")
    wrong = secrets.token_urlsafe(24)
    headers = _issue_csrf_headers(client)
    endpoint = "/api/v1/auth/login"

    with caplog.at_level(logging.INFO):
        nonexistent = client.post(endpoint, headers=headers, json={"identifier": "unknown", "password": wrong})
        assert nonexistent.status_code == 401
        for _ in range(4):
            known = client.post(
                endpoint, headers=headers, json={"identifier": "protected_student", "password": wrong},
            )
            assert known.status_code == 401
            assert known.json() == nonexistent.json()

    assert wrong not in caplog.text
    assert "auth.login_failed" in caplog.text
    ip_lock = client.post(endpoint, headers=headers, json={"identifier": "unrelated", "password": wrong})
    assert ip_lock.status_code == 429
    assert ip_lock.json()["error"]["code"] == "LOGIN_LOCKED"

    async def from_another_ip():
        transport = httpx.ASGITransport(app=client.app, client=("198.51.100.73", 50000))
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as other:
            token = (await other.get("/api/v1/auth/csrf")).json()["csrf_token"]
            other_headers = {"Origin": "http://testserver", "X-CSRF-Token": token}
            fifth_account_failure = await other.post(endpoint, json={
                "identifier": "protected_student@example.ru", "password": wrong,
            }, headers=other_headers)
            assert fifth_account_failure.status_code == 401
            result = await other.post(endpoint, json={
                "identifier": "protected_student@example.ru", "password": password,
            }, headers=other_headers)
            assert result.status_code == 429
            assert result.json()["error"]["code"] == "LOGIN_LOCKED"
            assert 0 < int(result.headers["retry-after"]) <= 900

    client.portal.call(from_another_ip)


@pytest.mark.parametrize("expired_field", ["last_seen_at", "absolute_expires_at"])
def test_idle_and_absolute_session_expiration(client, auth_a, expired_field):
    digest = token_hash(auth_a["sid"])
    client.cookies.set("sid", auth_a["sid"])
    assert client.get("/api/v1/auth/me").status_code == 200

    async def expire():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(update(ServerSession).where(
                ServerSession.token_hash == digest,
            ).values({expired_field: utcnow() - timedelta(days=8)}))

    client.portal.call(expire)
    assert client.get("/api/v1/auth/me").status_code == 401


def test_production_session_cookie_and_digest(client, seed_account):
    password, _ = seed_account("secure_account")
    origin = "https://testserver"
    client.app.state.settings = client.app.state.settings.model_copy(update={
        "app_env": "production",
        "allowed_origins": [origin],
    })
    response = client.post(origin + "/api/v1/auth/login", headers=_issue_csrf_headers(client, origin), json={
        "identifier": "secure_account",
        "password": password,
    })
    assert response.status_code == 200
    sid_cookie = next(header for header in response.headers.get_list("set-cookie")
                      if header.startswith("__Host-sid="))
    for flag in ("Secure", "HttpOnly", "SameSite=lax", "Path=/"):
        assert flag in sid_cookie
    assert "Domain=" not in sid_cookie
    raw = client.cookies["__Host-sid"]
    assert raw not in response.text

    async def digests():
        async with client.app.state.sessionmaker() as session:
            return (await session.scalars(select(ServerSession.token_hash))).all()

    assert client.portal.call(digests) == [token_hash(raw)]

def test_notes_reject_mismatched_csrf_header(client, auth_a, csrf_headers):
    client.cookies.update(auth_a)
    response = client.post(
        "/api/v1/notes",
        headers={**csrf_headers, "X-CSRF-Token": "wrong-token"},
        json={"title": "Test", "markdown": "body"},
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "CSRF_INVALID"


@pytest.mark.parametrize(
    ("environment", "sid_name", "csrf_name"),
    [
        ("dev", "sid", "csrf"),
        ("production", "__Host-sid", "__Host-csrf"),
    ],
)
def test_session_and_csrf_cookie_names(environment, sid_name, csrf_name):
    settings = Settings(app_env=environment)

    assert settings.session_cookie_name == sid_name
    assert settings.csrf_cookie_name == csrf_name


def test_security_headers_on_notes_response(client, auth_a):
    client.cookies.update(auth_a)
    response = client.get("/api/v1/notes")

    assert response.status_code == 200
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert "Permissions-Policy" in response.headers


def test_notes_response_does_not_expose_auth_secrets(client, auth_a, csrf_headers):
    client.cookies.update(auth_a)
    response = client.post(
        "/api/v1/notes",
        headers=csrf_headers,
        json={"title": "Test", "markdown": "body"},
    )

    assert response.status_code == 201
    assert auth_a["sid"] not in response.text
    assert auth_a["csrf"] not in response.text
    assert {"password", "token", "code"}.isdisjoint(response.json())
