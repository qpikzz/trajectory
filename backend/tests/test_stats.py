from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo

from sqlalchemy import select

from trajectory_backend.document_models import StoredDocument
from trajectory_backend.knowledge_models import CheckAttempt, CheckSession, TopicMastery
from trajectory_backend.models import Note, NoteLink, StorageNode, utcnow
from trajectory_backend.plan_models import PlanTask, StudyPlan
from trajectory_backend.schedule_models import Subject
from trajectory_backend.services import stats as stats_service
from trajectory_backend.stats_models import DailyActivity, DailyActivityEvent, PlanRestReport, StatsCache
from trajectory_backend.weekly_plan_model import WeeklyPlan

from .conftest import CSRF, USER_A, USER_B

STATS = "/api/v1/stats"
ZONE = ZoneInfo("Europe/Moscow")


def today_local() -> date:
    return datetime.now(UTC).astimezone(ZONE).date()


def seed_plan_task(
    client, user_id: str, *, confirmed: bool = True, evidence_id: str | None = "evidence-1",
    kind: str = "study", minutes: int = 30, actual: int | None = None,
    day: date | None = None, task_id: str = "task-1",
) -> None:
    day = day or today_local()
    starts = datetime.combine(day, datetime.min.time(), tzinfo=ZONE) + timedelta(hours=10)
    ends = starts + timedelta(minutes=minutes)

    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            plan = await session.scalar(
                select(StudyPlan).where(StudyPlan.user_id == user_id, StudyPlan.horizon == "week")
            )
            if plan is None:
                plan = StudyPlan(user_id=user_id, horizon="week", start_date=day - timedelta(days=day.weekday()),
                                 end_date=day - timedelta(days=day.weekday()) + timedelta(days=6))
                session.add(plan)
                await session.flush()
            session.add(PlanTask(
                id=task_id, plan_id=plan.id, user_id=user_id, kind=kind,
                starts_at=starts.astimezone(UTC), ends_at=ends.astimezone(UTC),
                estimated_minutes=minutes, actual_minutes=actual,
                status="confirmed" if confirmed else "todo",
                evidence_attempt_id=evidence_id if confirmed else None,
                version=2 if confirmed else 1,
            ))

    client.portal.call(run)


def seed_check_attempt(
    client, user_id: str, attempt_id: str, *, topic_ids: list[str] | None = None,
    score: float = 0.75, when: datetime | None = None, session_id: str | None = None,
) -> None:
    when = when or utcnow()
    session_id = session_id or f"session-{attempt_id}"

    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(CheckSession(
                id=session_id, user_id=user_id, topic_ids=topic_ids or [], source="manual",
                status="completed", version=1, created_at=when, expires_at=when + timedelta(hours=1),
                completed_at=when,
            ))
            await session.flush()
            session.add(CheckAttempt(
                id=attempt_id, session_id=session_id, user_id=user_id, score=score,
                source_hash="a" * 64, result={"questions": []}, created_at=when,
            ))

    client.portal.call(run)


def seed_rest_week(client, user_id: str, day: date) -> str:
    week_start = day - timedelta(days=day.weekday())

    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(WeeklyPlan(
                user_id=user_id, week_start=week_start, version=1,
                confirmed={"tasks": [], "rest_windows": [
                    {"date": day.isoformat(), "start": f"{day.isoformat()}T13:00:00+03:00",
                     "end": f"{day.isoformat()}T14:00:00+03:00"},
                ]},
            ))

    client.portal.call(run)
    return stats_service.rest_window_key(week_start, 0)


def seed_material(client, user_id: str, *, subject_id: str = "subject-1") -> str:
    topic_id = str(uuid5(NAMESPACE_URL, f"trajectory:knowledge:{subject_id}:doc-1"))

    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(Subject(id=subject_id, user_id=user_id, name="Geometry", priority_weight=3))
            node = StorageNode(
                id="node-1", user_id=user_id, kind="document", display_name="Geometry notes",
                tags=[], subject_ids=[subject_id], version=1,
            )
            session.add(node)
            await session.flush()
            session.add(StoredDocument(
                id="doc-1", node_id=node.id, user_id=user_id, document_type="textbook",
                media_type="text/markdown", extension="md", size_bytes=10, checksum="b" * 64,
                status="ready", extracted_text="Geometry", indexed=True,
            ))
            session.add(TopicMastery(
                user_id=user_id, topic_id=topic_id, value=0.8, qualified_checks=2,
                last_qualified_at=utcnow(), last_checked_at=utcnow(),
                next_review_at=utcnow() + timedelta(days=3), review_step=1, version=1,
            ))

    client.portal.call(run)
    return topic_id


def test_new_user_stats_return_empty_states(client, auth_a):
    response = client.get(STATS + "/summary", cookies=auth_a, params={"period": "week"})
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "period": "week", "timezone": "Europe/Moscow", "mastery_average": None,
        "assessed_topics": 0, "total_topics": 0, "weekly_completion": 0.0,
        "reported_rest_adherence": None, "learning_streak_days": 0,
    }

    activity = client.get(STATS + "/activity", cookies=auth_a).json()
    assert activity["timezone"] == "Europe/Moscow"
    assert len(activity["days"]) == 364
    assert all(day["count"] == 0 for day in activity["days"])

    assert client.get(STATS + "/note-graph", cookies=auth_a).json() == {
        "nodes": [], "edges": [], "truncated": False,
    }
    assert client.get(STATS + "/mastery", cookies=auth_a).json()["topics"] == []
    assert client.get(STATS + "/check-trend", cookies=auth_a).json() == {"points": []}


def test_activity_uses_only_confirmed_evidence_and_is_idempotent(client, auth_a, auth_b):
    seed_plan_task(client, USER_A, confirmed=True, evidence_id="evidence-a", task_id="task-a")
    seed_plan_task(client, USER_A, confirmed=False, task_id="task-todo")
    seed_check_attempt(client, USER_A, "evidence-a")
    seed_check_attempt(client, USER_A, "attempt-standalone")
    seed_plan_task(client, USER_B, confirmed=True, evidence_id="evidence-b", task_id="task-b")
    seed_check_attempt(client, USER_B, "evidence-b")

    first = client.get(STATS + "/activity", cookies=auth_a, params={"weeks": 4}).json()
    counts = {day["date"]: day["count"] for day in first["days"]}
    assert counts[today_local().isoformat()] == 2
    assert sum(counts.values()) == 2

    again = client.get(STATS + "/activity", cookies=auth_a, params={"weeks": 4}).json()
    assert again == first

    other = client.get(STATS + "/activity", cookies=auth_b, params={"weeks": 4}).json()
    assert {day["date"]: day["count"] for day in other["days"]}[today_local().isoformat()] == 1

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            rows = (await session.scalars(
                select(DailyActivityEvent).where(DailyActivityEvent.user_id == USER_A)
            )).all()
            activity = (await session.scalars(
                select(DailyActivity).where(DailyActivity.user_id == USER_A)
            )).all()
            return {(row.source_type, row.source_id) for row in rows}, len(activity)

    events, activity_rows = client.portal.call(inspect)
    assert events == {("plan_task", "task-a"), ("check_attempt", "attempt-standalone")}
    assert activity_rows == 1


def test_summary_streak_mastery_completion_and_cache_isolation(client, auth_a, auth_b):
    today = today_local()
    yesterday = today - timedelta(days=1)
    topic_id = seed_material(client, USER_A)
    seed_plan_task(client, USER_A, confirmed=True, evidence_id="evidence-1", task_id="task-1")
    seed_plan_task(client, USER_A, confirmed=False, task_id="task-2", evidence_id=None)
    seed_check_attempt(client, USER_A, "evidence-1", topic_ids=[topic_id], when=utcnow())
    seed_check_attempt(client, USER_A, "yesterday-attempt", topic_ids=[topic_id],
                       when=datetime.combine(yesterday, datetime.min.time(), tzinfo=ZONE)
                       + timedelta(hours=12))

    summary = client.get(STATS + "/summary", cookies=auth_a, params={"period": "week"}).json()
    assert summary["mastery_average"] == 0.8
    assert summary["assessed_topics"] == 1 and summary["total_topics"] == 1
    assert summary["weekly_completion"] == 0.5
    assert summary["learning_streak_days"] == 2
    assert summary["reported_rest_adherence"] is None

    other = client.get(STATS + "/summary", cookies=auth_b, params={"period": "week"}).json()
    assert other["mastery_average"] is None
    assert other["learning_streak_days"] == 0

    async def cache_rows():
        async with client.app.state.sessionmaker() as session:
            return (await session.scalars(select(StatsCache))).all()

    cached = client.portal.call(cache_rows)
    assert {row.user_id for row in cached} == {USER_A, USER_B}

    mastery = client.get(STATS + "/mastery", cookies=auth_a, params={"period": "week"}).json()
    assert mastery["subjects"] == [
        {"subject_id": "subject-1", "mastery": 0.8, "assessed_topics": 1, "total_topics": 1},
    ]
    assert mastery["topics"][0]["trend"] is None
    assert mastery["topics"][0]["coverage"] == 1
    assert mastery["next_cursor"] is None

    trend = client.get(STATS + "/check-trend", cookies=auth_a, params={"period": "week"}).json()
    assert len(trend["points"]) == 2
    assert all(set(point) == {"date", "score", "mastery", "attempt_count"} for point in trend["points"])
    assert all(point["attempt_count"] == 1 for point in trend["points"])

    b_mastery = client.get(STATS + "/mastery", cookies=auth_b, params={"subject_id": "subject-1"})
    assert b_mastery.status_code == 404


def test_plan_actual_reports_unknown_actual_as_null(client, auth_a):
    today = today_local()
    seed_plan_task(client, USER_A, confirmed=False, task_id="task-1", minutes=30, actual=None,
                   evidence_id=None)
    seed_plan_task(client, USER_A, confirmed=True, task_id="task-2", minutes=30, actual=45,
                   evidence_id="evidence-2")
    seed_check_attempt(client, USER_A, "evidence-2")

    response = client.get(STATS + "/plan-actual", cookies=auth_a, params={
        "from": today.isoformat(), "to": (today + timedelta(days=1)).isoformat(),
    })
    assert response.status_code == 200, response.text
    days = response.json()["days"]
    assert days[0] == {
        "date": today.isoformat(), "planned_minutes": 60, "reported_actual_minutes": 45,
        "completed_tasks": 1, "confirmed_tasks": 1,
    }
    assert days[1]["planned_minutes"] == 0
    assert days[1]["reported_actual_minutes"] is None


def test_rest_self_report_requires_ownership_csrf_and_version(client, auth_a, auth_b, csrf_headers):
    report_id = seed_rest_week(client, USER_A, today_local())
    path = STATS + "/rest-reports/" + report_id

    assert client.put(path, cookies=auth_a, json={"kept": True}).status_code == 403
    unauthorized = client.put(path, cookies=auth_b, headers=csrf_headers, json={"kept": True})
    assert unauthorized.status_code == 404
    assert client.put(STATS + "/rest-reports/unknown", cookies=auth_a, headers=csrf_headers,
                      json={"kept": True}).status_code == 404

    first = client.put(path, cookies=auth_a, headers={**csrf_headers, "If-Match": '"0"'},
                       json={"kept": True})
    assert first.status_code == 200, first.text
    assert first.json()["kept"] is True
    assert first.json()["plan_task_id"] == report_id
    assert first.headers["etag"] == '"1"'

    stale = client.put(path, cookies=auth_a, headers={**csrf_headers, "If-Match": '"0"'},
                       json={"kept": False})
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "STATS_VERSION_CONFLICT"

    summary = client.get(STATS + "/summary", cookies=auth_a, params={"period": "week"}).json()
    assert summary["reported_rest_adherence"] == 1.0

    corrected = client.put(path, cookies=auth_a, headers={**csrf_headers, "If-Match": '"1"'},
                           json={"kept": False})
    assert corrected.status_code == 200
    assert corrected.headers["etag"] == '"2"'
    summary = client.get(STATS + "/summary", cookies=auth_a, params={"period": "week"}).json()
    assert summary["reported_rest_adherence"] == 0.0

    async def rows():
        async with client.app.state.sessionmaker() as session:
            return (await session.scalars(select(PlanRestReport))).all()

    reports = client.portal.call(rows)
    assert len(reports) == 1 and reports[0].kept is False and reports[0].version == 2


def seed_graph(client, user_id: str) -> dict[str, str]:
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            for node_id, kind, name, subject_ids in (
                ("src-node", "note", "Source", []),
                ("dst-node", "note", "Target", []),
                ("doc-node", "document", "Course PDF", ["subject-1"]),
            ):
                session.add(StorageNode(
                    id=node_id, user_id=user_id, kind=kind, display_name=name,
                    tags=[], subject_ids=subject_ids, version=1,
                ))
            await session.flush()
            session.add(Note(id="note-src", user_id=user_id, storage_node_id="src-node",
                             title="Source note", markdown="secret body", version=1))
            session.add(Note(id="note-dst", user_id=user_id, storage_node_id="dst-node",
                             title="Target note", markdown="secret body", version=1))
            session.add(NoteLink(id="link-1", source_note_id="note-src", user_id=user_id,
                                 target_id="note-dst", target_type="note", status="ok"))
            session.add(NoteLink(id="link-2", source_note_id="note-src", user_id=user_id,
                                 target_id="doc-node", target_type="document", status="ok"))
            session.add(NoteLink(id="link-3", source_note_id="note-src", user_id=user_id,
                                 target_id=None, target_type="note", status="broken"))

    client.portal.call(run)
    return {"source": "note-src", "target": "note-dst", "document": "doc-node"}


def test_graph_includes_unlinked_notes_only_for_their_owner(client, auth_a, auth_b, csrf_headers):
    response = client.post("/api/v1/notes", cookies=auth_a, headers=csrf_headers,
                           json={"title": "Standalone", "markdown": ""})
    assert response.status_code == 201
    graph = client.get(STATS + "/note-graph", cookies=auth_a).json()
    assert graph["edges"] == []
    assert [node["id"] for node in graph["nodes"]] == [response.json()["id"]]
    assert client.get(STATS + "/note-graph", cookies=auth_b).json()["nodes"] == []


def test_note_graph_is_owner_scoped_and_marks_broken_links(client, auth_a, auth_b):
    ids = seed_graph(client, USER_A)

    graph = client.get(STATS + "/note-graph", cookies=auth_a).json()
    assert graph["truncated"] is False
    nodes = {node["id"]: node for node in graph["nodes"]}
    assert nodes[ids["source"]] == {
        "id": ids["source"], "type": "note", "label": "Source note", "status": "ok",
    }
    assert nodes[ids["target"]]["label"] == "Target note"
    assert nodes[ids["document"]] == {
        "id": ids["document"], "type": "document", "label": "Course PDF", "status": "ok",
    }
    assert {edge["status"] for edge in graph["edges"]} == {"ok", "broken"}
    broken = next(edge for edge in graph["edges"] if edge["status"] == "broken")
    assert broken["target_id"] is None
    assert all("body" not in node and "markdown" not in node for node in graph["nodes"])

    rooted = client.get(STATS + "/note-graph", cookies=auth_a, params={"root_id": ids["source"]}).json()
    assert {edge["source_id"] for edge in rooted["edges"]} == {ids["source"]}
    assert {node["id"] for node in rooted["nodes"]} == {ids["source"], ids["target"], ids["document"]}

    limited = client.get(STATS + "/note-graph", cookies=auth_a, params={"node_limit": 1}).json()
    assert limited["truncated"] is True
    assert len(limited["nodes"]) <= 1

    assert client.get(STATS + "/note-graph", cookies=auth_b).json() == {
        "nodes": [], "edges": [], "truncated": False,
    }
    assert client.get(STATS + "/note-graph", cookies=auth_b,
                      params={"root_id": ids["source"]}).status_code == 404
    assert client.get(STATS + "/note-graph", cookies=auth_a,
                      params={"root_id": "missing"}).status_code == 404


def test_stats_limits_return_documented_errors(client, auth_a):
    today = today_local()
    too_long = client.get(STATS + "/plan-actual", cookies=auth_a, params={
        "from": (today - timedelta(days=400)).isoformat(), "to": today.isoformat(),
    })
    assert too_long.status_code == 422 and too_long.json()["error"]["code"] == "STATS_RANGE_LIMIT"

    reversed_range = client.get(STATS + "/plan-actual", cookies=auth_a, params={
        "from": today.isoformat(), "to": (today - timedelta(days=1)).isoformat(),
    })
    assert reversed_range.status_code == 422

    graph = client.get(STATS + "/note-graph", cookies=auth_a, params={"node_limit": 201})
    assert graph.status_code == 413 and graph.json()["error"]["code"] == "STATS_GRAPH_LIMIT"
    edges = client.get(STATS + "/note-graph", cookies=auth_a, params={"edge_limit": 501})
    assert edges.status_code == 413

    mastery = client.get(STATS + "/mastery", cookies=auth_a, params={"limit": 51})
    assert mastery.status_code == 422 and mastery.json()["error"]["code"] == "VALIDATION_ERROR"
    weeks = client.get(STATS + "/activity", cookies=auth_a, params={"weeks": 53})
    assert weeks.status_code == 422
    period = client.get(STATS + "/summary", cookies=auth_a, params={"period": "year"})
    assert period.status_code == 422 and period.json()["error"]["code"] == "VALIDATION_ERROR"
