from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from trajectory_backend.auth_models import User
from trajectory_backend.config import Settings
from trajectory_backend.document_models import StoredDocument
from trajectory_backend.document_worker import process_queue
from trajectory_backend.main import create_app
from trajectory_backend.onboarding_models import OnboardingAnswers, OnboardingProgress

DISCIPLINES = {
    "Mathematics": ("rpd", "limits derivatives integrals"),
    "Physics": ("textbook", "newton inertia momentum"),
    "History": ("plan", "revolution empire reform"),
}
WEEK = {"from": "2026-12-07", "to": "2026-12-13"}
STORAGE = "/api/v1/storage"
CURRICULUM = "/api/v1/curriculum"
SCHEDULE = "/api/v1/schedule"
PLAN = "/api/v1/plan"
CHATS = "/api/v1/chats"


@pytest.fixture
def client(tmp_path):
    settings = Settings(
        _env_file=None,
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'mvp02.db'}",
        storage_document_root=tmp_path / "objects-root",
        argon2_memory_kib=1024,
    )
    with TestClient(create_app(settings)) as test_client:
        yield test_client


def seed_study_time(client) -> None:
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            user_id = await session.scalar(select(User.id).where(User.username == "owner_a"))
            session.add(OnboardingProgress(user_id=user_id, status="completed", attempt=1))
            session.add(OnboardingAnswers(user_id=user_id, attempt=1, study_time="h3_4"))

    client.portal.call(run)


def create(client, path, payload, auth, csrf):
    response = client.post(path, json=payload, cookies=auth, headers=csrf)
    assert response.status_code == 201, response.text
    return response.json()


def upload_document(client, folder_id, name, body, document_type, auth, csrf):
    response = client.post(
        STORAGE + "/documents",
        files={"file": (name, body)},
        data={"document_type": document_type, "parent_id": folder_id},
        cookies=auth,
        headers={**csrf, "X-Document-Size": str(len(body))},
    )
    assert response.status_code == 202, response.text
    return response.json()


def wait_for_terminal(client, document_id, auth):
    root = client.app.state.settings.storage_document_root
    for _ in range(120):
        process_queue(root, 10)
        state = client.get(f"{STORAGE}/documents/{document_id}", cookies=auth).json()
        if state["status"] in {"ready", "quarantined", "failed"}:
            return state
        time.sleep(0.1)
    pytest.fail("document worker did not report a terminal status")


def stored_text(client, document_id):
    async def read():
        async with client.app.state.sessionmaker() as session:
            return await session.scalar(
                select(StoredDocument.extracted_text).where(StoredDocument.id == document_id)
            )

    return client.portal.call(read)


def test_three_disciplines_stay_with_their_owner_and_subject(client, auth_a, auth_b, csrf_headers):
    seed_study_time(client)

    subjects = {}
    for name in DISCIPLINES:
        subjects[name] = create(
            client, CURRICULUM + "/subjects", {"name": name, "priority_weight": 4},
            auth_a, csrf_headers,
        )
        assert subjects[name]["name"] == name

    owned = client.get(CURRICULUM + "/subjects", cookies=auth_a).json()["subjects"]
    assert {item["name"] for item in owned} == set(DISCIPLINES)
    assert client.get(CURRICULUM + "/subjects", cookies=auth_b).json()["subjects"] == []
    foreign_subject = client.patch(
        CURRICULUM + "/subjects/" + subjects["Mathematics"]["id"],
        json={"name": "Hidden"}, cookies=auth_b, headers={**csrf_headers, "If-Match": '"1"'},
    )
    assert foreign_subject.status_code == 404

    semester = create(client, SCHEDULE + "/semesters", {
        "start_date": "2026-12-01", "end_date": "2027-01-31", "first_week_parity": "odd",
    }, auth_a, csrf_headers)

    documents = {}
    for name, (document_type, marker) in DISCIPLINES.items():
        folder = create(client, STORAGE + "/nodes", {"kind": "folder", "name": name}, auth_a, csrf_headers)
        body = f"# {name}\n{marker}\n".encode()
        uploaded = upload_document(
            client, folder["id"], name.lower() + ".md", body, document_type, auth_a, csrf_headers,
        )
        state = wait_for_terminal(client, uploaded["document_id"], auth_a)
        assert state["status"] == "ready"
        assert state["document_type"] == document_type
        assert stored_text(client, uploaded["document_id"]) == body.decode()
        assert client.get(STORAGE + "/documents/" + uploaded["document_id"], cookies=auth_b).status_code == 404
        documents[name] = (uploaded["document_id"], marker)

    for name, (document_id, marker) in documents.items():
        text = stored_text(client, document_id)
        assert marker in text
        for other_name, (_, other_marker) in documents.items():
            if other_name != name:
                assert other_marker not in text

    for name, subject in subjects.items():
        create(client, SCHEDULE + "/patterns", {
            "subject_id": subject["id"], "semester_id": semester["id"], "weekday": 1,
            "start_time": "09:00", "end_time": "10:00", "parity": "every",
        }, auth_a, csrf_headers)
        create(client, SCHEDULE + "/deadlines", {
            "subject_id": subject["id"], "due_at": "2026-12-11T18:00",
            "title": name + " assignment", "weight": 3,
        }, auth_a, csrf_headers)

    generated = client.post(
        PLAN + "/generate", json={**WEEK, "horizon": "week", "base_version": 0},
        cookies=auth_a, headers=csrf_headers,
    )
    assert generated.status_code == 202, generated.text
    proposal = generated.json()
    subject_names = {subject["id"]: name for name, subject in subjects.items()}
    assert {task["subject_id"] for task in proposal["tasks"]} == set(subject_names)
    for task in proposal["tasks"]:
        assert task["subject_name"] == subject_names[task["subject_id"]]
        assert task["topic_id"] is None
        assert task["evidence_attempt_id"] is None

    proposal_url = PLAN + "/proposals/" + proposal["proposal_id"]
    assert client.get(proposal_url, cookies=auth_b).status_code == 404
    assert client.get(PLAN, params=WEEK, cookies=auth_b).json()["tasks"] == []
    confirmed = client.post(
        proposal_url + "/confirm", cookies=auth_a,
        headers={**csrf_headers, "If-Match": generated.headers["etag"]},
    )
    assert confirmed.status_code == 200, confirmed.text
    saved = client.get(PLAN, params=WEEK, cookies=auth_a).json()
    assert {task["subject_id"] for task in saved["tasks"]} == set(subject_names)
    assert client.get(PLAN, params=WEEK, cookies=auth_b).json()["tasks"] == []

    chat_a = client.get(CHATS, cookies=auth_a).json()["mentor_chat"]["id"]
    chat_b = client.get(CHATS, cookies=auth_b).json()["mentor_chat"]["id"]
    assert chat_a != chat_b
    assert client.get(f"{CHATS}/{chat_a}/messages", cookies=auth_b).status_code == 404
