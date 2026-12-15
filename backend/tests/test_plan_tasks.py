from __future__ import annotations

from datetime import date

import pytest

from trajectory_backend.services import plan_tasks

from .conftest import USER_A

PLAN = "/api/v1/plan"


def seed_tasks(client, tasks):
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            await plan_tasks.replace_week_tasks(session, USER_A, date(2026, 12, 14), {
                "week_start": "2026-12-14", "tasks": tasks,
            })

    client.portal.call(run)


def tasks_fixture():
    return [
        {
            "id": "11111111-1111-1111-1111-111111111111", "subject_id": "subject-a", "kind": "study",
            "starts_at": "2026-12-14T09:00:00+03:00", "ends_at": "2026-12-14T09:30:00+03:00",
            "estimated_minutes": 30, "status": "todo", "source": "system",
            "is_pinned": False, "version": 1,
        },
        {
            "id": "22222222-2222-2222-2222-222222222222", "subject_id": "subject-b", "kind": "study",
            "starts_at": "2026-12-15T10:00:00+03:00", "ends_at": "2026-12-15T10:30:00+03:00",
            "estimated_minutes": 30, "status": "todo", "source": "system",
            "is_pinned": False, "version": 1,
        },
    ]


def test_month_view_returns_tasks_and_budgets(client, auth_a):
    seed_tasks(client, tasks_fixture())
    response = client.get(
        PLAN, params={"view": "month", "from": "2026-12-14", "to": "2026-12-20"}, cookies=auth_a,
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["horizon"] == "month"
    assert {task["id"] for task in payload["tasks"]} == {
        "11111111-1111-1111-1111-111111111111",
        "22222222-2222-2222-2222-222222222222",
    }
    assert payload["week_budgets"]


def test_patch_pin_status_and_rollback(client, auth_a, csrf_headers):
    seed_tasks(client, tasks_fixture())
    task = client.get(
        PLAN, params={"view": "month", "from": "2026-12-14", "to": "2026-12-20"}, cookies=auth_a,
    ).json()["tasks"][0]
    headers = {**csrf_headers, "If-Match": task["etag"]}
    updated = client.patch(
        f"{PLAN}/tasks/{task['id']}",
        json={"is_pinned": True, "actual_minutes": 20}, cookies=auth_a, headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["is_pinned"] is True
    assert updated.json()["version"] == task["version"] + 1

    rolled = client.post(
        f"{PLAN}/tasks/{task['id']}/rollback",
        cookies=auth_a, headers={**csrf_headers, "If-Match": updated.json()["etag"]},
    )
    assert rolled.status_code == 200, rolled.text
    assert rolled.json()["is_pinned"] is False
    assert rolled.json()["version"] == task["version"] + 2


def test_patch_rejects_night_and_over_capacity(client, auth_a, csrf_headers):
    seed_tasks(client, tasks_fixture())
    tasks = client.get(
        PLAN, params={"view": "month", "from": "2026-12-14", "to": "2026-12-20"}, cookies=auth_a,
    ).json()["tasks"]
    first = tasks[0]
    night = client.patch(
        f"{PLAN}/tasks/{first['id']}",
        json={"starts_at": "2026-12-14T23:30:00+03:00", "ends_at": "2026-12-15T00:00:00+03:00"},
        cookies=auth_a, headers={**csrf_headers, "If-Match": first["etag"]},
    )
    assert night.status_code == 409
    assert night.json()["error"]["fields"]["rule_id"] == "PLAN-H04"

    client.app.state.settings.plan_daily_max_minutes = 30
    second = tasks[1]
    overlap = client.patch(
        f"{PLAN}/tasks/{second['id']}",
        json={"starts_at": "2026-12-14T11:00:00+03:00", "ends_at": "2026-12-14T11:30:00+03:00"},
        cookies=auth_a, headers={**csrf_headers, "If-Match": second["etag"]},
    )
    assert overlap.status_code == 409
    assert overlap.json()["error"]["fields"]["rule_id"] == "PLAN-H03"


def test_complete_marks_done_without_confirmation(client, auth_a, csrf_headers):
    seed_tasks(client, tasks_fixture())
    task = client.get(
        PLAN, params={"view": "month", "from": "2026-12-14", "to": "2026-12-20"}, cookies=auth_a,
    ).json()["tasks"][0]
    done = client.post(
        f"{PLAN}/tasks/{task['id']}/complete",
        json={"actual_minutes": 25}, cookies=auth_a,
        headers={**csrf_headers, "If-Match": task["etag"]},
    )
    assert done.status_code == 200, done.text
    payload = done.json()
    assert payload["status"] == "done"
    assert payload["actual_minutes"] == 25
    assert payload["mini_check_required"] is True
    assert payload["reason"] == "KNOWLEDGE_CHECK_UNAVAILABLE"

    check = client.post(
        f"{PLAN}/tasks/{task['id']}/mini-check", cookies=auth_a, headers=csrf_headers,
    )
    assert check.status_code == 409
    assert check.json()["error"]["code"] == "PLAN_MASTERY_CHECK_REQUIRED"


def test_stale_etag_is_rejected(client, auth_a, csrf_headers):
    seed_tasks(client, tasks_fixture())
    task = client.get(
        PLAN, params={"view": "month", "from": "2026-12-14", "to": "2026-12-20"}, cookies=auth_a,
    ).json()["tasks"][0]
    response = client.patch(
        f"{PLAN}/tasks/{task['id']}", json={"is_pinned": True}, cookies=auth_a,
        headers={**csrf_headers, "If-Match": '"wrong:1"'},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "PLAN_VERSION_CONFLICT"
