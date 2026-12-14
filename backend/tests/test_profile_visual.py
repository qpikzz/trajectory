from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select, update

from trajectory_backend.auth_models import User
from trajectory_backend.services import profile_achievements, profile_ownership
from trajectory_backend.settings_models import ConsentDecision

from .conftest import USER_A, USER_B

PROFILE = "/api/v1/profile/me"


def set_plan(client, user_id: str, plan: str) -> None:
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(update(User).where(User.id == user_id).values(plan=plan))

    client.portal.call(run)


def install_achievements(monkeypatch, rows_by_user: dict[str, list[dict]]) -> None:
    async def earned(session, user_id: str, achievement_ids: list[str] | None = None):
        rows = rows_by_user.get(user_id, [])
        if achievement_ids is not None:
            rows = [row for row in rows if row["id"] in achievement_ids]
        return rows

    monkeypatch.setattr(profile_achievements, "earned_achievements", earned)


def install_ownership(monkeypatch, owned_by_user: dict[str, set[str]]) -> None:
    async def owns(session, user_id: str, item_type: str, profile_asset_id: str) -> bool:
        return profile_asset_id in owned_by_user.get(user_id, set())

    monkeypatch.setattr(profile_ownership, "owns_profile_asset", owns)


def test_catalogs_are_anonymous_and_cached(client):
    themes = client.get("/api/v1/profile/themes")
    assert themes.status_code == 200
    assert themes.headers["Cache-Control"] == "public, max-age=3600"
    assert themes.headers["ETag"]
    catalog = {item["id"]: item for item in themes.json()["themes"]}
    assert set(catalog) == {
        "theme_default", "theme_mint", "theme_ocean", "theme_forest",
        "theme_sunset", "theme_aurora", "theme_galaxy",
    }
    assert catalog["theme_aurora"]["required_plan"] == "plus"
    assert catalog["theme_galaxy"]["required_plan"] == "pro"
    cached = client.get("/api/v1/profile/themes", headers={"If-None-Match": themes.headers["ETag"]})
    assert cached.status_code == 304

    avatars = client.get("/api/v1/profile/avatars")
    assert avatars.status_code == 200
    assert [item["id"] for item in avatars.json()["avatars"]] == [
        "avatar_1", "avatar_2", "avatar_3", "avatar_4",
    ]


def test_visual_slots_and_plan_entitlement(client, auth_a, csrf_headers):
    updated = client.patch(
        PROFILE,
        json={
            "display_name": "Мария Ли",
            "avatar_id": "avatar_2",
            "theme_id": "theme_mint",
            "background_id": "background_default",
            "frame_id": "frame_default",
        },
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert updated.status_code == 200
    body = updated.json()
    assert (body["avatar_id"], body["theme_id"], body["background_id"], body["frame_id"]) == (
        "avatar_2", "theme_mint", "background_default", "frame_default",
    )

    premium = client.patch(PROFILE, json={"theme_id": "theme_aurora"}, cookies=auth_a, headers=csrf_headers)
    assert premium.status_code == 403
    assert premium.json()["error"]["code"] == "THEME_PREMIUM_REQUIRED"
    assert client.get(PROFILE, cookies=auth_a).json()["theme_id"] == "theme_mint"

    set_plan(client, USER_A, "plus")
    enabled = client.patch(
        PROFILE,
        json={"theme_id": "theme_aurora", "background_id": "background_stars", "frame_id": "frame_plus"},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert enabled.status_code == 200
    assert enabled.json()["plan_badge"] == "plus"
    assert enabled.json()["theme_id"] == "theme_aurora"

    still_locked = client.patch(PROFILE, json={"theme_id": "theme_galaxy"}, cookies=auth_a, headers=csrf_headers)
    assert still_locked.status_code == 403
    assert still_locked.json()["error"]["code"] == "THEME_PREMIUM_REQUIRED"

    unknown = client.patch(PROFILE, json={"background_id": "background_missing"}, cookies=auth_a, headers=csrf_headers)
    assert unknown.status_code == 403
    assert unknown.json()["error"]["code"] == "PROFILE_ITEM_UNAVAILABLE"

    cleared = client.patch(PROFILE, json={"background_id": None}, cookies=auth_a, headers=csrf_headers)
    assert cleared.status_code == 200
    assert cleared.json()["background_id"] is None

    invalid_theme = client.patch(PROFILE, json={"theme_id": "theme_missing"}, cookies=auth_a, headers=csrf_headers)
    assert invalid_theme.status_code == 422
    assert invalid_theme.json()["error"]["code"] == "THEME_INVALID"

    invalid_avatar = client.patch(PROFILE, json={"avatar_id": "avatar_9"}, cookies=auth_a, headers=csrf_headers)
    assert invalid_avatar.status_code == 422
    assert invalid_avatar.json()["error"]["code"] == "AVATAR_INVALID"

    readonly = client.patch(
        PROFILE, json={"interests": [{"slug": "math"}]}, cookies=auth_a, headers=csrf_headers,
    )
    assert readonly.status_code == 422
    assert readonly.json()["error"]["code"] == "INTERESTS_READONLY"


def test_downgrade_resets_only_non_owned_premium_items(client, auth_a, csrf_headers, monkeypatch):
    set_plan(client, USER_A, "plus")
    assert client.patch(
        PROFILE,
        json={"theme_id": "theme_aurora", "background_id": "background_stars"},
        cookies=auth_a,
        headers=csrf_headers,
    ).status_code == 200

    set_plan(client, USER_A, "free")
    downgraded = client.get(PROFILE, cookies=auth_a).json()
    assert downgraded["theme_id"] == "theme_default"
    assert downgraded["background_id"] is None

    install_ownership(monkeypatch, {USER_A: {"theme_aurora", "background_stars", "frame_plus"}})
    set_plan(client, USER_A, "free")
    owned = client.patch(
        PROFILE,
        json={"theme_id": "theme_aurora", "background_id": "background_stars", "frame_id": "frame_plus"},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert owned.status_code == 200
    assert owned.json()["theme_id"] == "theme_aurora"
    assert owned.json()["background_id"] == "background_stars"
    assert owned.json()["frame_id"] == "frame_plus"


def test_showcase_only_earned_and_limited(client, auth_a, csrf_headers, monkeypatch):
    first = str(uuid.uuid4())
    second = str(uuid.uuid4())
    third = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    install_achievements(monkeypatch, {USER_A: [
        {"id": first, "title_key": "achievements.course_defined.title", "icon": "icon_step", "earned_at": now},
        {"id": second, "title_key": "achievements.balance.title", "icon": "icon_balance", "earned_at": now},
        {"id": third, "title_key": "achievements.no_debts.title", "icon": "icon_check", "earned_at": now},
    ]})

    listed = client.get("/api/v1/profile/me/achievements", cookies=auth_a)
    assert listed.status_code == 200
    assert len(listed.json()["achievements"]) == 3

    shown = client.patch(
        PROFILE,
        json={"showcase_achievement_ids": [second, first]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert shown.status_code == 200
    assert [item["achievement_id"] for item in shown.json()["showcase"]] == [second, first]
    assert [item["position"] for item in shown.json()["showcase"]] == [0, 1]

    not_earned = client.patch(
        PROFILE,
        json={"showcase_achievement_ids": [str(uuid.uuid4())]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert not_earned.status_code == 422
    assert not_earned.json()["error"]["code"] == "ACHIEVEMENT_NOT_EARNED"

    client.app.state.settings.profile_showcase_max = 2
    too_many = client.patch(
        PROFILE,
        json={"showcase_achievement_ids": [first, second, third]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert too_many.status_code == 422
    assert too_many.json()["error"]["code"] == "SHOWCASE_LIMIT_EXCEEDED"

    cleared = client.patch(
        PROFILE, json={"showcase_achievement_ids": []}, cookies=auth_a, headers=csrf_headers,
    )
    assert cleared.status_code == 200
    assert cleared.json()["showcase"] == []


def test_share_link_consent_public_allowlist_and_revoke(client, auth_a, csrf_headers):
    missing = client.get("/api/v1/public/profiles/not-a-real-token-value")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "PUBLIC_PROFILE_NOT_FOUND"

    refused = client.post(
        "/api/v1/profile/me/share-link",
        json={"confirm_visible_fields": False},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert refused.status_code == 422
    assert refused.json()["error"]["code"] == "CONFIRMATION_REQUIRED"
    assert client.get(PROFILE, cookies=auth_a).json()["privacy_mode"] == "private"

    created = client.post(
        "/api/v1/profile/me/share-link",
        json={"confirm_visible_fields": True},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert created.status_code == 200
    body = created.json()
    assert body["share_url"].startswith("/p/")
    assert body["visible_fields"] == [
        "avatar_id", "display_name", "username", "interests", "theme_id",
        "background_id", "frame_id", "showcase", "plan_badge",
    ]
    assert body["consent_id"]
    assert client.get(PROFILE, cookies=auth_a).json()["share_url"] == body["share_url"]

    async def consent_snapshot():
        async with client.app.state.sessionmaker() as session:
            return await session.scalar(
                select(ConsentDecision.snapshot).where(
                    ConsentDecision.event_id == body["consent_id"],
                )
            )

    snapshot = client.portal.call(consent_snapshot)
    assert snapshot == {"visible_fields": body["visible_fields"], "audience": "anyone_with_link"}

    token = body["share_url"].removeprefix("/p/")
    public = client.get(f"/api/v1/public/profiles/{token}")
    assert public.status_code == 200
    assert public.headers["X-Robots-Tag"] == "noindex, nofollow"
    assert public.headers["Cache-Control"] == "private, max-age=60"
    assert set(public.json()) == {
        "avatar_id", "display_name", "username", "interests", "theme_id",
        "background_id", "frame_id", "showcase", "plan_badge",
    }
    for forbidden in (
        "email", "birth_date", "type_id", "student_type", "goal", "answers",
        "plan", "stats", "user_id", "privacy_mode",
    ):
        assert forbidden not in public.json()

    reissued = client.post(
        "/api/v1/profile/me/share-link",
        json={"confirm_visible_fields": True},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert reissued.status_code == 200
    new_token = reissued.json()["share_url"].removeprefix("/p/")
    assert new_token != token
    assert client.get(f"/api/v1/public/profiles/{token}").status_code == 404
    assert client.get(f"/api/v1/public/profiles/{new_token}").status_code == 200

    revoked = client.delete("/api/v1/profile/me/share-link", cookies=auth_a, headers=csrf_headers)
    assert revoked.status_code == 204
    after = client.get(PROFILE, cookies=auth_a).json()
    assert after["privacy_mode"] == "private"
    assert after["share_url"] is None
    assert client.get(f"/api/v1/public/profiles/{new_token}").status_code == 404


def test_privacy_withdrawal_revokes_share_link(client, auth_a, csrf_headers):
    created = client.post(
        "/api/v1/profile/me/share-link",
        json={"confirm_visible_fields": True},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert created.status_code == 200
    token = created.json()["share_url"].removeprefix("/p/")
    assert client.get(f"/api/v1/public/profiles/{token}").status_code == 200

    withdrawn = client.delete(
        "/api/v1/privacy/consents/public_profile_sharing",
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert withdrawn.status_code == 200
    assert withdrawn.json()["consent_type"] == "public_profile_sharing"
    after = client.get(PROFILE, cookies=auth_a).json()
    assert after["privacy_mode"] == "private"
    assert after["share_url"] is None
    assert client.get(f"/api/v1/public/profiles/{token}").status_code == 404


def test_username_cooldown_reservation_and_uniqueness(client, auth_a, auth_b, csrf_headers):
    renamed = client.post(
        "/api/v1/profile/me/username",
        json={"username": "new_name"},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert renamed.status_code == 200
    assert renamed.json()["username"] == "new_name"
    assert renamed.json()["username_next_change_at"]
    assert client.get(PROFILE, cookies=auth_a).json()["username"] == "new_name"

    too_soon = client.post(
        "/api/v1/profile/me/username",
        json={"username": "third_name"},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert too_soon.status_code == 429
    assert too_soon.json()["error"]["code"] == "USERNAME_CHANGE_TOO_SOON"

    reserved = client.post(
        "/api/v1/profile/me/username",
        json={"username": "owner_a"},
        cookies=auth_b,
        headers=csrf_headers,
    )
    assert reserved.status_code == 409
    assert reserved.json()["error"]["code"] == "USERNAME_RESERVED"

    taken = client.post(
        "/api/v1/profile/me/username",
        json={"username": "new_name"},
        cookies=auth_b,
        headers=csrf_headers,
    )
    assert taken.status_code == 409
    assert taken.json()["error"]["code"] == "USERNAME_UNAVAILABLE"

    invalid = client.post(
        "/api/v1/profile/me/username",
        json={"username": "BadName"},
        cookies=auth_b,
        headers=csrf_headers,
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "USERNAME_INVALID"

    reserved_name = client.post(
        "/api/v1/profile/me/username",
        json={"username": "admin"},
        cookies=auth_b,
        headers=csrf_headers,
    )
    assert reserved_name.status_code == 409
    assert reserved_name.json()["error"]["code"] == "USERNAME_RESERVED"

    marks = client.get(PROFILE, cookies=auth_b).json()
    assert marks["username"] == "owner_b"
    assert USER_B and USER_A
