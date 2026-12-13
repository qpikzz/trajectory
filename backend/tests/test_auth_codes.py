from __future__ import annotations

import re
import secrets
from datetime import timedelta

import pytest
from sqlalchemy import func, select, update

from trajectory_backend.auth_models import (
    Consent,
    EmailVerificationChallenge,
    LoginChallenge,
    User,
)
from trajectory_backend.models import utcnow
from trajectory_backend.services.auth_maintenance import purge_auth_data


def strong_password() -> str:
    return "Strong!" + secrets.token_hex(6) + "aZ1"


@pytest.fixture
def auth_headers(client):
    return {
        "Origin": "http://testserver",
        "X-CSRF-Token": client.get("/api/v1/auth/csrf").json()["csrf_token"],
    }


def registration_payload(client, auth_headers, *, email="student@example.ru", username="student_code"):
    password = strong_password()
    age = client.post(
        "/api/v1/auth/age-check",
        headers=auth_headers,
        json={"birth_date": "2003-10-19"},
    )
    assert age.status_code == 200
    return {
        "age_token": age.json()["age_token"],
        "email": email,
        "username": username,
        "display_name": "Мария Ли",
        "password": password,
        "password_confirm": password,
        "pd_consent": True,
        "terms_accepted": True,
        "pd_document_version": "v0.1",
        "terms_document_version": "v0.1",
    }


def extract_code(message) -> str:
    text = message.get_body(preferencelist=("plain",)).get_content()
    match = re.search(r"\b(\d{6})\b", text)
    assert match is not None
    return match.group(0)


def challenge_rows(client):
    async def fetch():
        async with client.app.state.sessionmaker() as session:
            return list(await session.scalars(select(EmailVerificationChallenge)))

    return client.portal.call(fetch)


def login_challenge_rows(client):
    async def fetch():
        async with client.app.state.sessionmaker() as session:
            return list(await session.scalars(select(LoginChallenge)))

    return client.portal.call(fetch)


def set_challenge_age(client, *, seconds: int):
    async def update_rows():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(
                update(EmailVerificationChallenge).values(
                    created_at=utcnow() - timedelta(seconds=seconds)
                )
            )
            await session.execute(
                update(LoginChallenge).values(
                    created_at=utcnow() - timedelta(seconds=seconds)
                )
            )

    client.portal.call(update_rows)


def test_registration_sends_code_and_verification_activates_account(client, auth_headers, mail_outbox, caplog):
    payload = registration_payload(client, auth_headers)
    response = client.post("/api/v1/auth/register", headers=auth_headers, json=payload)
    assert response.status_code == 202
    assert response.json()["status"] == "pending_verification"
    challenge_id = response.json()["challenge_id"]
    assert response.json()["expires_in"] == 600

    assert len(mail_outbox.messages) == 1
    message = mail_outbox.messages[0]
    assert message["To"] == payload["email"]
    code = extract_code(message)

    rows = challenge_rows(client)
    assert len(rows) == 1
    assert rows[0].code_hmac != code
    assert len(rows[0].code_hmac) == 64
    assert rows[0].attempts == 0

    wrong = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": "000000"},
    )
    assert wrong.status_code == 400
    assert wrong.json()["error"]["code"] == "CODE_INVALID"
    assert challenge_rows(client)[0].attempts == 1

    verified = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": code},
    )
    assert verified.status_code == 200
    assert verified.json() == {"status": "verified"}

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            user = await session.scalar(select(User).where(User.email_normalized == payload["email"]))
            row = await session.scalar(select(EmailVerificationChallenge))
            return user, row

    user, row = client.portal.call(inspect)
    assert user.status == "active"
    assert user.email_verified_at is not None
    assert row.consumed_at is not None

    reused = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": code},
    )
    assert reused.status_code == 400
    assert reused.json()["error"]["code"] == "CODE_INVALID"
    assert code not in caplog.text

    login = client.post(
        "/api/v1/auth/login",
        headers=auth_headers,
        json={"identifier": payload["username"], "password": payload["password"]},
    )
    assert login.status_code == 200
    assert login.json()["status"] == "authenticated"


def test_verification_locks_after_five_wrong_attempts(client, auth_headers, mail_outbox):
    payload = registration_payload(client, auth_headers)
    challenge_id = client.post(
        "/api/v1/auth/register", headers=auth_headers, json=payload,
    ).json()["challenge_id"]
    code = extract_code(mail_outbox.messages[0])

    for _ in range(5):
        response = client.post(
            "/api/v1/auth/register/verify-email",
            headers=auth_headers,
            json={"challenge_id": challenge_id, "code": "111111"},
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "CODE_INVALID"

    locked = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": code},
    )
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "CODE_ATTEMPTS_EXCEEDED"


def test_expired_and_unknown_verification_challenges_are_rejected(client, auth_headers, mail_outbox):
    payload = registration_payload(client, auth_headers)
    challenge_id = client.post(
        "/api/v1/auth/register", headers=auth_headers, json=payload,
    ).json()["challenge_id"]
    code = extract_code(mail_outbox.messages[0])

    async def expire():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(
                update(EmailVerificationChallenge).values(expires_at=utcnow() - timedelta(seconds=1))
            )

    client.portal.call(expire)
    expired = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": code},
    )
    assert expired.status_code == 400
    assert expired.json()["error"]["code"] == "CHALLENGE_INVALID"

    unknown = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": "x" * 43, "code": code},
    )
    assert unknown.status_code == 400
    assert unknown.json()["error"]["code"] == "CHALLENGE_INVALID"


def test_resend_cooldown_and_new_code(client, auth_headers, mail_outbox):
    payload = registration_payload(client, auth_headers)
    challenge_id = client.post(
        "/api/v1/auth/register", headers=auth_headers, json=payload,
    ).json()["challenge_id"]
    first_code = extract_code(mail_outbox.messages[0])

    too_soon = client.post(
        "/api/v1/auth/register/resend-code",
        headers=auth_headers,
        json={"challenge_id": challenge_id},
    )
    assert too_soon.status_code == 429
    assert too_soon.json()["error"]["code"] == "RESEND_TOO_SOON"
    assert int(too_soon.headers["Retry-After"]) > 0

    set_challenge_age(client, seconds=61)
    resent = client.post(
        "/api/v1/auth/register/resend-code",
        headers=auth_headers,
        json={"challenge_id": challenge_id},
    )
    assert resent.status_code == 202
    assert resent.json() == {"status": "accepted"}
    assert len(mail_outbox.messages) == 2
    second_code = extract_code(mail_outbox.messages[1])
    assert second_code != first_code

    old_code = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": first_code},
    )
    assert old_code.status_code == 400
    assert old_code.json()["error"]["code"] == "CODE_INVALID"

    verified = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": second_code},
    )
    assert verified.status_code == 200


def test_duplicate_pending_email_reuses_account(client, auth_headers, mail_outbox):
    first_payload = registration_payload(client, auth_headers)
    first = client.post("/api/v1/auth/register", headers=auth_headers, json=first_payload)
    first_challenge = first.json()["challenge_id"]
    first_code = extract_code(mail_outbox.messages[0])

    second_payload = registration_payload(
        client, auth_headers, email=first_payload["email"], username="other_student",
    )
    second = client.post("/api/v1/auth/register", headers=auth_headers, json=second_payload)
    assert second.status_code == 202
    assert set(second.json()) == set(first.json())
    assert second.json()["challenge_id"] != first_challenge
    assert len(mail_outbox.messages) == 2

    async def count_users():
        async with client.app.state.sessionmaker() as session:
            return await session.scalar(select(func.count()).select_from(User))

    assert client.portal.call(count_users) == 1

    old_code = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": first_challenge, "code": first_code},
    )
    assert old_code.status_code == 400

    second_code = extract_code(mail_outbox.messages[1])
    verified = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": second.json()["challenge_id"], "code": second_code},
    )
    assert verified.status_code == 200


def test_duplicate_active_email_sends_notice_without_creating_account(client, auth_headers, seed_account, mail_outbox):
    password, _ = seed_account("active_student")
    payload = registration_payload(
        client, auth_headers, email="active_student@example.ru", username="new_student",
    )
    response = client.post("/api/v1/auth/register", headers=auth_headers, json=payload)
    assert response.status_code == 202
    assert response.json()["status"] == "pending_verification"

    assert len(mail_outbox.messages) == 1
    message = mail_outbox.messages[0]
    assert message["To"] == "active_student@example.ru"
    assert "Попытка регистрации" in message["Subject"]

    async def count_users():
        async with client.app.state.sessionmaker() as session:
            return await session.scalar(select(func.count()).select_from(User))

    assert client.portal.call(count_users) == 1

    verify = client.post(
        "/api/v1/auth/register/verify-email",
        headers=auth_headers,
        json={"challenge_id": response.json()["challenge_id"], "code": "123456"},
    )
    assert verify.status_code == 400
    assert verify.json()["error"]["code"] == "CHALLENGE_INVALID"

    login = client.post(
        "/api/v1/auth/login",
        headers=auth_headers,
        json={"identifier": "active_student", "password": password},
    )
    assert login.status_code == 200


def test_login_uses_second_factor_when_enabled(client, auth_headers, seed_account, mail_outbox):
    client.app.state.settings.auth_2fa_enabled = True
    password, _ = seed_account("two_factor_student")
    payload = {"identifier": "two_factor_student", "password": password}

    first = client.post("/api/v1/auth/login", headers=auth_headers, json=payload)
    assert first.status_code == 200
    assert first.json()["status"] == "2fa_required"
    assert first.json()["expires_in"] == 600
    assert "sid" not in client.cookies
    challenge_id = first.json()["challenge_id"]
    code = extract_code(mail_outbox.messages[0])

    wrong = client.post(
        "/api/v1/auth/login/verify",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": "000000", "trust_device": False},
    )
    assert wrong.status_code == 400
    assert wrong.json()["error"]["code"] == "CODE_INVALID"

    verified = client.post(
        "/api/v1/auth/login/verify",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": code, "trust_device": True},
    )
    assert verified.status_code == 200
    assert verified.json()["status"] == "authenticated"
    assert verified.json()["user"]["username"] == "two_factor_student"
    assert "sid" in client.cookies
    assert "td" not in client.cookies
    assert client.get("/api/v1/auth/me").status_code == 200

    auth_headers["X-CSRF-Token"] = client.cookies["csrf"]
    reused = client.post(
        "/api/v1/auth/login/verify",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": code, "trust_device": False},
    )
    assert reused.status_code == 400
    assert reused.json()["error"]["code"] == "CODE_INVALID"

    assert len(login_challenge_rows(client)) == 1


def test_admin_login_always_requires_second_factor(client, auth_headers, seed_account, mail_outbox):
    client.app.state.settings.auth_2fa_enabled = False
    password, _ = seed_account("admin_candidate")

    async def promote():
        async with client.app.state.sessionmaker.begin() as session:
            user = await session.scalar(select(User).where(User.username == "admin_candidate"))
            user.role = "admin"

    client.portal.call(promote)
    first = client.post(
        "/api/v1/auth/login",
        headers=auth_headers,
        json={"identifier": "admin_candidate", "password": password},
    )
    assert first.status_code == 200
    assert first.json()["status"] == "2fa_required"
    code = extract_code(mail_outbox.messages[0])

    verified = client.post(
        "/api/v1/auth/login/verify",
        headers=auth_headers,
        json={"challenge_id": first.json()["challenge_id"], "code": code},
    )
    assert verified.status_code == 200
    assert verified.json()["user"]["role"] == "admin"


def test_login_resend_uses_cooldown_and_invalidates_old_code(client, auth_headers, seed_account, mail_outbox):
    client.app.state.settings.auth_2fa_enabled = True
    password, _ = seed_account("resend_student")
    first = client.post(
        "/api/v1/auth/login",
        headers=auth_headers,
        json={"identifier": "resend_student", "password": password},
    )
    challenge_id = first.json()["challenge_id"]
    first_code = extract_code(mail_outbox.messages[0])

    too_soon = client.post(
        "/api/v1/auth/login/resend-code",
        headers=auth_headers,
        json={"challenge_id": challenge_id},
    )
    assert too_soon.status_code == 429
    assert too_soon.json()["error"]["code"] == "RESEND_TOO_SOON"

    set_challenge_age(client, seconds=61)
    resent = client.post(
        "/api/v1/auth/login/resend-code",
        headers=auth_headers,
        json={"challenge_id": challenge_id},
    )
    assert resent.status_code == 202
    second_code = extract_code(mail_outbox.messages[1])
    assert second_code != first_code

    old_code = client.post(
        "/api/v1/auth/login/verify",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": first_code},
    )
    assert old_code.status_code == 400

    verified = client.post(
        "/api/v1/auth/login/verify",
        headers=auth_headers,
        json={"challenge_id": challenge_id, "code": second_code},
    )
    assert verified.status_code == 200


def test_purge_removes_old_pending_accounts(client):
    async def create_accounts():
        async with client.app.state.sessionmaker.begin() as session:
            old_user = User(
                email_normalized="old_pending@example.ru",
                username="old_pending",
                display_name="Old Pending",
                password_hash="$argon2id$test",
                status="pending",
                created_at=utcnow() - timedelta(hours=25),
            )
            active_user = User(
                email_normalized="old_active@example.ru",
                username="old_active",
                display_name="Old Active",
                password_hash="$argon2id$test",
                status="active",
                email_verified_at=utcnow(),
                created_at=utcnow() - timedelta(hours=25),
            )
            session.add_all([old_user, active_user])
            await session.flush()
            session.add(Consent(
                user_id=old_user.id,
                consent_type="pd_processing",
                document_version="v0.1",
            ))
            session.add(EmailVerificationChallenge(
                id_hmac="a" * 64,
                user_id=old_user.id,
                purpose="register",
                code_hmac="b" * 64,
                expires_at=utcnow() + timedelta(minutes=10),
                created_at=utcnow(),
            ))

    client.portal.call(create_accounts)
    client.portal.call(purge_auth_data, client.app.state.sessionmaker, client.app.state.settings)

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            users = {user.username for user in await session.scalars(select(User))}
            consents = await session.scalar(select(func.count()).select_from(Consent))
            challenges = await session.scalar(select(func.count()).select_from(EmailVerificationChallenge))
            return users, consents, challenges

    users, consents, challenges = client.portal.call(inspect)
    assert "old_pending" not in users
    assert "old_active" in users
    assert consents == 0
    assert challenges == 0
