from __future__ import annotations

import pytest

from trajectory_backend.chat_schemas import MentorReply
from trajectory_backend.onboarding_models import OnboardingAnswers, OnboardingProgress, StudentProfile
from trajectory_backend.services.chats import get_mentor_provider

from .conftest import USER_A

CHATS = "/api/v1/chats"


def mentor_id(client, auth):
    response = client.get(CHATS, cookies=auth)
    assert response.status_code == 200
    assert response.json()["chats"] == []
    return response.json()["mentor_chat"]["id"]


def test_main_chat_is_unique_and_cannot_be_deleted(client, auth_a, csrf_headers):
    assert client.get(CHATS).status_code == 401
    chat_id = mentor_id(client, auth_a)
    assert mentor_id(client, auth_a) == chat_id
    url = f"{CHATS}/{chat_id}"
    deleted = client.delete(url, cookies=auth_a, headers=csrf_headers)
    assert deleted.status_code == 409
    assert deleted.json()["error"]["code"] == "MENTOR_DELETE_FORBIDDEN"
    assert mentor_id(client, auth_a) == chat_id
    history = client.get(f"{url}/messages", cookies=auth_a).json()
    assert not history["has_more"]
    assert [message["role"] for message in history["messages"]] == ["assistant"]


@pytest.mark.parametrize("method,suffix", [("GET", "/messages"), ("POST", "/messages"), ("DELETE", "")])
def test_foreign_chat_looks_missing(client, auth_a, auth_b, csrf_headers, method, suffix):
    chat_id = mentor_id(client, auth_a)
    assert mentor_id(client, auth_b) != chat_id
    data = {"json": {"content": "Synthetic question"}} if method == "POST" else {}
    result = client.request(
        method, f"{CHATS}/{chat_id}{suffix}", cookies=auth_b, headers=csrf_headers, **data,
    )
    assert result.status_code == 404
    assert result.json()["error"]["code"] == "NOT_FOUND"


def test_send_uses_own_profile_and_bounded_history(client, auth_a, auth_b, csrf_headers):
    contexts = []

    async def reply(context, content):
        contexts.append((context, content))
        return MentorReply(content="Synthetic mentor reply")

    async def setup_profile():
        async with client.app.state.sessionmaker.begin() as session:
            session.add_all((
                StudentProfile(user_id=USER_A, type_id="driven"),
                OnboardingProgress(user_id=USER_A),
                OnboardingAnswers(
                    user_id=USER_A, attempt=1, goal_text="Synthetic goal", tone="supportive",
                ),
            ))

    client.portal.call(setup_profile)
    client.app.state.settings.chat_context_window = 2
    client.app.dependency_overrides[get_mentor_provider] = lambda: reply
    url = f"{CHATS}/{mentor_id(client, auth_a)}/messages"
    for content in (" First question ", "Second question", "Third question"):
        response = client.post(url, json={"content": content}, cookies=auth_a, headers=csrf_headers)
        assert response.status_code == 200
        assert response.headers["content-type"] == "application/json"

    first_context, first_content = contexts[0]
    assert first_content == "First question"
    assert first_context.student_type == "driven"
    assert first_context.goal == "Synthetic goal"
    assert first_context.tone == "supportive"
    assert first_context.history == ()
    assert [message.content for message in contexts[-1][0].history] == [
        "Second question", "Synthetic mentor reply",
    ]
    history = client.get(url, params={"limit": 2}, cookies=auth_a).json()
    assert history["messages"] == list(response.json().values())
    assert history["has_more"]
    split = history["messages"][0]["id"]
    older = client.get(url, params={"before": split}, cookies=auth_a).json()
    assert [m["role"] for m in older["messages"]] == ["assistant", "user", "assistant", "user", "assistant"]
    assert older["messages"][1]["content"] == "First question"
    assert not older["has_more"]
    newer = client.get(
        url, params={"after": older["messages"][-1]["id"]}, cookies=auth_a,
    ).json()
    assert newer["messages"] == history["messages"]
    foreign_url = f"{CHATS}/{mentor_id(client, auth_b)}/messages"
    assert client.get(foreign_url, params={"before": split}, cookies=auth_b).status_code == 404


def test_invalid_or_unanswered_messages_do_not_persist(client, auth_a, csrf_headers):
    client.app.state.settings.chat_message_max_chars = 10
    url = f"{CHATS}/{mentor_id(client, auth_a)}/messages"

    def send(content, headers):
        return client.post(url, json={"content": content}, cookies=auth_a, headers=headers)

    assert send("question", {}).status_code == 403
    assert send("   ", csrf_headers).status_code == 422
    assert send("a\x00b", csrf_headers).status_code == 422
    too_long = send("x" * 11, csrf_headers)
    assert too_long.status_code == 422
    assert too_long.json()["error"]["code"] == "CHAT_MESSAGE_TOO_LONG"
    unavailable = send("question", csrf_headers)
    assert unavailable.status_code == 502
    assert unavailable.json()["error"]["code"] == "LLM_PROVIDER_UNAVAILABLE"

    async def bad_reply(context, content):
        return {"content": " "}

    client.app.dependency_overrides[get_mentor_provider] = lambda: bad_reply
    assert send("question", csrf_headers).status_code == 502
    history = client.get(url, cookies=auth_a).json()["messages"]
    assert [message["role"] for message in history] == ["assistant"]
