from trajectory_backend.onboarding_models import OnboardingProgress

from .conftest import USER_A

SETTINGS = "/api/v1/settings/me"
SESSIONS = "/api/v1/auth/sessions"


def test_atomic_preferences_preserve_onboarding_progress(client, auth_a, auth_b, csrf_headers):
    async def seed():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(OnboardingProgress(user_id=USER_A, status="completed", current_step=9))
    client.portal.call(seed)
    response = client.get(SETTINGS, cookies=auth_a)
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["theme"] == "system"

    invalid = client.patch(SETTINGS, cookies=auth_a, headers=csrf_headers, json={
        "theme": "dark", "tone": "invalid",
    })
    assert invalid.status_code == 422
    assert client.get(SETTINGS, cookies=auth_a).json()["theme"] == "system"
    invalid_zone = client.patch(SETTINGS, cookies=auth_a, headers=csrf_headers, json={
        "timezone": "../bad", "locale": "zh",
    })
    assert invalid_zone.status_code == 422
    assert client.patch(SETTINGS, cookies=auth_a, json={"theme": "dark"}).status_code == 403

    values = {"theme": "dark", "locale": "zh", "timezone": "Asia/Yekaterinburg",
              "tone": "factual", "study_time": "lt_1h"}
    updated = client.patch(SETTINGS, cookies=auth_a, headers=csrf_headers, json=values)
    assert updated.status_code == 200, updated.text
    assert {key: updated.json()[key] for key in values} == values
    assert client.get(SETTINGS, cookies=auth_a).json() == updated.json()
    assert client.get(SETTINGS, cookies=auth_b).json()["theme"] == "system"
    state = client.get("/api/v1/onboarding/state", cookies=auth_a).json()
    assert state["status"] == "completed" and state["attempt"] == 1
    assert state["answers"]["tone"] == "factual"
    assert state["last_restart_at"] is None


def test_sessions_cannot_revoke_another_users_session(client, auth_a, auth_b, csrf_headers):
    current = client.get(SESSIONS, cookies=auth_a).json()["sessions"]
    assert len(current) == 1 and current[0]["current"] is True
    assert "token_hash" not in current[0]
    other = client.get(SESSIONS, cookies=auth_b).json()["sessions"][0]
    assert client.delete(f"{SESSIONS}/{other['id']}", cookies=auth_a, headers=csrf_headers).status_code == 404
    assert client.delete(f"{SESSIONS}/{current[0]['id']}", cookies=auth_a, headers=csrf_headers).status_code == 204
    assert client.get(SESSIONS, cookies=auth_a).status_code == 401
    assert client.get(SESSIONS, cookies=auth_b).status_code == 200


def test_logout_all_revokes_other_sessions(client, seed_account, csrf_headers):
    password, token = seed_account("session_owner", with_session=True)
    cookies = {"sid": token, "csrf": csrf_headers["X-CSRF-Token"]}
    login = client.post("/api/v1/auth/login", headers=csrf_headers, cookies={"csrf": cookies["csrf"]}, json={
        "identifier": "session_owner", "password": password,
    })
    assert login.status_code == 200
    other = {"sid": login.cookies["sid"], "csrf": cookies["csrf"]}
    client.cookies.clear()
    assert len(client.get(SESSIONS, cookies=cookies).json()["sessions"]) == 2
    assert client.post("/api/v1/auth/logout-all", cookies=other, headers=csrf_headers).status_code == 204
    assert client.get(SESSIONS, cookies=cookies).status_code == 401
    assert client.get(SESSIONS, cookies=other).status_code == 401


def test_email_change_requires_both_codes_and_preserves_current_session(client, mail, seed_account, csrf_headers):
    password, token = seed_account("change_owner", with_session=True)
    cookies = {"sid": token, "csrf": csrf_headers["X-CSRF-Token"]}
    login = client.post("/api/v1/auth/login", headers=csrf_headers, cookies={"csrf": cookies["csrf"]}, json={
        "identifier": "change_owner", "password": password,
    })
    other = {"sid": login.cookies["sid"]}
    client.cookies.clear()
    url = "/api/v1/settings/email-change"
    start = client.post(url, cookies=cookies, headers=csrf_headers, json={
        "current_password": password, "new_email": "updated@example.ru",
    })
    assert start.status_code == 202, start.text
    old_code = mail.codes("email_change_code", "change_owner@example.ru")[0]
    new_code = mail.codes("email_change_code", "updated@example.ru")[0]
    payload = {"change_id": start.json()["change_id"], "old_email_code": old_code, "new_email_code": new_code}
    wrong = client.post(url + "/confirm", cookies=cookies, headers=csrf_headers, json={
        **payload, "new_email_code": old_code,
    })
    assert wrong.status_code == 400
    assert client.get(SESSIONS, cookies=other).status_code == 200
    changed = client.post(url + "/confirm", cookies=cookies, headers=csrf_headers, json=payload)
    assert changed.status_code == 200, changed.text
    assert changed.json()["status"] == "email_changed"
    assert client.get(SESSIONS, cookies=cookies).status_code == 200
    assert client.get(SESSIONS, cookies=other).status_code == 401
    assert client.post(url + "/confirm", cookies=cookies, headers=csrf_headers, json=payload).status_code == 400
    assert {to for template, to, _, _ in mail.sent if template == "email_changed"} == {
        "change_owner@example.ru", "updated@example.ru",
    }


def test_email_change_attempt_limit_and_expiry(client, mail, seed_account, csrf_headers):
    from datetime import timedelta

    from trajectory_backend.models import utcnow
    from trajectory_backend.settings_models import EmailChangeChallenge

    password, token = seed_account("expiring_owner", USER_A, with_session=True)
    cookies = {"sid": token, "csrf": csrf_headers["X-CSRF-Token"]}
    url = "/api/v1/settings/email-change"
    start = client.post(url, cookies=cookies, headers=csrf_headers, json={
        "current_password": password, "new_email": "updated@example.ru",
    }).json()
    old_code, new_code = mail.codes("email_change_code")
    valid = {"change_id": start["change_id"], "old_email_code": old_code, "new_email_code": new_code}
    for _ in range(4):
        assert client.post(url + "/confirm", cookies=cookies, headers=csrf_headers, json={
            **valid, "old_email_code": new_code,
        }).status_code == 400
    locked = client.post(url + "/confirm", cookies=cookies, headers=csrf_headers, json={
        **valid, "old_email_code": new_code,
    })
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "CODE_ATTEMPTS_EXCEEDED"
    assert client.post(url + "/confirm", cookies=cookies, headers=csrf_headers, json=valid).status_code == 429

    async def expire():
        async with client.app.state.sessionmaker.begin() as session:
            row = await session.get(EmailChangeChallenge, USER_A)
            row.expires_at = utcnow() - timedelta(seconds=1)

    client.portal.call(expire)
    assert client.post(url + "/confirm", cookies=cookies, headers=csrf_headers, json=valid).status_code == 410
