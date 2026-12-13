from __future__ import annotations

from datetime import timedelta

import pytest

from trajectory_backend.chat_schemas import MentorReply
from trajectory_backend.models import utcnow
from trajectory_backend.schedule_models import Deadline, Subject
from trajectory_backend.services.chats import get_mentor_provider

from .conftest import USER_A

CHATS = "/api/v1/chats"


def mentor_id(client, auth) -> str:
    return client.get(CHATS, cookies=auth).json()["mentor_chat"]["id"]


def seed_schedule(client, user_id: str) -> None:
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            subject = Subject(user_id=user_id, name="Algebra", priority_weight=3)
            session.add(subject)
            await session.flush()
            session.add(Deadline(
                user_id=user_id, subject_id=subject.id, title="Midterm",
                due_at=utcnow() + timedelta(days=3), weight=4,
            ))

    client.portal.call(run)


def test_plan_request_without_inputs_asks_structured_questions(client, auth_a, csrf_headers):
    async def unexpected_provider(*args, **kwargs):
        pytest.fail("Structured questions must be local")

    client.app.dependency_overrides[get_mentor_provider] = lambda: unexpected_provider
    response = client.post(
        f"{CHATS}/{mentor_id(client, auth_a)}/messages",
        json={"content": "Составь план на неделю"}, cookies=auth_a, headers=csrf_headers,
    )
    assert response.status_code == 200
    content = response.json()["assistant_message"]["content"]
    assert "какие предметы" in content
    assert "дедлайны" in content


def test_plan_request_with_inputs_reaches_provider(client, auth_a, csrf_headers):
    seed_schedule(client, USER_A)
    calls = []

    async def reply(context, content):
        calls.append((context, content))
        return MentorReply(content="Draft plan")

    client.app.dependency_overrides[get_mentor_provider] = lambda: reply
    response = client.post(
        f"{CHATS}/{mentor_id(client, auth_a)}/messages",
        json={"content": "Составь план на неделю"}, cookies=auth_a, headers=csrf_headers,
    )
    assert response.status_code == 200
    assert response.json()["assistant_message"]["content"] == "Draft plan"
    assert calls


def test_do_it_for_me_returns_learning_policy_without_provider(client, auth_a, csrf_headers):
    async def unexpected_provider(*args, **kwargs):
        pytest.fail("Quality policy must be local")

    client.app.dependency_overrides[get_mentor_provider] = lambda: unexpected_provider
    response = client.post(
        f"{CHATS}/{mentor_id(client, auth_a)}/messages",
        json={"content": "Сделай всё за меня"}, cookies=auth_a, headers=csrf_headers,
    )
    assert response.status_code == 200
    content = response.json()["assistant_message"]["content"]
    assert "по-учебному" in content
    assert "проверочный вопрос" in content
