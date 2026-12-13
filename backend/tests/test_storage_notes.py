from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import update

from trajectory_backend.models import StorageNode


def create_folder(client, auth, csrf, name="Folder", parent_id=None):
    response = client.post(
        "/api/v1/storage/nodes",
        json={"kind": "folder", "name": name, "parent_id": parent_id},
        cookies=auth,
        headers=csrf,
    )
    return response


def create_note(client, auth, csrf, title="Note", markdown="", parent_id=None):
    response = client.post(
        "/api/v1/notes",
        json={"title": title, "markdown": markdown, "parent_id": parent_id},
        cookies=auth,
        headers=csrf,
    )
    return response


def test_requires_authentication(client):
    response = client.get("/api/v1/notes")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHENTICATED"


def test_storage_tree_links_to_the_saved_note(client, auth_a, csrf_headers):
    note = create_note(client, auth_a, csrf_headers, markdown="Saved text").json()
    tree = client.get("/api/v1/storage/tree", cookies=auth_a).json()
    node = next(node for node in tree["nodes"] if node["kind"] == "note")
    assert node["id"] != note["id"]
    assert node["note_id"] == note["id"]
    opened = client.get(f"/api/v1/notes/{node['note_id']}", cookies=auth_a)
    assert opened.status_code == 200
    assert opened.json()["markdown"] == "Saved text"


def test_storage_search_filters_and_paginates_only_owned_nodes(client, auth_a, auth_b, csrf_headers):
    root = create_folder(client, auth_a, csrf_headers, "Material").json()["id"]
    create_note(client, auth_a, csrf_headers, "Calculus B", parent_id=root)
    create_note(client, auth_a, csrf_headers, "Calculus A", parent_id=root)
    create_note(client, auth_a, csrf_headers, "Calculus A", parent_id=root)
    create_note(client, auth_a, csrf_headers, "100% complete", parent_id=root)
    create_note(client, auth_b, csrf_headers, "Calculus private")
    endpoint = "/api/v1/storage/search"
    args = {"q": "CALCULUS", "kind": "note", "sort": "name", "order": "asc", "limit": 1}
    cursor = None
    names = []
    ids = set()
    for _ in range(3):
        response = client.get(endpoint, params={**args, **({"cursor": cursor} if cursor else {})}, cookies=auth_a)
        assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
        body = response.json()
        assert len(body["nodes"]) == 1
        node = body["nodes"][0]
        assert node["id"] not in ids
        assert node["created_at"]
        ids.add(node["id"])
        names.append(node["name"])
        cursor = body["next_cursor"]
    assert names == ["Calculus A", "Calculus A", "Calculus B"]
    assert cursor is None

    result = client.get(endpoint, params={"parent_id": root, "q": "%"}, cookies=auth_a)
    assert [node["name"] for node in result.json()["nodes"]] == ["100% complete"]
    assert client.get(endpoint, params={"parent_id": root}, cookies=auth_b).status_code == 404
    assert client.get(endpoint, params={"cursor": next(iter(ids))}, cookies=auth_b).status_code == 422


def test_mutations_require_csrf(client, auth_a):
    response = client.post(
        "/api/v1/storage/nodes",
        json={"kind": "folder", "name": "NoCsrf"},
        cookies=auth_a,
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "CSRF_INVALID"


def test_create_rename_move_delete_folder(client, auth_a, csrf_headers):
    created = create_folder(client, auth_a, csrf_headers, "Math")
    assert created.status_code == 201
    folder = created.json()
    assert folder["kind"] == "folder"
    assert folder["name"] == "Math"

    tree = client.get("/api/v1/storage/tree", cookies=auth_a)
    assert tree.status_code == 200
    nodes = tree.json()["nodes"]
    assert any(node["id"] == folder["id"] for node in nodes)
    assert any(node["is_system"] for node in nodes)

    renamed = client.patch(
        f"/api/v1/storage/nodes/{folder['id']}",
        json={"name": "Mathematics", "version": folder["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Mathematics"

    target = create_folder(client, auth_a, csrf_headers, "Target").json()
    moved = client.patch(
        f"/api/v1/storage/nodes/{folder['id']}",
        json={"parent_id": target["id"], "version": renamed.json()["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert moved.status_code == 200
    assert moved.json()["parent_id"] == target["id"]

    deleted = client.delete(
        f"/api/v1/storage/nodes/{target['id']}",
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert deleted.status_code == 202
    assert deleted.json()["status"] == "queued"

    tree_after = client.get("/api/v1/storage/tree", cookies=auth_a).json()
    assert all(node["id"] != target["id"] for node in tree_after["nodes"])
    assert all(node["id"] != folder["id"] for node in tree_after["nodes"])


def test_storage_nodes_accept_tags_and_owned_subjects(client, auth_a, csrf_headers):
    subject = client.post(
        "/api/v1/curriculum/subjects",
        json={"name": "Physics", "priority_weight": 3},
        cookies=auth_a,
        headers=csrf_headers,
    ).json()
    folder = create_folder(client, auth_a, csrf_headers, "Physics notes").json()
    updated = client.patch(
        f"/api/v1/storage/nodes/{folder['id']}",
        json={"tags": ["exam", "semester 1"], "subject_ids": [subject["id"]], "version": folder["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["tags"] == ["exam", "semester 1"]
    assert updated.json()["subject_ids"] == [subject["id"]]

    tree_node = next(
        node for node in client.get("/api/v1/storage/tree", cookies=auth_a).json()["nodes"]
        if node["id"] == folder["id"]
    )
    assert tree_node["tags"] == ["exam", "semester 1"]
    assert tree_node["subject_ids"] == [subject["id"]]

    note = create_note(client, auth_a, csrf_headers, "Lab").json()
    note_node = next(
        node for node in client.get("/api/v1/storage/tree", cookies=auth_a).json()["nodes"]
        if node.get("note_id") == note["id"]
    )
    note_update = client.patch(
        f"/api/v1/storage/nodes/{note_node['id']}",
        json={"tags": ["lab"], "subject_ids": [subject["id"]], "version": note_node["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert note_update.status_code == 200
    listed = client.get("/api/v1/notes", cookies=auth_a).json()["items"]
    saved = next(item for item in listed if item["id"] == note["id"])
    assert saved["storage_node_id"] == note_node["id"]
    assert saved["tags"] == ["lab"]
    assert saved["subject_ids"] == [subject["id"]]


def test_storage_node_accepts_icon_and_exposes_it_in_notes(client, auth_a, csrf_headers):
    note = create_note(client, auth_a, csrf_headers, "Lab").json()
    note_node = next(
        node for node in client.get("/api/v1/storage/tree", cookies=auth_a).json()["nodes"]
        if node.get("note_id") == note["id"]
    )
    updated = client.patch(
        f"/api/v1/storage/nodes/{note_node['id']}",
        json={"icon": "flask", "version": note_node["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["icon"] == "flask"

    tree_node = next(
        node for node in client.get("/api/v1/storage/tree", cookies=auth_a).json()["nodes"]
        if node["id"] == note_node["id"]
    )
    assert tree_node["icon"] == "flask"

    listed = client.get("/api/v1/notes", cookies=auth_a).json()["items"]
    saved = next(item for item in listed if item["id"] == note["id"])
    assert saved["icon"] == "flask"

    invalid = client.patch(
        f"/api/v1/storage/nodes/{note_node['id']}",
        json={"icon": "unknown", "version": updated.json()["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert invalid.status_code == 422


def test_storage_node_rejects_a_foreign_subject(client, auth_a, auth_b, csrf_headers):
    foreign = client.post(
        "/api/v1/curriculum/subjects",
        json={"name": "Chemistry", "priority_weight": 3},
        cookies=auth_b,
        headers=csrf_headers,
    ).json()
    folder = create_folder(client, auth_a, csrf_headers).json()
    response = client.patch(
        f"/api/v1/storage/nodes/{folder['id']}",
        json={"subject_ids": [foreign["id"]], "version": folder["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_move_folder_into_descendant_is_rejected(client, auth_a, csrf_headers):
    parent = create_folder(client, auth_a, csrf_headers, "Parent").json()
    child = create_folder(client, auth_a, csrf_headers, "Child", parent_id=parent["id"]).json()
    response = client.patch(
        f"/api/v1/storage/nodes/{parent['id']}",
        json={"parent_id": child["id"], "version": parent["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "STORAGE_CYCLE"


def test_delete_rejects_an_existing_storage_cycle(client, auth_a, csrf_headers):
    parent = create_folder(client, auth_a, csrf_headers).json()
    child = create_folder(client, auth_a, csrf_headers, parent_id=parent["id"]).json()

    async def insert_corrupt_fixture():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(update(StorageNode).where(StorageNode.id == parent["id"]).values(parent_id=child["id"]))

    client.portal.call(insert_corrupt_fixture)
    response = client.delete(f"/api/v1/storage/nodes/{parent['id']}", cookies=auth_a, headers=csrf_headers)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "STORAGE_CYCLE"


def test_simultaneous_updates_of_same_node_version(client, auth_a, csrf_headers):
    folder = create_folder(client, auth_a, csrf_headers).json()

    def rename(name):
        return client.patch(f"/api/v1/storage/nodes/{folder['id']}", cookies=auth_a, headers=csrf_headers,
                            json={"name": name, "version": folder["version"]}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(rename, ("First", "Second"))) == [200, 409]


def test_node_version_conflict(client, auth_a, csrf_headers):
    folder = create_folder(client, auth_a, csrf_headers, "Docs").json()
    first = client.patch(
        f"/api/v1/storage/nodes/{folder['id']}",
        json={"name": "Docs1", "version": folder["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert first.status_code == 200
    stale = client.patch(
        f"/api/v1/storage/nodes/{folder['id']}",
        json={"name": "Docs2", "version": folder["version"]},
        cookies=auth_a,
        headers=csrf_headers,
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "STORAGE_VERSION_CONFLICT"


def test_note_crud_and_etag(client, auth_a, csrf_headers):
    created = create_note(client, auth_a, csrf_headers, "Biology", "cell")
    assert created.status_code == 201
    note = created.json()
    assert note["etag"]
    assert created.headers["etag"] == note["etag"]

    fetched = client.get(f"/api/v1/notes/{note['id']}", cookies=auth_a)
    assert fetched.status_code == 200
    assert fetched.json()["markdown"] == "cell"

    updated = client.put(
        f"/api/v1/notes/{note['id']}",
        json={"markdown": "cell membrane"},
        headers={**csrf_headers, "If-Match": note["etag"]},
        cookies=auth_a,
    )
    assert updated.status_code == 200
    assert updated.json()["version"] == note["version"] + 1
    assert updated.json()["markdown"] == "cell membrane"

    stale = client.put(
        f"/api/v1/notes/{note['id']}",
        json={"markdown": "overwrite"},
        headers={**csrf_headers, "If-Match": note["etag"]},
        cookies=auth_a,
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "NOTE_VERSION_CONFLICT"

    still_original = client.get(f"/api/v1/notes/{note['id']}", cookies=auth_a).json()
    assert still_original["markdown"] == "cell membrane"

    deleted = client.delete(
        f"/api/v1/notes/{note['id']}", cookies=auth_a, headers=csrf_headers
    )
    assert deleted.status_code == 202
    missing = client.get(f"/api/v1/notes/{note['id']}", cookies=auth_a)
    assert missing.status_code == 404


def test_foreign_nodes_return_404(client, auth_a, auth_b, csrf_headers):
    note = create_note(client, auth_a, csrf_headers, "Private", "secret").json()
    folder = create_folder(client, auth_a, csrf_headers, "PrivateFolder").json()

    assert client.get(f"/api/v1/notes/{note['id']}", cookies=auth_b).status_code == 404
    assert (
        client.put(
            f"/api/v1/notes/{note['id']}",
            json={"markdown": "stolen"},
            headers={**csrf_headers, "If-Match": note["etag"]},
            cookies=auth_b,
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/v1/notes/{note['id']}", cookies=auth_b, headers=csrf_headers
        ).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/v1/storage/nodes/{folder['id']}",
            json={"name": "Stolen", "version": folder["version"]},
            cookies=auth_b,
            headers=csrf_headers,
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/v1/storage/nodes/{folder['id']}", cookies=auth_b, headers=csrf_headers
        ).status_code
        == 404
    )

    tree_b = client.get("/api/v1/storage/tree", cookies=auth_b).json()
    assert all(node["id"] not in {note["id"], folder["id"]} for node in tree_b["nodes"])


def test_path_traversal_and_null_byte_names_are_rejected(client, auth_a, csrf_headers):
    for name in ["../etc", "a/b", "a\\b", "a\x00b", "..", "/absolute"]:
        response = create_folder(client, auth_a, csrf_headers, name)
        assert response.status_code == 422, name
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    for title in ["../secret", "bad\x00title"]:
        response = create_note(client, auth_a, csrf_headers, title, "body")
        assert response.status_code == 422, title


def test_markdown_raw_html_is_escaped(client, auth_a, csrf_headers):
    markdown = '<script>alert(1)</script><img src=x onerror=alert(1)>'
    response = create_note(client, auth_a, csrf_headers, "XSS", markdown)
    assert response.status_code == 201
    stored = response.json()["markdown"]
    assert "<script" not in stored
    assert "<img" not in stored
    assert "&lt;script" in stored


def test_markdown_dangerous_link_schemes_are_rejected(client, auth_a, csrf_headers):
    for markdown in [
        "[x](javascript:alert(1))",
        "[x](data:text/html;base64,PHNjcmlwdD4=)",
        "[x](file:///etc/passwd)",
        "[x](vbscript:msgbox(1))",
        "[x](http://example.com)",
        "![img](https://evil.example/x.png)",
    ]:
        response = create_note(client, auth_a, csrf_headers, "Bad link", markdown)
        assert response.status_code == 422, markdown
        assert response.json()["error"]["code"] == "NOTE_LINK_INVALID"


def test_markdown_safe_links_are_allowed(client, auth_a, csrf_headers):
    internal = uuid.uuid4()
    markdown = f"[docs](https://example.com) [mail](mailto:a@example.com) ![i](storage://{internal})"
    response = create_note(client, auth_a, csrf_headers, "Safe links", markdown)
    assert response.status_code == 201


def test_note_size_limit(client, auth_a, csrf_headers):
    response = create_note(client, auth_a, csrf_headers, "Big", "x" * 5000)
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "NOTE_TOO_LARGE"


def test_wiki_links_backlinks_and_broken_state(client, auth_a, csrf_headers):
    target = create_note(client, auth_a, csrf_headers, "Target Note", "target body").json()
    source = create_note(
        client, auth_a, csrf_headers, "Source Note", "See [[Target Note]]"
    ).json()

    source_links = client.get(f"/api/v1/notes/{source['id']}", cookies=auth_a).json()["links"]
    assert any(link["target_id"] == target["id"] and link["status"] == "ok" for link in source_links)

    backlinks = client.get(f"/api/v1/notes/{target['id']}/backlinks", cookies=auth_a).json()
    assert any(link["source_note_id"] == source["id"] for link in backlinks["links"])

    client.delete(f"/api/v1/notes/{target['id']}", cookies=auth_a, headers=csrf_headers)
    after_delete = client.get(f"/api/v1/notes/{source['id']}", cookies=auth_a).json()["links"]
    assert any(
        link["target_id"] == target["id"] and link["status"] == "broken" for link in after_delete
    )


def test_link_resolver_does_not_reveal_foreign_targets(client, auth_a, auth_b, csrf_headers):
    target = create_note(client, auth_a, csrf_headers, "Foreign Target", "body").json()
    own = create_note(client, auth_b, csrf_headers, "Own Note", "body").json()
    response = client.post(
        f"/api/v1/notes/{own['id']}/links/resolve",
        json={"references": [{"syntax": "[[Foreign Target]]", "query": "Foreign Target"}]},
        cookies=auth_b,
        headers=csrf_headers,
    )
    assert response.status_code == 200
    entry = response.json()["entries"][0]
    assert entry["target_id"] is None
    assert entry["status"] == "broken"
    assert entry["target_id"] != target["id"]


def test_versions_and_restore(client, auth_a, csrf_headers):
    note = create_note(client, auth_a, csrf_headers, "Versioned", "v1").json()
    updated = client.put(
        f"/api/v1/notes/{note['id']}",
        json={"markdown": "v2"},
        headers={**csrf_headers, "If-Match": note["etag"]},
        cookies=auth_a,
    ).json()

    versions = client.get(f"/api/v1/notes/{note['id']}/versions", cookies=auth_a).json()
    assert [item["version"] for item in versions["items"]] == [2, 1]

    restored = client.post(
        f"/api/v1/notes/{note['id']}/versions/1/restore",
        headers={**csrf_headers, "If-Match": updated["etag"]},
        cookies=auth_a,
    )
    assert restored.status_code == 200
    assert restored.json()["markdown"] == "v1"
    assert restored.json()["version"] == 3


def test_search_is_owner_scoped(client, auth_a, auth_b, csrf_headers):
    create_note(client, auth_a, csrf_headers, "Unique Alpha", "needle alpha")
    create_note(client, auth_b, csrf_headers, "Unique Beta", "needle beta")

    result_a = client.get("/api/v1/notes/search", params={"q": "needle"}, cookies=auth_a)
    assert result_a.status_code == 200
    titles = [item["title"] for item in result_a.json()["items"]]
    assert "Unique Alpha" in titles
    assert "Unique Beta" not in titles


def test_delete_folder_cascades_notes(client, auth_a, csrf_headers):
    folder = create_folder(client, auth_a, csrf_headers, "Cascade").json()
    note = create_note(client, auth_a, csrf_headers, "Child", "body", folder["id"]).json()

    response = client.delete(
        f"/api/v1/storage/nodes/{folder['id']}", cookies=auth_a, headers=csrf_headers
    )
    assert response.status_code == 202
    assert client.get(f"/api/v1/notes/{note['id']}", cookies=auth_a).status_code == 404


def test_notes_listing_by_parent(client, auth_a, csrf_headers):
    folder = create_folder(client, auth_a, csrf_headers, "Course").json()
    inside = create_note(client, auth_a, csrf_headers, "Inside", "body", folder["id"]).json()
    create_note(client, auth_a, csrf_headers, "Outside", "body")

    listing = client.get(
        "/api/v1/notes", params={"parent_id": folder["id"]}, cookies=auth_a
    ).json()
    assert [item["id"] for item in listing["items"]] == [inside["id"]]
