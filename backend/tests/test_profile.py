from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import update

from trajectory_backend.auth_models import ServerSession
from trajectory_backend.models import utcnow

from .conftest import USER_A

PROFILE = "/api/v1/profile/me"


def test_profile_reads_and_persists_only_for_session_owner(client, auth_a, auth_b, csrf_headers):
    first = client.get(PROFILE, cookies=auth_a)
    assert first.status_code == 200
    assert first.headers["Cache-Control"] == "no-store"
    assert first.json() == {
        "username": "owner_a",
        "display_name": "Test Account",
        "avatar_id": "avatar_1",
        "theme_id": "theme_default",
        "background_id": None,
        "frame_id": None,
        "privacy_mode": "private",
        "share_url": None,
        "plan": "free",
        "plan_badge": None,
        "interests": [],
        "primary_interest_area_id": None,
        "showcase": [],
        "achievements_available_count": 0,
        "username_next_change_at": None,
    }
    updated = client.patch(
        PROFILE, json={"display_name": "  Мария Ли  ", "avatar_id": "avatar_4"},
        cookies=auth_a, headers=csrf_headers,
    )
    assert updated.status_code == 200
    assert updated.json() == {**first.json(), "display_name": "Мария Ли", "avatar_id": "avatar_4"}
    assert client.get(PROFILE, cookies=auth_a).json() == updated.json()
    assert client.get("/api/v1/auth/me", cookies=auth_a).json()["user"]["display_name"] == "Мария Ли"
    other = client.get(PROFILE, cookies=auth_b).json()
    assert (other["username"], other["display_name"], other["avatar_id"]) == (
        "owner_b", "Test Account", "avatar_1",
    )
    assert client.get(f"/api/v1/profile/{USER_A}", cookies=auth_b).status_code == 404


@pytest.mark.parametrize("data", [
    {}, {"display_name": None}, {"avatar_id": None}, {"role": "admin"}, {"plan": "pro"},
    {"username": "renamed"}, {"privacy_mode": "link"}, {"user_id": USER_A},
    {"avatar_url": "https://example.test/a.png"}, {"student_type": "driven"},
])
def test_profile_rejects_non_editable_or_empty_fields(client, auth_a, csrf_headers, data):
    response = client.patch(PROFILE, json=data, cookies=auth_a, headers=csrf_headers)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_profile_rejects_invalid_values_without_partial_changes(client, auth_a, csrf_headers):
    name = client.patch(
        PROFILE, json={"display_name": "Official Support"}, cookies=auth_a, headers=csrf_headers,
    )
    assert name.status_code == 422
    assert name.json()["error"]["code"] == "DISPLAY_NAME_INVALID"

    avatar = client.patch(
        PROFILE, json={"display_name": "Valid Name", "avatar_id": "avatar_5"},
        cookies=auth_a, headers=csrf_headers,
    )
    assert avatar.status_code == 422
    assert avatar.json()["error"]["code"] == "AVATAR_INVALID"
    assert client.get(PROFILE, cookies=auth_a).json()["display_name"] == "Test Account"


def test_authentication_and_csrf_are_required(client, auth_a, csrf_headers):
    assert client.get(PROFILE).status_code == 401
    assert client.patch(PROFILE, json={"avatar_id": "avatar_2"}).status_code == 403
    assert client.patch(PROFILE, json={"avatar_id": "avatar_2"}, cookies=auth_a).status_code == 403
    invalid_origin = {**csrf_headers, "Origin": "https://example.test"}
    assert client.patch(
        PROFILE, json={"avatar_id": "avatar_2"}, cookies=auth_a, headers=invalid_origin,
    ).status_code == 403


def test_profile_rate_limit_updates_old_session_without_locking(client, auth_a, auth_b, csrf_headers):
    async def age_session():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(update(ServerSession).where(ServerSession.user_id == USER_A).values(
                last_seen_at=utcnow() - timedelta(minutes=5),
            ))

    client.portal.call(age_session)
    client.app.state.settings.rate_profile_patch = 1

    def change_avatar(auth):
        return client.patch(PROFILE, json={"avatar_id": "avatar_3"}, cookies=auth, headers=csrf_headers)

    assert change_avatar(auth_a).status_code == 200
    limited = change_avatar(auth_a)
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "RATE_LIMITED"
    assert int(limited.headers["Retry-After"]) > 0
    assert change_avatar(auth_b).status_code == 200
