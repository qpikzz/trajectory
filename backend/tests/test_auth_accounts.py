from __future__ import annotations

import secrets

import pytest
from sqlalchemy import select

from trajectory_backend.auth_models import Consent, User


@pytest.fixture
def auth_headers(client):
    return {
        "Origin": "http://testserver",
        "X-CSRF-Token": client.get("/api/v1/auth/csrf").json()["csrf_token"],
    }


@pytest.fixture
def registration(client, auth_headers):
    password = secrets.token_urlsafe(24)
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


def test_register_persists_pending_account_and_consumes_age_token(client, auth_headers, registration):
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


@pytest.mark.parametrize(("fields", "code"), [
    ({"role": "admin"}, "VALIDATION_ERROR"),
    ({"plan": "pro"}, "VALIDATION_ERROR"),
    ({"display_name": "Мари\u202eя"}, "DISPLAY_NAME_INVALID"),
    ({"username": "admin"}, "USERNAME_RESERVED"),
    ({"age_token": None}, "AGE_RESTRICTED"),
    ({"email": "student@example.com"}, "EMAIL_DOMAIN_NOT_ALLOWED"),
    (dict.fromkeys(("password", "password_confirm"), "qwerty" + "uiop"), "PASSWORD_WEAK"),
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
