from fastapi.testclient import TestClient

from trajectory_backend.config import Settings
from trajectory_backend.main import create_app


def test_csrf_issuance_and_request_origin(client, auth_a):
    client.cookies.set("sid", auth_a["sid"])
    issued = client.get("/api/v1/auth/csrf")

    assert issued.status_code == 200
    assert issued.headers["cache-control"] == "no-store"
    assert client.cookies["csrf"] == issued.json()["csrf_token"]

    headers = {"X-CSRF-Token": issued.json()["csrf_token"]}
    payload = {"kind": "folder", "name": "Origin check"}
    for source in ({}, {"Origin": "https://untrusted.invalid", "Referer": "http://testserver/"}):
        rejected = client.post("/api/v1/storage/nodes", headers=headers | source, json=payload)
        assert rejected.status_code == 403
        assert rejected.json()["error"]["code"] == "CSRF_INVALID"

    accepted = client.post(
        "/api/v1/storage/nodes",
        headers=headers | {"Referer": "http://testserver/notes"},
        json=payload,
    )
    assert accepted.status_code == 201


def test_production_csrf_cookie_flags(tmp_path):
    settings = Settings(
        app_env="production",
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'test.db'}",
    )
    with TestClient(create_app(settings), base_url="https://testserver") as client:
        response = client.get("/api/v1/auth/csrf")

    cookie = response.headers["set-cookie"]
    assert cookie.startswith("__Host-csrf=")
    assert "Secure" in cookie
    assert "Path=/" in cookie
    assert "SameSite=lax" in cookie
    assert "Domain=" not in cookie
    assert "HttpOnly" not in cookie
