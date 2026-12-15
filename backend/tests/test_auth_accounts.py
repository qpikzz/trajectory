from __future__ import annotations

import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from trajectory_backend.auth_models import Consent, User
from trajectory_backend.config import Settings
from trajectory_backend.main import create_app


def strong_password() -> str:
    return "Strong!" + secrets.token_hex(6) + "aZ1"


@pytest.fixture
def auth_headers(client):
    return {
        "Origin": "http://testserver",
        "X-CSRF-Token": client.get("/api/v1/auth/csrf").json()["csrf_token"],
    }


@pytest.fixture
def registration(client, auth_headers, registration_documents):
    password = strong_password()
    age = client.post("/api/v1/auth/age-check", headers=auth_headers, json={"birth_date": "2003-10-19"})
    assert age.status_code == 200
    return {
        "age_token": age.json()["age_token"],
        "email": " Student+tag@почта.рф ",
        "username": "student_traject",
        "display_name": "Мария Ли",
        "password": password,
        "password_confirm": password,
        "pd_consent": True,
        "terms_accepted": True,
        "pd_document_version": "v0.1",
        "terms_document_version": "v0.1",
    }


@pytest.mark.parametrize("public_signup", [False, True])
def test_register_persists_pending_account_and_consumes_age_token(client, auth_headers, registration, public_signup):
    client.app.state.settings.auth_public_signup_without_email = public_signup
    response = client.post("/api/v1/auth/register", headers=auth_headers, json=registration)
    assert response.status_code == 202
    assert response.json()["status"] == "pending_verification"

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            user = (await session.scalars(select(User))).one()
            consents = (await session.scalars(select(Consent))).all()
            return user, consents

    user, consents = client.portal.call(inspect)
    assert user.email_normalized == "student+tag@xn--80a1acny.xn--p1ai"
    assert (user.role, user.plan, user.status) == ("user", "free", "pending")
    assert user.password_hash.startswith("$argon2id$")
    assert {consent.consent_type for consent in consents} == {"pd_processing", "terms_acceptance"}

    repeated = client.post("/api/v1/auth/register", headers=auth_headers, json=registration)
    assert repeated.status_code == 403
    assert repeated.json()["error"]["code"] == "AGE_RESTRICTED"

    available = client.get("/api/v1/auth/username-availability", params={"username": user.username})
    assert available.json() == {"available": False}


def test_test_registration_creates_a_local_account_without_consent_records(tmp_path):
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'registration.db'}",
        auth_enable_test_registration=True,
        argon2_memory_kib=1024,
    )
    with TestClient(create_app(settings), client=("127.0.0.1", 50000)) as client:
        headers = {"Origin": "http://testserver", "X-CSRF-Token": client.get("/api/v1/auth/csrf").json()["csrf_token"]}
        age = client.post("/api/v1/auth/age-check", headers=headers, json={"birth_date": "2003-10-19"}).json()
        assert age["test_registration_enabled"] is True
        password = strong_password()
        response = client.post("/api/v1/auth/register", headers=headers, json={
            "age_token": age["age_token"],
            "test_registration": True,
            "email": "preview@example.ru",
            "username": "preview_user",
            "display_name": "Preview User",
            "password": password,
            "password_confirm": password,
        })
        assert response.status_code == 202
        registered = response.json()
        assert registered["status"] == "registered"
        assert registered["user"]["username"] == "preview_user"
        assert client.get("/api/v1/auth/me").status_code == 200
        headers["X-CSRF-Token"] = client.cookies["csrf"]

        graph = client.get("/api/v1/stats/note-graph").json()
        assert {node["label"] for node in graph["nodes"]} == {
            "Добро пожаловать", "Как связать заметки", "Мой первый конспект", "Повторение",
        }
        assert len(graph["edges"]) == 5
        assert all(edge["status"] == "ok" for edge in graph["edges"])
        welcome = next(node for node in graph["nodes"] if node["label"] == "Добро пожаловать")
        assert client.delete("/api/v1/notes/" + welcome["id"], headers=headers).status_code == 202

        payload = {"identifier": "preview_user", "password": password}
        first = client.post("/api/v1/auth/login", headers=headers, json=payload)
        user = first.json()["user"]
        assert user["display_name"] == "Preview User"
        assert len(client.get("/api/v1/notes").json()["items"]) == 3
        headers["X-CSRF-Token"] = client.cookies["csrf"]
        assert client.post("/api/v1/auth/logout", headers=headers).status_code == 204
        assert client.get("/api/v1/auth/me").status_code == 401
        headers["X-CSRF-Token"] = client.get("/api/v1/auth/csrf").json()["csrf_token"]
        assert client.post("/api/v1/auth/login", headers=headers, json=payload).json()["user"] == user

        async def inspect():
            async with client.app.state.sessionmaker() as session:
                record = await session.get(User, user["id"])
                assert record.email_verified_at is None
                assert record.password_hash.startswith("$argon2id$")
                assert not (await session.scalars(select(Consent))).all()

        client.portal.call(inspect)
        client.app.state.settings = client.app.state.settings.model_copy(update={"auth_enable_test_registration": False})
        assert client.get("/api/v1/auth/me").status_code == 401
        headers["X-CSRF-Token"] = client.cookies["csrf"]
        assert client.post("/api/v1/auth/login", headers=headers, json=payload).status_code == 401


def test_test_registration_account_survives_backend_restart(tmp_path):
    database = tmp_path / "persistent.db"
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{database}",
        auth_enable_test_registration=True,
        argon2_memory_kib=1024,
    )
    password = strong_password()

    with TestClient(create_app(settings), client=("127.0.0.1", 50000)) as client:
        headers = {
            "Origin": "http://testserver",
            "X-CSRF-Token": client.get("/api/v1/auth/csrf").json()["csrf_token"],
        }
        age = client.post(
            "/api/v1/auth/age-check", headers=headers, json={"birth_date": "2003-10-19"},
        ).json()
        registered = client.post("/api/v1/auth/register", headers=headers, json={
            "age_token": age["age_token"],
            "test_registration": True,
            "email": "persistent@example.ru",
            "username": "persistent_user",
            "display_name": "Persistent User",
            "password": password,
            "password_confirm": password,
        })
        assert registered.status_code == 202
        assert registered.json()["status"] == "registered"

    assert database.exists()

    with TestClient(create_app(settings), client=("127.0.0.1", 50001)) as client:
        headers = {
            "Origin": "http://testserver",
            "X-CSRF-Token": client.get("/api/v1/auth/csrf").json()["csrf_token"],
        }
        login = client.post("/api/v1/auth/login", headers=headers, json={
            "identifier": "persistent_user",
            "password": password,
        })
        assert login.status_code == 200
        assert login.json()["user"]["username"] == "persistent_user"
        assert client.get("/api/v1/auth/me").json()["user"]["username"] == "persistent_user"

        async def inspect():
            async with client.app.state.sessionmaker() as session:
                user = await session.scalar(select(User).where(User.username == "persistent_user"))
                assert user is not None
                assert user.password_hash.startswith("$argon2id$")

        client.portal.call(inspect)


def test_test_registration_is_rejected_when_disabled(client, auth_headers, registration):
    response = client.post("/api/v1/auth/register", headers=auth_headers, json=registration | {
        "test_registration": True,
    })
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "TEST_REGISTRATION_UNAVAILABLE"


@pytest.mark.parametrize(("fields", "code"), [
    ({"role": "admin"}, "VALIDATION_ERROR"),
    ({"plan": "pro"}, "VALIDATION_ERROR"),
    ({"display_name": "Мари\u202eя"}, "DISPLAY_NAME_INVALID"),
    ({"username": "admin"}, "USERNAME_RESERVED"),
    ({"age_token": None}, "AGE_RESTRICTED"),
    ({"email": "student@example.com"}, "EMAIL_DOMAIN_NOT_ALLOWED"),
    (dict.fromkeys(("password", "password_confirm"), "qwerty" + "uiop"), "PASSWORD_WEAK"),
    (dict.fromkeys(("password", "password_confirm"), "NoDigits!!Aa"), "PASSWORD_WEAK"),
    (dict.fromkeys(("password", "password_confirm"), "nouppercase1!"), "PASSWORD_WEAK"),
    (dict.fromkeys(("password", "password_confirm"), "NOLOWERCASE1!"), "PASSWORD_WEAK"),
    (dict.fromkeys(("password", "password_confirm"), "NoSpecial123"), "PASSWORD_WEAK"),
])
def test_registration_rejects_bad_data(client, auth_headers, registration, fields, code):
    response = client.post("/api/v1/auth/register", headers=auth_headers, json=registration | fields)
    assert response.json()["error"]["code"] == code


def test_age_barrier_rejects_and_blocks_repeated_attempts(client, auth_headers):
    for status in (403, 403, 403, 429):
        response = client.post(
            "/api/v1/auth/age-check", headers=auth_headers, json={"birth_date": "2023-04-04"},
        )
        assert response.status_code == status
        assert "age_token" not in response.json()
    assert response.json()["error"]["code"] == "AGE_ATTEMPTS_BLOCKED"


def test_age_barrier_rejects_over_maximum(client, auth_headers):
    response = client.post(
        "/api/v1/auth/age-check", headers=auth_headers, json={"birth_date": "1900-01-01"},
    )
    assert response.status_code == 403
    assert "age_token" not in response.json()
    assert response.json()["error"]["code"] == "AGE_RESTRICTED"


def test_registration_unique_username_and_opaque_email_response(client, auth_headers, registration):
    endpoint = "/api/v1/auth/register"
    first = client.post(endpoint, headers=auth_headers, json=registration)
    assert first.status_code == 202

    def new_age_token():
        return client.post(
            "/api/v1/auth/age-check", headers=auth_headers, json={"birth_date": "2003-10-19"},
        ).json()["age_token"]

    duplicate_email = client.post(endpoint, headers=auth_headers, json=registration | {
        "age_token": new_age_token(),
        "username": "other_student",
    })
    assert duplicate_email.status_code == 202
    assert set(duplicate_email.json()) == set(first.json())
    assert client.get("/api/v1/auth/username-availability", params={"username": "other_student"}).json() == {
        "available": True,
    }

    duplicate_username = client.post(endpoint, headers=auth_headers, json=registration | {
        "age_token": new_age_token(),
        "email": "another@example.ru",
    })
    assert duplicate_username.status_code == 409
    assert duplicate_username.json()["error"]["code"] == "USERNAME_UNAVAILABLE"


def test_login_rotates_session_and_logout_revokes_it(client, auth_headers, seed_account):
    password, _ = seed_account("actual_student")
    assert client.get("/api/v1/auth/me").status_code == 401
    payload = {"identifier": "ACTUAL_STUDENT@example.ru", "password": password}
    first_login = client.post("/api/v1/auth/login", headers=auth_headers, json=payload)
    assert first_login.status_code == 200
    old_sid = client.cookies["sid"]

    auth_headers["X-CSRF-Token"] = client.cookies["csrf"]
    second_login = client.post("/api/v1/auth/login", headers=auth_headers, json=payload)
    assert second_login.status_code == 200
    sid = client.cookies["sid"]
    assert sid != old_sid
    assert client.get("/api/v1/auth/me", headers={"Cookie": f"sid={old_sid}"}).status_code == 401
    assert client.get("/api/v1/auth/me").json()["user"]["username"] == "actual_student"

    auth_headers["X-CSRF-Token"] = client.cookies["csrf"]
    assert client.post("/api/v1/auth/logout", headers=auth_headers).status_code == 204
    assert client.get("/api/v1/auth/me", headers={"Cookie": f"sid={sid}"}).status_code == 401


def test_public_signup_without_email_preserves_password_login(client, auth_headers, registration):
    client.app.state.settings.auth_public_signup_without_email = True
    client.app.state.settings.auth_2fa_enabled = True
    age = client.post("/api/v1/auth/age-check", headers=auth_headers, json={"birth_date": "2003-10-19"})
    assert age.json()["public_signup_without_email"] is True
    assert age.json()["test_registration_enabled"] is False
    registration.update(
        age_token=age.json()["age_token"], email="", pd_document_version="demo-draft",
        terms_document_version="demo-draft",
    )
    path = "/api/v1/auth/register"
    assert client.post(path, headers=auth_headers, json={**registration, "terms_accepted": False}).status_code == 422
    response = client.post(path, headers=auth_headers, json=registration)
    assert response.status_code == 202, response.text
    user = response.json()["user"]
    assert client.get("/api/v1/auth/me").json()["user"] == user

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            record = await session.get(User, user["id"])
            assert record.email_verified_at is None
            assert record.email_normalized.endswith("@registration.invalid")
            consents = await session.scalars(select(Consent).where(Consent.user_id == user["id"]))
            assert {consent.document_version for consent in consents} == {"demo-draft"}

    client.portal.call(inspect)
    auth_headers["X-CSRF-Token"] = client.cookies["csrf"]
    assert client.post("/api/v1/auth/logout", headers=auth_headers).status_code == 204
    client.app.state.settings.auth_public_signup_without_email = False
    auth_headers["X-CSRF-Token"] = client.get("/api/v1/auth/csrf").json()["csrf_token"]
    login = client.post("/api/v1/auth/login", headers=auth_headers, json={
        "identifier": registration["username"], "password": registration["password"],
    })
    assert login.json() == {"status": "authenticated", "user": user}

@pytest.mark.parametrize("kind", ["privacy_policy", "terms", "pd_processing"])
def test_registration_needs_published_documents(client, auth_headers, registration, registration_documents, kind):
    (registration_documents / kind / "_" / "v0.1" / "ru.md").unlink()
    response = client.post("/api/v1/auth/register", headers=auth_headers, json=registration)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONSENT_VERSION_OUTDATED"
    assert not client.app.state.mail_sender.sent


def test_ai_consent_uses_only_published_configured_version(client, auth_headers, registration, registration_documents):
    settings = client.app.state.settings
    settings.auth_ai_provider_document_version = "v0.1"
    path = "/api/v1/auth/register"
    payload = {**registration, "ai_provider_consent": True, "ai_provider_document_version": "v0.1"}
    assert client.post(path, headers=auth_headers, json=payload).status_code == 409
    folder = registration_documents / "ai_provider_processing" / "_" / "v0.1"
    folder.mkdir(parents=True)
    (folder / "ru.md").write_text("Synthetic registration fixture.", encoding="utf-8")
    metadata = folder / "metadata.json"
    metadata.write_text('{"effective_at":"2999-01-01T00:00:00Z"}', encoding="utf-8")
    assert client.post(path, headers=auth_headers, json=payload).status_code == 409
    metadata.write_text('{"effective_at":"2020-01-01T00:00:00Z"}', encoding="utf-8")
    outdated = {**payload, "ai_provider_document_version": "v0.2"}
    assert client.post(path, headers=auth_headers, json=outdated).status_code == 409
    assert client.post(path, headers=auth_headers, json=payload).status_code == 202

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            return (await session.scalars(select(Consent).where(
                Consent.consent_type == "ai_provider_processing",
            ))).one()

    assert client.portal.call(inspect).document_version == settings.auth_ai_provider_document_version
