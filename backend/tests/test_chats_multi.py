from __future__ import annotations

from trajectory_backend.chat_schemas import MentorReply
from trajectory_backend.services.chats import get_mentor_provider

from .conftest import USER_A, USER_B

CHATS = "/api/v1/chats"
NOTES = "/api/v1/notes"


def mentor_id(client, auth) -> str:
    return client.get(CHATS, cookies=auth).json()["mentor_chat"]["id"]


def create_chat(client, auth, csrf, name="Algebra", template="math"):
    return client.post(
        CHATS, json={"name": name, "template_id": template}, cookies=auth, headers=csrf,
    )


def test_create_list_filter_and_limit(client, auth_a, csrf_headers):
    assert create_chat(client, auth_a, csrf_headers).status_code == 201
    listing = client.get(CHATS, cookies=auth_a).json()
    assert len(listing["chats"]) == 1
    chat = listing["chats"][0]
    assert (chat["name"], chat["template_id"], chat["status"]) == ("Algebra", "math", "active")

    client.app.state.settings.chat_active_limit_free = 1
    second = create_chat(client, auth_a, csrf_headers, name="Physics", template="science")
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "CHAT_LIMIT_EXCEEDED"


def test_archive_and_read_only(client, auth_a, csrf_headers):
    chat_id = create_chat(client, auth_a, csrf_headers).json()["id"]
    archived = client.post(f"{CHATS}/{chat_id}/archive", cookies=auth_a, headers=csrf_headers)
    assert archived.status_code == 200
    assert archived.json()["status"] == "archived"
    assert client.get(CHATS, params={"status": "archived"}, cookies=auth_a).json()["chats"][0]["id"] == chat_id

    blocked = client.post(
        f"{CHATS}/{chat_id}/messages", json={"content": "hello"}, cookies=auth_a, headers=csrf_headers,
    )
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "CHAT_ARCHIVED_READONLY"

    mentor = mentor_id(client, auth_a)
    forbidden = client.post(f"{CHATS}/{mentor}/archive", cookies=auth_a, headers=csrf_headers)
    assert forbidden.status_code == 409
    assert forbidden.json()["error"]["code"] == "MENTOR_ARCHIVE_FORBIDDEN"


def test_delete_custom_chat_and_protect_mentor(client, auth_a, auth_b, csrf_headers):
    chat_id = create_chat(client, auth_a, csrf_headers).json()["id"]
    assert client.delete(f"{CHATS}/{chat_id}", cookies=auth_b, headers=csrf_headers).status_code == 404
    assert client.delete(f"{CHATS}/{chat_id}", cookies=auth_a, headers=csrf_headers).status_code == 204
    assert client.get(CHATS, cookies=auth_a).json()["chats"] == []

    mentor = mentor_id(client, auth_a)
    protected = client.delete(f"{CHATS}/{mentor}", cookies=auth_a, headers=csrf_headers)
    assert protected.status_code == 409
    assert protected.json()["error"]["code"] == "MENTOR_DELETE_FORBIDDEN"


def test_sse_stream_and_json_fallback(client, auth_a, csrf_headers):
    async def reply(context, content):
        return MentorReply(content="Streamed mentor answer")

    client.app.dependency_overrides[get_mentor_provider] = lambda: reply
    chat_id = mentor_id(client, auth_a)

    streamed = client.post(
        f"{CHATS}/{chat_id}/messages", json={"content": "Explain limits"},
        cookies=auth_a, headers={**csrf_headers, "Accept": "text/event-stream"},
    )
    assert streamed.status_code == 200
    assert streamed.headers["content-type"].startswith("text/event-stream")
    assert "event: delta" in streamed.text
    assert "Streamed mentor answer" in streamed.text
    assert "event: done" in streamed.text

    fallback = client.post(
        f"{CHATS}/{chat_id}/messages", json={"content": "Explain limits again"},
        cookies=auth_a, headers=csrf_headers,
    )
    assert fallback.status_code == 200
    assert fallback.headers["content-type"].startswith("application/json")
    assert fallback.json()["assistant_message"]["content"] == "Streamed mentor answer"


def test_save_message_to_note(client, auth_a, csrf_headers):
    async def reply(context, content):
        return MentorReply(content="Important study summary")

    client.app.dependency_overrides[get_mentor_provider] = lambda: reply
    chat_id = mentor_id(client, auth_a)
    sent = client.post(
        f"{CHATS}/{chat_id}/messages", json={"content": "Summarize"}, cookies=auth_a, headers=csrf_headers,
    ).json()
    message_id = sent["assistant_message"]["id"]

    saved = client.post(
        f"{CHATS}/{chat_id}/messages/{message_id}/save-note",
        json={"title": "Saved summary"}, cookies=auth_a, headers=csrf_headers,
    )
    assert saved.status_code == 201, saved.text
    note_id = saved.json()["note_id"]
    note = client.get(f"{NOTES}/{note_id}", cookies=auth_a).json()
    assert note["title"] == "Saved summary"
    assert note["markdown"] == "Important study summary"

    assert client.post(
        f"{CHATS}/{chat_id}/messages/{message_id}/save-note",
        json={}, cookies=auth_a, headers=csrf_headers,
    ).status_code == 201
