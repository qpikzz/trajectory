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


def test_create_with_subject_and_rename(client, auth_a, auth_b, csrf_headers):
    subject = client.post(
        "/api/v1/curriculum/subjects",
        json={"name": "Calculus", "priority_weight": 4},
        cookies=auth_a,
        headers=csrf_headers,
    ).json()
    foreign = client.post(
        "/api/v1/curriculum/subjects",
        json={"name": "Foreign subject", "priority_weight": 3},
        cookies=auth_b,
        headers=csrf_headers,
    ).json()

    created = client.post(
        CHATS,
        json={"name": "  Calculus  ", "subject_id": subject["id"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert created.status_code == 201, created.text
    chat = created.json()
    assert (chat["name"], chat["template_id"], chat["subject_id"]) == (
        "Calculus", "general", subject["id"],
    )

    renamed = client.patch(
        f"{CHATS}/{chat['id']}",
        json={"name": "  Advanced calculus  "},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Advanced calculus"

    assert client.patch(
        f"{CHATS}/{chat['id']}",
        json={"name": "Stolen"},
        cookies=auth_b,
        headers=csrf_headers,
    ).status_code == 404
    mentor = mentor_id(client, auth_a)
    protected = client.patch(
        f"{CHATS}/{mentor}",
        json={"name": "Mentor rename"},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert protected.status_code == 409
    assert protected.json()["error"]["code"] == "MENTOR_RENAME_FORBIDDEN"
    invalid = client.post(
        CHATS,
        json={"name": "Invalid subject", "subject_id": foreign["id"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "VALIDATION_ERROR"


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

    folder = client.post(
        "/api/v1/storage/nodes",
        json={"kind": "folder", "name": "Chat notes"},
        cookies=auth_a,
        headers=csrf_headers,
    ).json()
    in_folder = client.post(
        f"{CHATS}/{chat_id}/messages/{message_id}/save-note",
        json={"title": "In folder", "parent_id": folder["id"]},
        cookies=auth_a, headers=csrf_headers,
    )
    assert in_folder.status_code == 201, in_folder.text
    node = next(
        node for node in client.get(
            "/api/v1/storage/tree", params={"parent_id": folder["id"]}, cookies=auth_a,
        ).json()["nodes"]
        if node.get("note_id") == in_folder.json()["note_id"]
    )
    assert node["parent_id"] == folder["id"]

    assert client.post(
        f"{CHATS}/{chat_id}/messages/{message_id}/save-note",
        json={}, cookies=auth_a, headers=csrf_headers,
    ).status_code == 201
