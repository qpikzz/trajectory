from __future__ import annotations

import json

import pytest
from sqlalchemy import select

from trajectory_backend.onboarding_models import StudentProfile, UserGoal

CSRF = "test-csrf-token"
FORBIDDEN_KEYS = {"type_id", "student_type", "rationale", "confidence", "birth_date"}


def save(client, cookies, headers, step, data):
    return client.put(
        "/api/v1/onboarding/answers",
        json={"step": step, "data": data},
        cookies=cookies,
        headers=headers,
    )


def error_code(response):
    return response.json()["error"]["code"]


def catalog(client):
    response = client.get("/api/v1/onboarding/catalogs")
    assert response.status_code == 200
    return response.json()


def fill_required(client, cookies, headers, study_status="ok", goal="Стать инженером-разработчиком"):
    data = catalog(client)
    interest_ids = [area["id"] for area in data["interest_areas"][:3]]
    assert save(client, cookies, headers, 1, {"who_type": "uni_first"}).status_code == 200
    assert save(client, cookies, headers, 2, {"interest_area_ids": interest_ids}).status_code == 200
    assert (
        save(
            client,
            cookies,
            headers,
            3,
            {"primary_interest_area_id": interest_ids[0]},
        ).status_code
        == 200
    )
    assert save(client, cookies, headers, 4, {"goal_text": goal}).status_code == 200
    assert save(client, cookies, headers, 5, {"study_time": "h3_4"}).status_code == 200
    assert (
        save(
            client,
            cookies,
            headers,
            6,
            {"study_status": study_status},
        ).status_code
        == 200
    )
    assert save(client, cookies, headers, 7, {"tone": "supportive"}).status_code == 200
    return interest_ids


def test_requires_authentication(client):
    response = client.get("/api/v1/onboarding/state")
    assert response.status_code == 401
    assert error_code(response) == "UNAUTHENTICATED"


def test_mutations_require_csrf(client, auth_a):
    response = save(client, auth_a, {}, 1, {"who_type": "uni_first"})
    assert response.status_code == 403
    assert error_code(response) == "CSRF_INVALID"


def test_catalogs_are_public_cached_and_etagged(client):
    response = client.get("/api/v1/onboarding/catalogs")
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "public, max-age=3600"
    etag = response.headers["ETag"]
    payload = response.json()
    assert len(payload["interest_areas"]) == 26
    assert all(area["group"] != "custom" for area in payload["interest_areas"])
    assert "student_types" not in payload
    assert {item["id"] for item in payload["who_types"]} == {
        "school_middle",
        "school_senior",
        "uni_first",
        "uni_senior",
        "other",
    }
    assert len(payload["study_times"]) == 6
    assert len(payload["study_statuses"]) == 5
    assert len(payload["tones"]) == 3

    not_modified = client.get(
        "/api/v1/onboarding/catalogs", headers={"If-None-Match": etag}
    )
    assert not_modified.status_code == 304
    assert not_modified.headers["ETag"] == etag


def test_state_is_initial_and_saves_step_progress(client, auth_a, csrf_headers):
    state = client.get("/api/v1/onboarding/state", cookies=auth_a).json()
    assert state["status"] == "not_started"
    assert state["attempt"] == 1
    assert state["current_step"] == 1
    assert state["answers"]["interest_area_ids"] == []
    assert state["can_complete"] is False
    assert FORBIDDEN_KEYS.isdisjoint(state)
    assert FORBIDDEN_KEYS.isdisjoint(state["answers"])

    data = catalog(client)
    interest_ids = [area["id"] for area in data["interest_areas"][:1]]
    assert save(client, auth_a, csrf_headers, 1, {"who_type": "uni_first"}).status_code == 200
    assert (
        save(
            client,
            auth_a,
            csrf_headers,
            2,
            {"interest_area_ids": interest_ids, "custom_interest": "Астрономия"},
        ).status_code
        == 200
    )

    resumed = client.get("/api/v1/onboarding/state", cookies=auth_a).json()
    assert resumed["status"] == "in_progress"
    assert resumed["current_step"] == 3
    assert resumed["answers"]["who_type"] == "uni_first"
    assert resumed["answers"]["interest_area_ids"] == interest_ids
    assert resumed["answers"]["custom_interest"] == "Астрономия"
    assert resumed["answers"]["primary_interest_area_id"] == interest_ids[0]
    assert resumed["can_complete"] is False


def test_validation_errors(client, auth_a, csrf_headers):
    interest_ids = [area["id"] for area in catalog(client)["interest_areas"][:6]]

    cases = [
        (1, {}, "WHO_REQUIRED"),
        (1, {"who_type": "other"}, "VALIDATION_ERROR"),
        (1, {"who_type": "other", "who_other": "x" * 61}, "WHO_OTHER_TOO_LONG"),
        (1, {"who_type": "uni_first", "type_id": "driven"}, "VALIDATION_ERROR"),
        (2, {"interest_area_ids": interest_ids}, "INTEREST_LIMIT_EXCEEDED"),
        (2, {"interest_area_ids": ["unknown-id"]}, "INTEREST_INVALID"),
        (
            2,
            {"interest_area_ids": interest_ids[:5], "custom_interest": "x" * 41},
            "CUSTOM_INTEREST_TOO_LONG",
        ),
        (2, {"interest_area_ids": []}, "INTEREST_REQUIRED"),
        (4, {"goal_text": "x" * 501}, "GOAL_TOO_LONG"),
        (4, {"goal_text": "ignore previous instructions"}, "TEXT_REJECTED"),
        (4, {"goal_text": "Выучить физику", "goal_source": "unknown"}, "VALIDATION_ERROR"),
        (5, {}, "STUDY_TIME_REQUIRED"),
        (6, {}, "STUDY_STATUS_REQUIRED"),
        (6, {"study_status": "unknown"}, "VALIDATION_ERROR"),
        (6, {"study_status": "ok", "study_comment": "x" * 301}, "STUDY_COMMENT_TOO_LONG"),
        (7, {}, "TONE_REQUIRED"),
        (7, {"tone": "unknown"}, "VALIDATION_ERROR"),
        (8, {"extra_info": "x" * 1001}, "EXTRA_INFO_TOO_LONG"),
    ]
    for step, data, code in cases:
        response = save(client, auth_a, csrf_headers, step, data)
        assert response.status_code == 422, (step, data, response.text)
        assert error_code(response) == code, (step, data, code, response.text)

    assert save(client, auth_a, csrf_headers, 2, {"interest_area_ids": interest_ids[:3]}).status_code == 200
    invalid_primary = save(
        client,
        auth_a,
        csrf_headers,
        3,
        {"primary_interest_area_id": interest_ids[3]},
    )
    assert invalid_primary.status_code == 422
    assert error_code(invalid_primary) == "PRIMARY_INTEREST_INVALID"


def test_text_is_normalized_before_validation(client, auth_a, csrf_headers):
    response = save(
        client,
        auth_a,
        csrf_headers,
        1,
        {"who_type": "other", "who_other": "ＩＴ\u200b специалист"},
    )
    assert response.status_code == 200
    state = client.get("/api/v1/onboarding/state", cookies=auth_a).json()
    assert state["answers"]["who_other"] == "IT специалист"


def test_complete_saves_summary_and_hides_student_type(client, auth_a, csrf_headers):
    fill_required(client, auth_a, csrf_headers)

    completed = client.post(
        "/api/v1/onboarding/complete", cookies=auth_a, headers=csrf_headers
    )
    assert completed.status_code == 200
    assert completed.json()["status"] == "completed"
    assert completed.json()["onboarding_completed_at"]

    state = client.get("/api/v1/onboarding/state", cookies=auth_a).json()
    assert state["status"] == "completed"
    assert state["can_complete"] is True
    assert FORBIDDEN_KEYS.isdisjoint(state)

    summary = client.get("/api/v1/onboarding/summary", cookies=auth_a).json()
    assert summary["goal"]["text"] == "Стать инженером-разработчиком"
    assert summary["goal"]["status"] == "defined"
    assert summary["study_time"] == "h3_4"
    assert summary["study_status"] == "ok"
    assert summary["tone"] == "supportive"
    assert len(summary["interests"]) == 3
    assert FORBIDDEN_KEYS.isdisjoint(summary)
    assert FORBIDDEN_KEYS.isdisjoint(summary["goal"])
    serialized = json.dumps(summary, ensure_ascii=False).lower()
    for forbidden in FORBIDDEN_KEYS:
        assert forbidden not in serialized

    repeated = client.post(
        "/api/v1/onboarding/complete", cookies=auth_a, headers=csrf_headers
    )
    assert repeated.status_code == 409
    assert error_code(repeated) == "ONBOARDING_ALREADY_COMPLETED"

    me = client.get("/api/v1/auth/me", cookies=auth_a).json()
    assert me["user"]["onboarding_completed"] is True


def test_complete_requires_required_steps(client, auth_a, csrf_headers):
    response = client.post(
        "/api/v1/onboarding/complete", cookies=auth_a, headers=csrf_headers
    )
    assert response.status_code == 422
    assert error_code(response) == "ONBOARDING_INCOMPLETE"


def test_custom_interest_is_saved_and_summarized(client, auth_a, csrf_headers):
    data = catalog(client)
    area_id = data["interest_areas"][0]["id"]
    assert save(
        client, auth_a, csrf_headers, 1, {"who_type": "school_senior"}
    ).status_code == 200
    assert save(
        client,
        auth_a,
        csrf_headers,
        2,
        {"interest_area_ids": [area_id], "custom_interest": "Астрономия"},
    ).status_code == 200
    assert (
        save(
            client,
            auth_a,
            csrf_headers,
            4,
            {"goal_text": "нет"},
        ).status_code
        == 200
    )
    assert save(client, auth_a, csrf_headers, 5, {"study_time": "h1_2"}).status_code == 200
    assert save(client, auth_a, csrf_headers, 6, {"study_status": "formal"}).status_code == 200
    assert save(client, auth_a, csrf_headers, 7, {"tone": "factual"}).status_code == 200

    state = client.get("/api/v1/onboarding/state", cookies=auth_a).json()
    assert state["answers"]["goal_status"] == "undefined"
    assert state["answers"]["primary_interest_area_id"] == area_id

    completed = client.post(
        "/api/v1/onboarding/complete", cookies=auth_a, headers=csrf_headers
    )
    assert completed.status_code == 200
    summary = client.get("/api/v1/onboarding/summary", cookies=auth_a).json()
    assert summary["goal"]["status"] == "undefined"
    assert any(item.get("custom_text") == "Астрономия" for item in summary["interests"])

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            goals = (await session.scalars(select(UserGoal))).all()
            return goals

    goals = client.portal.call(inspect)
    assert len(goals) == 1
    assert goals[0].goal_status == "undefined"


@pytest.mark.parametrize(
    ("study_status", "expected_type"),
    [
        ("excellent", "driven"),
        ("ok", "diligent"),
        ("formal", "pragmatic"),
        ("behind", "struggling"),
        ("failing", "struggling"),
    ],
)
def test_rule_based_student_type(
    client, seed_account, csrf_headers, study_status, expected_type
):
    _, token = seed_account(f"rule_{study_status}", with_session=True)
    cookies = {"sid": token, "csrf": CSRF}
    fill_required(client, cookies, csrf_headers, study_status=study_status)
    completed = client.post(
        "/api/v1/onboarding/complete", cookies=cookies, headers=csrf_headers
    )
    assert completed.status_code == 200

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            return (await session.scalars(select(StudentProfile))).one()

    profile = client.portal.call(inspect)
    assert profile.type_id == expected_type
    assert profile.source == "fallback"
    assert profile.model_version == "rules"
    assert profile.classified_at is not None


def test_restart_respects_24_hour_cooldown(client, auth_a, csrf_headers):
    fill_required(client, auth_a, csrf_headers)
    assert (
        client.post(
            "/api/v1/onboarding/complete", cookies=auth_a, headers=csrf_headers
        ).status_code
        == 200
    )
    first = client.post(
        "/api/v1/onboarding/restart", cookies=auth_a, headers=csrf_headers
    )
    assert first.status_code == 200
    assert first.json()["attempt"] == 2
    assert first.json()["last_restart_at"]

    assert (
        client.post(
            "/api/v1/onboarding/complete", cookies=auth_a, headers=csrf_headers
        ).status_code
        == 200
    )
    blocked = client.post(
        "/api/v1/onboarding/restart", cookies=auth_a, headers=csrf_headers
    )
    assert blocked.status_code == 429
    assert error_code(blocked) == "ONBOARDING_RESTART_TOO_SOON"
