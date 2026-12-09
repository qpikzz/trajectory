from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from trajectory_backend.errors import ApiError
from trajectory_backend.services.schedule import local_instant

SUBJECT = "/api/v1/curriculum/subjects"
SCHEDULE = "/api/v1/schedule"


def setup_entries(client, auth, headers):
    subject = client.post(SUBJECT, json={"name": "Mathematics", "priority_weight": 4}, cookies=auth, headers=headers)
    assert subject.status_code == 201, subject.text
    semester = client.post(
        SCHEDULE + "/semesters",
        json={"start_date": "2026-12-09", "end_date": "2027-01-15", "first_week_parity": "even"},
        cookies=auth, headers=headers,
    )
    assert semester.status_code == 201, semester.text
    return subject.json(), semester.json()


def pattern(subject, semester, **overrides):
    return {
        "subject_id": subject["id"], "semester_id": semester["id"], "weekday": 3,
        "start_time": "09:00", "end_time": "10:00", "parity": "even", **overrides,
    }


def get_week(client, auth, start="2026-12-07", end="2026-12-13"):
    response = client.get(SCHEDULE, params={"from": start, "to": end}, cookies=auth)
    assert response.status_code == 200, response.text
    return response.json()


def test_semester_parity_is_anchored_and_does_not_restart_at_new_year(client, auth_a, csrf_headers):
    subject, semester = setup_entries(client, auth_a, csrf_headers)
    for fields in (pattern(subject, semester), pattern(subject, semester, parity="odd"),
                   pattern(subject, semester, weekday=1, parity="every")):
        response = client.post(SCHEDULE + "/patterns", json=fields, cookies=auth_a, headers=csrf_headers)
        assert response.status_code == 201, response.text
    first = get_week(client, auth_a)["patterns"]
    assert [(item["date"], item["week_parity"]) for item in first] == [("2026-12-09", "even")]
    second = get_week(client, auth_a, "2026-12-14", "2026-12-20")["patterns"]
    assert [(item["date"], item["week_parity"]) for item in second] == [
        ("2026-12-14", "odd"), ("2026-12-16", "odd"),
    ]
    january = get_week(client, auth_a, "2027-01-04", "2027-01-10")["patterns"]
    assert [(item["date"], item["week_parity"]) for item in january] == [
        ("2027-01-04", "even"), ("2027-01-06", "even"),
    ]


def test_overlap_deadline_and_versioned_edit(client, auth_a, csrf_headers):
    subject, semester = setup_entries(client, auth_a, csrf_headers)
    for start, end in (("09:00", "10:00"), ("09:30", "11:00"), ("11:00", "12:00")):
        response = client.post(
            SCHEDULE + "/patterns", json=pattern(subject, semester, start_time=start, end_time=end),
            cookies=auth_a, headers=csrf_headers,
        )
        assert response.status_code == 201, response.text
    due = client.post(
        SCHEDULE + "/deadlines",
        json={"subject_id": subject["id"], "due_at": "2026-12-13T23:59", "title": "Project", "weight": 4},
        cookies=auth_a, headers=csrf_headers,
    )
    assert due.status_code == 201, due.text
    item = due.json()
    assert item["due_at"] == "2026-12-13T20:59:00+00:00"
    week = get_week(client, auth_a)
    assert [entry["conflict"] for entry in week["patterns"]] == [True, True, False]
    assert week["deadlines"][0]["id"] == item["id"]
    assert get_week(client, auth_a, "2026-12-14", "2026-12-20")["deadlines"] == []

    url = f"{SCHEDULE}/deadlines/{item['id']}"
    headers = {**csrf_headers, "If-Match": due.headers["etag"]}
    updated = client.patch(url, json={"title": "Updated deadline"}, cookies=auth_a, headers=headers)
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] == 2
    assert client.patch(url, json={"weight": 2}, cookies=auth_a, headers=headers).status_code == 409
    assert client.delete(f"{SUBJECT}/{subject['id']}", cookies=auth_a, headers=csrf_headers).status_code == 409
    assert client.delete(url, cookies=auth_a, headers=csrf_headers).status_code == 204


def test_owner_scope_and_csrf(client, auth_a, auth_b, csrf_headers):
    subject, semester = setup_entries(client, auth_a, csrf_headers)
    created = client.post(SCHEDULE + "/patterns", json=pattern(subject, semester), cookies=auth_a, headers=csrf_headers)
    assert created.status_code == 201, created.text
    foreign_id = created.json()["id"]
    assert client.get(SUBJECT, cookies=auth_b).json()["subjects"] == []
    assert get_week(client, auth_b)["patterns"] == []
    assert client.post(SCHEDULE + "/patterns", json=pattern(subject, semester), cookies=auth_b, headers=csrf_headers).status_code == 404
    assert client.delete(f"{SCHEDULE}/patterns/{foreign_id}", cookies=auth_b, headers=csrf_headers).status_code == 404
    assert client.patch(f"{SUBJECT}/{subject['id']}", json={"priority_weight": 3}, cookies=auth_b, headers=csrf_headers).status_code == 404
    assert client.delete(f"{SUBJECT}/{subject['id']}", cookies=auth_a).status_code == 403
    assert client.get(SUBJECT).status_code == 401


def test_invalid_clock_and_dst(client, auth_a, csrf_headers):
    subject, semester = setup_entries(client, auth_a, csrf_headers)
    invalid = client.post(
        SCHEDULE + "/patterns", json=pattern(subject, semester, end_time="08:59"),
        cookies=auth_a, headers=csrf_headers,
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "SCHEDULE_INVALID_INTERVAL"
    for value in (datetime(2026, 3, 29, 2, 30), datetime(2026, 10, 25, 2, 30)):
        with pytest.raises(ApiError, match="SCHEDULE_TIME_AMBIGUOUS"):
            local_instant(value, ZoneInfo("Europe/Berlin"))
