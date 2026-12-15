from __future__ import annotations

import asyncio
import logging
import re
import secrets
from datetime import timedelta

import pytest
from sqlalchemy import select, update

from trajectory_backend.auth_models import (
    Consent,
    EmailVerificationChallenge,
    LoginChallenge,
    ServerSession,
    User,
)
from trajectory_backend.models import utcnow
from trajectory_backend.services import verification
from trajectory_backend.services.verification import EMAIL, LOGIN, code_digest

pytestmark = pytest.mark.usefixtures("registration_documents")

API = "/api/v1/auth"
CODE = re.compile(r"[0-9]{6}")


def strong_password() -> str:
    return "Strong!" + secrets.token_hex(6) + "aZ1"


def wrong_code(real: str) -> str:
    return "000000" if real != "000000" else "111111"


def post(client, path, body, *, csrf=True):
    headers = {"Origin": "http://testserver"}
    if csrf:
        headers["X-CSRF-Token"] = client.get(f"{API}/csrf").json()["csrf_token"]
    return client.post(f"{API}{path}", headers=headers, json=body)


def db(client, work):
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            return await work(session)
    return client.portal.call(run)


def rows(client, model):
    async def read(session):
        return list((await session.scalars(select(model))).all())
    return db(client, read)


def register(client, mail, *, username="student_traject", email="student@example.ru"):
    age = post(client, "/age-check", {"birth_date": "2003-10-19"}).json()["age_token"]
    password = strong_password()
    response = post(client, "/register", {
        "age_token": age,
        "email": email,
        "username": username,
        "display_name": "Мария Ли",
        "password": password,
        "password_confirm": password,
        "pd_consent": True,
        "terms_accepted": True,
        "pd_document_version": "v0.1",
        "terms_document_version": "v0.1",
    })
    assert response.status_code == 202, response.text
    return response.json()["challenge_id"], password


def last_code(mail, template, to=None):
    codes = mail.codes(template, to)
    assert codes, "no code email was sent"
    assert CODE.fullmatch(codes[-1])
    return codes[-1]


def challenge_row(client, model, challenge, kind):
    id_hmac = verification.auth_digest(client.app.state.settings, kind.id_namespace, challenge)

    async def read(session):
        return await session.get(model, id_hmac)
    return db(client, read)


def age_challenge(client, model, challenge, kind, **changes):
    id_hmac = verification.auth_digest(client.app.state.settings, kind.id_namespace, challenge)

    async def write(session):
        await session.execute(update(model).where(model.id_hmac == id_hmac).values(**changes))
    db(client, write)


def make_resendable(client, model, challenge, kind):
    age_challenge(client, model, challenge, kind, sent_at=utcnow() - timedelta(seconds=120))


# --- registration: email confirmation ---------------------------------------------------


def test_register_sends_one_code_and_stores_only_a_digest(client, mail):
    challenge, _ = register(client, mail)
    assert [(name, to) for name, to, *_ in mail.sent] == [("verify_email", "student@example.ru")]
    template, _, payload, priority = mail.sent[0]
    assert priority == "security"
    assert payload["ttl_minutes"] == 10
    code = last_code(mail, "verify_email")

    row = challenge_row(client, EmailVerificationChallenge, challenge, EMAIL)
    settings = client.app.state.settings
    assert row.code_hmac == code_digest(settings, EMAIL, row.id_hmac, code)
    assert re.fullmatch(r"[0-9a-f]{64}", row.code_hmac)
    assert code not in row.code_hmac and challenge not in row.id_hmac
    assert row.attempts == 0


def test_correct_code_activates_the_account_without_a_session(client, mail):
    challenge, password = register(client, mail)
    code = last_code(mail, "verify_email")

    before = post(client, "/login", {"identifier": "student_traject", "password": password})
    assert before.status_code == 401

    response = post(client, "/register/verify-email", {"challenge_id": challenge, "code": code})
    assert response.status_code == 200
    assert response.json() == {"status": "verified"}
    assert "sid" not in client.cookies
    assert client.get(f"{API}/me").status_code == 401

    user = db(client, lambda s: s.scalar(select(User).where(User.username == "student_traject")))
    assert (user.status, user.email_verified_at is not None) == ("active", True)
    assert challenge_row(client, EmailVerificationChallenge, challenge, EMAIL) is None

    login = post(client, "/login", {"identifier": "student_traject", "password": password})
    assert login.status_code == 200 and login.json()["status"] == "authenticated"


def test_used_code_cannot_be_replayed(client, mail):
    challenge, _ = register(client, mail)
    code = last_code(mail, "verify_email")
    assert post(client, "/register/verify-email", {"challenge_id": challenge, "code": code}).status_code == 200

    again = post(client, "/register/verify-email", {"challenge_id": challenge, "code": code})
    assert again.status_code == 400
    assert again.json()["error"]["code"] == "CODE_INVALID"


def test_wrong_code_counts_and_five_failures_lock_the_challenge(client, mail):
    challenge, _ = register(client, mail)
    code = last_code(mail, "verify_email")
    bad = wrong_code(code)

    for _ in range(5):
        response = post(client, "/register/verify-email", {"challenge_id": challenge, "code": bad})
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "CODE_INVALID"
    assert challenge_row(client, EmailVerificationChallenge, challenge, EMAIL).attempts == 5

    locked = post(client, "/register/verify-email", {"challenge_id": challenge, "code": code})
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "CODE_ATTEMPTS_EXCEEDED"
    assert challenge_row(client, EmailVerificationChallenge, challenge, EMAIL).attempts == 5
    user = db(client, lambda s: s.scalar(select(User).where(User.username == "student_traject")))
    assert user.status == "pending"


def test_parallel_guesses_cannot_exceed_the_attempt_limit(client, mail):
    from trajectory_backend.services.verification import verify_code
    from trajectory_backend.errors import ApiError

    challenge, _ = register(client, mail)
    code = last_code(mail, "verify_email")
    bad = wrong_code(code)
    settings = client.app.state.settings

    async def guess():
        async with client.app.state.sessionmaker() as session:
            try:
                await verify_code(session, settings, EMAIL, challenge, bad)
            except ApiError as error:
                return error.code

    async def storm():
        return await asyncio.gather(*(guess() for _ in range(12)))

    results = client.portal.call(storm)
    assert results.count("CODE_INVALID") == 5
    assert results.count("CODE_ATTEMPTS_EXCEEDED") == 7
    assert challenge_row(client, EmailVerificationChallenge, challenge, EMAIL).attempts == 5


def test_expired_code_is_rejected(client, mail):
    challenge, _ = register(client, mail)
    code = last_code(mail, "verify_email")
    age_challenge(client, EmailVerificationChallenge, challenge, EMAIL, expires_at=utcnow() - timedelta(seconds=1))

    response = post(client, "/register/verify-email", {"challenge_id": challenge, "code": code})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "CODE_INVALID"
    user = db(client, lambda s: s.scalar(select(User).where(User.username == "student_traject")))
    assert user.status == "pending"


def test_code_comparison_is_constant_time(client, mail, monkeypatch):
    calls = []
    original = verification.hmac.compare_digest

    def spy(left, right):
        calls.append((len(left), len(right)))
        return original(left, right)

    monkeypatch.setattr(verification.hmac, "compare_digest", spy)
    challenge, _ = register(client, mail)
    code = last_code(mail, "verify_email")
    post(client, "/register/verify-email", {"challenge_id": challenge, "code": wrong_code(code)})
    post(client, "/register/verify-email", {"challenge_id": challenge, "code": code})
    assert calls == [(64, 64), (64, 64)]


@pytest.mark.parametrize("code", ["12345", "1234567", "12345a", "１２３４５６", "123456\n", " 12345", ""])
def test_code_format_is_exactly_six_ascii_digits(client, mail, code):
    challenge, _ = register(client, mail)
    response = post(client, "/register/verify-email", {"challenge_id": challenge, "code": code})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert challenge_row(client, EmailVerificationChallenge, challenge, EMAIL).attempts == 0


def test_verify_requires_csrf_and_rejects_extra_fields(client, mail):
    challenge, _ = register(client, mail)
    code = last_code(mail, "verify_email")
    assert post(client, "/register/verify-email", {"challenge_id": challenge, "code": code},
                csrf=False).status_code == 403
    assert post(client, "/register/resend-code", {"challenge_id": challenge}, csrf=False).status_code == 403
    extra = post(client, "/register/verify-email", {"challenge_id": challenge, "code": code, "user_id": "x"})
    assert extra.status_code == 422


def test_unknown_challenge_gets_the_same_error_as_a_wrong_code(client, mail):
    challenge, _ = register(client, mail)
    code = last_code(mail, "verify_email")
    real = post(client, "/register/verify-email", {"challenge_id": challenge, "code": wrong_code(code)})
    unknown = post(client, "/register/verify-email", {"challenge_id": "x" * 43, "code": wrong_code(code)})
    assert (real.status_code, real.json()) == (unknown.status_code, unknown.json())


def test_resend_replaces_the_code_and_resets_attempts(client, mail):
    challenge, _ = register(client, mail)
    old = last_code(mail, "verify_email")
    post(client, "/register/verify-email", {"challenge_id": challenge, "code": wrong_code(old)})

    soon = post(client, "/register/resend-code", {"challenge_id": challenge})
    assert soon.status_code == 429
    assert soon.json()["error"]["code"] == "RESEND_TOO_SOON"
    assert 0 < int(soon.headers["retry-after"]) <= 60
    assert len(mail.codes("verify_email")) == 1

    make_resendable(client, EmailVerificationChallenge, challenge, EMAIL)
    sent = post(client, "/register/resend-code", {"challenge_id": challenge})
    assert sent.status_code == 202 and sent.json() == {"status": "accepted"}
    new = last_code(mail, "verify_email")
    assert len(mail.codes("verify_email")) == 2
    assert challenge_row(client, EmailVerificationChallenge, challenge, EMAIL).attempts == 0

    if new != old:
        stale = post(client, "/register/verify-email", {"challenge_id": challenge, "code": old})
        assert stale.json()["error"]["code"] == "CODE_INVALID"
    assert post(client, "/register/verify-email", {"challenge_id": challenge, "code": new}).status_code == 200


def test_resend_after_lock_unlocks_with_a_fresh_code(client, mail):
    challenge, _ = register(client, mail)
    bad = wrong_code(last_code(mail, "verify_email"))
    for _ in range(5):
        post(client, "/register/verify-email", {"challenge_id": challenge, "code": bad})
    make_resendable(client, EmailVerificationChallenge, challenge, EMAIL)
    assert post(client, "/register/resend-code", {"challenge_id": challenge}).status_code == 202
    fresh = last_code(mail, "verify_email")
    assert post(client, "/register/verify-email", {"challenge_id": challenge, "code": fresh}).status_code == 200


def test_at_most_five_emails_per_hour_per_account(client, mail):
    challenge, _ = register(client, mail)
    for _ in range(4):
        make_resendable(client, EmailVerificationChallenge, challenge, EMAIL)
        assert post(client, "/register/resend-code", {"challenge_id": challenge}).status_code == 202
    assert len(mail.codes("verify_email")) == 5

    make_resendable(client, EmailVerificationChallenge, challenge, EMAIL)
    blocked = post(client, "/register/resend-code", {"challenge_id": challenge})
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "RATE_LIMITED"
    assert int(blocked.headers["retry-after"]) > 0
    assert len(mail.codes("verify_email")) == 5


def test_resend_for_unknown_challenge_is_accepted_and_sends_nothing(client, mail):
    response = post(client, "/register/resend-code", {"challenge_id": "y" * 43})
    assert response.status_code == 202 and response.json() == {"status": "accepted"}
    assert mail.sent == []


def test_verify_attempts_are_rate_limited_per_ip(client):
    statuses = [
        post(client, "/register/verify-email", {"challenge_id": f"{i:043d}", "code": "123456"}).status_code
        for i in range(21)
    ]
    assert statuses[:20] == [400] * 20
    assert statuses[20] == 429
    limited = post(client, "/register/verify-email", {"challenge_id": "z" * 43, "code": "123456"})
    assert limited.json()["error"]["code"] == "RATE_LIMITED"
    assert int(limited.headers["retry-after"]) > 0


# --- registration: known addresses give the same answer ----------------------------------


def test_registering_a_known_active_address_looks_identical(client, mail):
    challenge, _ = register(client, mail)
    assert post(client, "/register/verify-email", {
        "challenge_id": challenge, "code": last_code(mail, "verify_email"),
    }).status_code == 200
    mail.sent.clear()

    decoy, _ = register(client, mail, username="other_student")
    assert decoy and decoy != challenge
    assert [(name, to) for name, to, *_ in mail.sent] == [("registration_attempt", "student@example.ru")]
    assert mail.sent[0][3] == "transactional"
    assert mail.sent[0][2] == {}
    assert db(client, lambda s: s.scalar(select(User).where(User.username == "other_student"))) is None

    # The decoy challenge behaves like a real one: wrong code, then lock after five tries.
    outcomes = [
        post(client, "/register/verify-email", {"challenge_id": decoy, "code": "123456"}).status_code
        for _ in range(6)
    ]
    assert outcomes == [400] * 5 + [429]
    assert post(client, "/register/resend-code", {"challenge_id": decoy}).status_code == 429
    make_resendable(client, EmailVerificationChallenge, decoy, EMAIL)
    assert post(client, "/register/resend-code", {"challenge_id": decoy}).status_code == 202
    assert mail.codes("verify_email") == []
    original = db(client, lambda s: s.scalar(select(User).where(User.username == "student_traject")))
    assert original.status == "active"


def test_registering_a_pending_address_sends_a_fresh_code(client, mail):
    first, _ = register(client, mail)
    second, _ = register(client, mail, username="other_student")
    assert second != first
    codes = mail.codes("verify_email", "student@example.ru")
    assert len(codes) == 2
    assert post(client, "/register/verify-email", {"challenge_id": second, "code": codes[-1]}).status_code == 200
    assert [user.username for user in rows(client, User)] == ["student_traject"]


def test_mail_outage_does_not_change_the_response_or_leak_the_code(client, mail, caplog):
    mail.fail = True
    # Only the application loggers: the SQLite driver prints SQL parameters at DEBUG level.
    with caplog.at_level(logging.DEBUG, logger="trajectory_backend"):
        challenge, _ = register(client, mail)
    assert challenge
    assert "mail.send_failed" in caplog.text
    assert "student@example.ru" not in caplog.text
    assert "simulated SMTP outage" not in caplog.text
    assert not mail.sent


def test_codes_never_reach_the_logs(client, mail, caplog):
    with caplog.at_level(logging.DEBUG):
        challenge, password = register(client, mail)
        code = last_code(mail, "verify_email")
        post(client, "/register/verify-email", {"challenge_id": challenge, "code": wrong_code(code)})
        make_resendable(client, EmailVerificationChallenge, challenge, EMAIL)
        post(client, "/register/resend-code", {"challenge_id": challenge})
        fresh = last_code(mail, "verify_email")
        post(client, "/register/verify-email", {"challenge_id": challenge, "code": fresh})
    for secret in (code, fresh, challenge, password):
        assert secret not in caplog.text
    assert "auth.code_rejected" in caplog.text


def test_unverified_accounts_are_removed_after_24_hours(client, mail):
    stale, _ = register(client, mail)
    fresh, _ = register(client, mail, username="newer_student", email="newer@example.ru")
    verified, _ = register(client, mail, username="done_student", email="done@example.ru")
    assert post(client, "/register/verify-email", {
        "challenge_id": verified, "code": last_code(mail, "verify_email", "done@example.ru"),
    }).status_code == 200

    async def age_accounts(session):
        long_ago = utcnow() - timedelta(hours=25)
        await session.execute(update(User).where(User.username.in_(("student_traject", "done_student")))
                              .values(created_at=long_ago))
    db(client, age_accounts)

    removed = client.portal.call(
        verification.purge_pending_accounts, client.app.state.sessionmaker, client.app.state.settings,
    )
    assert removed == 1

    async def survivors(session):
        users = [u.username for u in await session.scalars(select(User).order_by(User.username))]
        consents = len((await session.scalars(select(Consent))).all())
        challenges = len((await session.scalars(select(EmailVerificationChallenge))).all())
        return users, consents, challenges
    users, consents, challenges = db(client, survivors)
    assert users == ["done_student", "newer_student"]
    assert consents == 4
    assert challenges == 1
    assert challenge_row(client, EmailVerificationChallenge, stale, EMAIL) is None
    assert challenge_row(client, EmailVerificationChallenge, fresh, EMAIL) is not None


# --- login: second step ------------------------------------------------------------------


@pytest.fixture
def two_factor(client, seed_account):
    client.app.state.settings = client.app.state.settings.model_copy(update={"auth_2fa_enabled": True})
    password, _ = seed_account("second_factor")
    return password


def start_login(client, password, identifier="second_factor"):
    return post(client, "/login", {"identifier": identifier, "password": password})


def test_login_with_second_factor_issues_no_session_until_the_code_is_confirmed(client, mail, two_factor):
    response = start_login(client, two_factor)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "2fa_required" and body["expires_in"] == 600 and body["challenge_id"]
    assert set(body) == {"status", "challenge_id", "expires_in"}
    assert "sid" not in client.cookies
    assert client.get(f"{API}/me").status_code == 401
    assert [(n, to, p) for n, to, p, _ in mail.sent] == [
        ("login_code", "second_factor@example.ru", {"code": mail.codes("login_code")[0], "ttl_minutes": 10}),
    ]
    assert mail.sent[0][3] == "security"

    row = challenge_row(client, LoginChallenge, body["challenge_id"], LOGIN)
    code = last_code(mail, "login_code")
    assert row.code_hmac == code_digest(client.app.state.settings, LOGIN, row.id_hmac, code)

    done = post(client, "/login/verify", {"challenge_id": body["challenge_id"], "code": code})
    assert done.status_code == 200
    assert done.json()["status"] == "authenticated"
    assert done.json()["user"]["username"] == "second_factor"
    assert "sid" in client.cookies and "td" not in client.cookies
    assert client.get(f"{API}/me").json()["user"]["username"] == "second_factor"


def test_wrong_password_never_creates_a_challenge(client, mail, two_factor):
    response = start_login(client, two_factor + "x")
    assert response.status_code == 401
    assert mail.sent == []
    assert rows(client, LoginChallenge) == []


def test_login_code_is_single_use(client, mail, two_factor):
    challenge = start_login(client, two_factor).json()["challenge_id"]
    code = last_code(mail, "login_code")
    assert post(client, "/login/verify", {"challenge_id": challenge, "code": code}).status_code == 200

    again = post(client, "/login/verify", {"challenge_id": challenge, "code": code})
    assert again.status_code == 400
    assert again.json()["error"]["code"] == "CHALLENGE_INVALID"


def test_login_code_brute_force_is_locked_after_five_attempts(client, mail, two_factor):
    challenge = start_login(client, two_factor).json()["challenge_id"]
    code = last_code(mail, "login_code")
    for _ in range(5):
        response = post(client, "/login/verify", {"challenge_id": challenge, "code": wrong_code(code)})
        assert response.status_code == 400 and response.json()["error"]["code"] == "CODE_INVALID"
    locked = post(client, "/login/verify", {"challenge_id": challenge, "code": code})
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "CODE_ATTEMPTS_EXCEEDED"
    assert "sid" not in client.cookies


def test_expired_login_challenge_is_rejected(client, mail, two_factor):
    challenge = start_login(client, two_factor).json()["challenge_id"]
    code = last_code(mail, "login_code")
    age_challenge(client, LoginChallenge, challenge, LOGIN, expires_at=utcnow() - timedelta(seconds=1))
    response = post(client, "/login/verify", {"challenge_id": challenge, "code": code})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "CHALLENGE_INVALID"
    gone = post(client, "/login/resend-code", {"challenge_id": challenge})
    assert gone.status_code == 400 and gone.json()["error"]["code"] == "CHALLENGE_INVALID"


def test_unknown_login_challenge_is_rejected(client, mail, two_factor):
    response = post(client, "/login/verify", {"challenge_id": "q" * 43, "code": "123456"})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "CHALLENGE_INVALID"
    assert post(client, "/login/resend-code", {"challenge_id": "q" * 43}).status_code == 400


def test_a_new_login_cancels_the_earlier_challenge(client, mail, two_factor):
    first = start_login(client, two_factor).json()["challenge_id"]
    first_code = last_code(mail, "login_code")
    second = start_login(client, two_factor).json()["challenge_id"]
    assert first != second

    stale = post(client, "/login/verify", {"challenge_id": first, "code": first_code})
    assert stale.status_code == 400 and stale.json()["error"]["code"] == "CHALLENGE_INVALID"
    assert post(client, "/login/verify", {
        "challenge_id": second, "code": last_code(mail, "login_code"),
    }).status_code == 200


def test_login_resend_replaces_the_code(client, mail, two_factor):
    challenge = start_login(client, two_factor).json()["challenge_id"]
    old = last_code(mail, "login_code")
    soon = post(client, "/login/resend-code", {"challenge_id": challenge})
    assert soon.status_code == 429
    assert soon.json()["error"]["code"] == "RESEND_TOO_SOON"
    assert int(soon.headers["retry-after"]) > 0

    make_resendable(client, LoginChallenge, challenge, LOGIN)
    assert post(client, "/login/resend-code", {"challenge_id": challenge}).status_code == 202
    new = last_code(mail, "login_code")
    assert len(mail.codes("login_code")) == 2
    if new != old:
        assert post(client, "/login/verify", {"challenge_id": challenge, "code": old}).status_code == 400
    assert post(client, "/login/verify", {"challenge_id": challenge, "code": new}).status_code == 200


def test_login_code_emails_are_limited_per_hour(client, mail, two_factor):
    for _ in range(5):
        assert start_login(client, two_factor).status_code == 200
    blocked = start_login(client, two_factor)
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "RATE_LIMITED"
    assert int(blocked.headers["retry-after"]) > 0
    assert len(mail.codes("login_code")) == 5


def test_trust_device_flag_creates_device_and_skips_next_2fa(client, mail, two_factor):
    challenge = start_login(client, two_factor).json()["challenge_id"]
    response = post(client, "/login/verify", {
        "challenge_id": challenge, "code": last_code(mail, "login_code"), "trust_device": True,
    })
    assert response.status_code == 200
    assert "td" in client.cookies
    next_login = start_login(client, two_factor)
    assert next_login.json()["status"] == "authenticated"


def test_admin_always_needs_the_second_factor(client, mail, seed_account):
    password, _ = seed_account("site_owner")

    async def promote(session):
        await session.execute(update(User).where(User.username == "site_owner").values(role="admin"))
    db(client, promote)
    assert client.app.state.settings.auth_2fa_enabled is False
    response = post(client, "/login", {"identifier": "site_owner", "password": password})
    assert response.json()["status"] == "2fa_required"
    assert "sid" not in client.cookies


def test_login_and_register_codes_are_not_interchangeable(client, mail, two_factor):
    login_challenge = start_login(client, two_factor).json()["challenge_id"]
    login_code = last_code(mail, "login_code")
    cross = post(client, "/register/verify-email", {"challenge_id": login_challenge, "code": login_code})
    assert cross.status_code == 400 and cross.json()["error"]["code"] == "CODE_INVALID"

    email_challenge, _ = register(client, mail)
    email_code = last_code(mail, "verify_email")
    cross = post(client, "/login/verify", {"challenge_id": email_challenge, "code": email_code})
    assert cross.status_code == 400 and cross.json()["error"]["code"] == "CHALLENGE_INVALID"
    assert post(client, "/login/verify", {"challenge_id": login_challenge, "code": login_code}).status_code == 200


def test_account_disabled_between_the_steps_gets_no_session(client, mail, two_factor):
    challenge = start_login(client, two_factor).json()["challenge_id"]
    code = last_code(mail, "login_code")

    async def disable(session):
        await session.execute(update(User).where(User.username == "second_factor").values(status="disabled"))
    db(client, disable)
    response = post(client, "/login/verify", {"challenge_id": challenge, "code": code})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "CHALLENGE_INVALID"
    assert "sid" not in client.cookies
    assert rows(client, ServerSession) == []


def test_login_codes_never_reach_the_logs(client, mail, two_factor, caplog):
    with caplog.at_level(logging.DEBUG):
        challenge = start_login(client, two_factor).json()["challenge_id"]
        code = last_code(mail, "login_code")
        post(client, "/login/verify", {"challenge_id": challenge, "code": wrong_code(code)})
        post(client, "/login/verify", {"challenge_id": challenge, "code": code})
    for secret in (code, challenge, two_factor):
        assert secret not in caplog.text
    assert "auth.2fa_failed" in caplog.text


def test_without_the_flag_a_normal_user_logs_in_directly(client, mail, seed_account):
    password, _ = seed_account("plain_student")
    response = post(client, "/login", {"identifier": "plain_student", "password": password})
    assert response.json()["status"] == "authenticated"
    assert mail.sent == []
