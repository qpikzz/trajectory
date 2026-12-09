from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from itertools import pairwise
from random import Random

from sqlalchemy import select

from trajectory_backend.auth_models import User
from trajectory_backend.onboarding_models import OnboardingAnswers, OnboardingProgress
from trajectory_backend.weekly_planner import Block, Day, Span, Work, build_week, validate_week

WEEK = {"from": "2026-12-07", "to": "2026-12-13"}
URL = "/api/v1/plan"


def minutes(value: int) -> timedelta:
    return timedelta(minutes=value)


def at(day: date, hour: int) -> datetime:
    return datetime.combine(day, time(hour), UTC)


def test_random_weeks_obey_capacity_busy_rest_breaks_and_deadlines():
    random = Random(811002)
    for _ in range(80):
        dates = [date(2026, 12, 7) + timedelta(days=index) for index in range(7)]
        days = [
            Day(day, Span(at(day, 7), at(day, 23)), (Span(at(day, 13), at(day, 14)),),
                30 if day == dates[-1] else random.choice([30, 45, 90, 180]))
            for day in dates
        ]
        starts = [at(random.choice(dates), random.randint(7, 22)) for _ in range(20)]
        busy = [Span(start, start + minutes(random.randint(30, 150))) for start in starts]
        work = [
            Work(str(index), "subject", str(index), random.choice([20, 30, 45, 60]), random.random(),
                 at(random.choice(dates), random.randint(7, 23)) if index % 2 else None)
            for index in range(40)
        ]
        placed, backlog = build_week(days, busy, work, 10)
        assert build_week(days, list(reversed(busy)), list(reversed(work)), 10) == (placed, backlog)
        assert not validate_week(days, busy, placed, work, 10, 30)
        assert {block.work.id for block in placed}.isdisjoint(item.id for item in backlog)
        assert len(placed) + len(backlog) == len(work)
        for day in days:
            blocks = [block for block in placed if block.day == day.date]
            assert sum(block.work.minutes for block in blocks) <= day.capacity
            for first, second in pairwise(blocks):
                assert second.period.start - first.period.end >= minutes(10)
            for block in blocks:
                assert day.daytime.start <= block.period.start < block.period.end <= day.daytime.end
                assert all(not block.period.overlaps(window) for window in busy + list(day.rests))
                assert block.work.due is None or block.period.end <= block.work.due


def test_validator_detects_violation_rule_ids():
    value = date(2026, 12, 7)
    daytime = Span(at(value, 7), at(value, 23))
    rest = Span(at(value, 13), at(value, 14))
    busy = [Span(at(value, 6), at(value, 9))]
    day = Day(value, daytime, (rest,), 30)
    work = Work("one", "subject", "One", 60, 1)
    block = Block(work, value, Span(at(value, 6), at(value, 8)))
    overlapping = Block(Work("other", "foreign", "Other", 30, 1), value, Span(at(value, 7), at(value, 7) + minutes(30)))
    pinned = Block(work, value, Span(at(value, 9), at(value, 10)))
    assert validate_week([day], busy, [block, overlapping], [work], 10, 30, (pinned,)) == [
        "PLAN-H01", "PLAN-H02", "PLAN-H03", "PLAN-H04", "PLAN-H05", "PLAN-H06", "PLAN-H07",
    ]


def seed_inputs(client, auth, headers):
    async def study_time():
        async with client.app.state.sessionmaker.begin() as session:
            user_id = await session.scalar(select(User.id).where(User.username == "owner_a"))
            session.add(OnboardingProgress(user_id=user_id, status="completed", attempt=2))
            session.add_all([
                OnboardingAnswers(user_id=user_id, attempt=1, study_time="h3_4"),
                OnboardingAnswers(user_id=user_id, attempt=2, study_time="lt_1h"),
            ])

    client.portal.call(study_time)

    def create(path, body):
        response = client.post("/api/v1" + path, json=body, cookies=auth, headers=headers)
        assert response.status_code == 201, response.text
        return response.json()

    subject = create("/curriculum/subjects", {"name": "Mathematics", "priority_weight": 4})
    semester = create("/schedule/semesters", {
        "start_date": "2026-12-01", "end_date": "2027-01-31", "first_week_parity": "odd",
    })
    create("/schedule/patterns", {
        "subject_id": subject["id"], "semester_id": semester["id"], "weekday": 1,
        "start_time": "07:00", "end_time": "11:00", "parity": "even",
    })
    deadline = create("/schedule/deadlines", {
        "subject_id": subject["id"], "due_at": "2026-12-07T08:30", "title": "Already blocked", "weight": 5,
    })
    create("/schedule/deadlines", {
        "subject_id": subject["id"], "due_at": "2026-12-07T15:00", "title": "Problem set", "weight": 4,
    })
    return subject, deadline


def test_weekly_plan_is_previewed_confirmed_and_owner_scoped(client, auth_a, auth_b, csrf_headers):
    subject, deadline = seed_inputs(client, auth_a, csrf_headers)
    generated = client.post(URL + "/generate", json={**WEEK, "horizon": "week", "base_version": 0},
                            cookies=auth_a, headers=csrf_headers)
    assert generated.status_code == 202, generated.text
    proposal = generated.json()
    assert proposal["daily_max_minutes"] == 45
    assert [item["id"] for item in proposal["unscheduled_tasks"]] == [deadline["id"]]
    assert len(proposal["tasks"]) == 1
    task = proposal["tasks"][0]
    assert task["subject_id"] == subject["id"]
    assert task["starts_at"] == "2026-12-07T11:00:00+03:00"
    assert all(rule["passed"] for rule in proposal["rule_results"])
    url = URL + "/proposals/" + proposal["proposal_id"]
    assert client.get(url, cookies=auth_b).status_code == 404
    assert client.get(URL, params=WEEK, cookies=auth_a).json()["tasks"] == []
    headers = {**csrf_headers, "If-Match": generated.headers["etag"]}
    assert client.post(url + "/confirm", cookies=auth_b, headers=headers).status_code == 404
    assert client.post(url + "/confirm", cookies=auth_a, headers=csrf_headers).status_code == 409
    saved = client.post(url + "/confirm", cookies=auth_a, headers=headers)
    assert saved.status_code == 200, saved.text
    assert saved.json()["version"] == 1
    assert client.get(URL, params=WEEK, cookies=auth_a).json()["tasks"] == [task]
    assert client.get(URL, params=WEEK, cookies=auth_b).json()["tasks"] == []


def test_edited_inputs_require_regeneration_and_rejection_keeps_saved_plan(client, auth_a, csrf_headers):
    subject, _ = seed_inputs(client, auth_a, csrf_headers)

    def generate(version):
        result = client.post(URL + "/generate", json={**WEEK, "horizon": "week", "base_version": version},
                             cookies=auth_a, headers=csrf_headers)
        assert result.status_code == 202, result.text
        return URL + "/proposals/" + result.json()["proposal_id"], {**csrf_headers, "If-Match": result.headers["etag"]}

    first, headers = generate(0)
    assert client.post(first + "/confirm", cookies=auth_a, headers=headers).status_code == 200
    second, headers = generate(1)
    changed = client.patch("/api/v1/curriculum/subjects/" + subject["id"], json={"name": "Algebra"},
                           cookies=auth_a, headers={**csrf_headers, "If-Match": '"1"'})
    assert changed.status_code == 200, changed.text
    assert client.post(second + "/confirm", cookies=auth_a, headers=headers).status_code == 409
    assert client.post(second + "/reject", cookies=auth_a, headers=headers).status_code == 204
    saved = client.get(URL, params=WEEK, cookies=auth_a).json()
    assert saved["version"] == 1 and saved["tasks"][0]["subject_name"] == "Mathematics"
