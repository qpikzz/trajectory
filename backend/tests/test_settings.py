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
