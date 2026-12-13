from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from io import BytesIO
import json
import time
from zipfile import ZipFile

from sqlalchemy import select, update

from trajectory_backend.auth_models import User
from trajectory_backend.models import utcnow
from trajectory_backend.onboarding_models import OnboardingAnswers, OnboardingProgress, StudentProfile
from trajectory_backend.services.sessions import token_hash
from trajectory_backend.storage_models import DocumentChunk, StorageExportLink
from trajectory_backend.weekly_plan_model import WeeklyPlan

from .conftest import CSRF, USER_A
from .test_documents import ROOT, client, upload, wait_for_result  # noqa: F401
from .test_storage_notes import create_folder, create_note


def test_system_files_are_localized_scoped_and_read_only(client, auth_a, auth_b, csrf_headers):
    async def seed():
        async with client.app.state.sessionmaker.begin() as session:
            session.add_all((
                StudentProfile(user_id=USER_A, type_id="driven"),
                OnboardingProgress(user_id=USER_A, status="completed", completed_at=utcnow()),
                OnboardingAnswers(user_id=USER_A, attempt=1, tone="supportive", study_time="h1_2"),
                WeeklyPlan(user_id=USER_A, week_start=date(2026, 12, 14), confirmed={"tasks": []}),
            ))

    client.portal.call(seed)
    response = client.get(ROOT + "/system", cookies=auth_a, headers={"Accept-Language": "en"})
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    files = response.json()["files"]
    assert {row["kind"] for row in files} == {"student_type", "personalization", "plan_snapshot"}
    type_id = next(row["id"] for row in files if row["kind"] == "student_type")
    url = ROOT + "/system/" + type_id
    details = client.get(url, cookies=auth_a, headers={"Accept-Language": "en"}).json()
    assert details["locale"] == "en" and "independent tasks" in details["content"]
    assert client.get(url, cookies=auth_b).status_code == 404
    assert client.get(url + "/download", cookies=auth_a).headers["content-disposition"].startswith("attachment")
    tree = client.get(ROOT + "/tree", cookies=auth_a).json()["nodes"]
    root = next(node["id"] for node in tree if node["is_system"])
    tree_files = client.get(ROOT + "/tree", params={"parent_id": root}, cookies=auth_a).json()["nodes"]
    assert {item["id"] for item in tree_files if item["is_system"]} == {item["id"] for item in files}
    assert client.delete(ROOT + "/nodes/" + type_id, cookies=auth_a, headers=csrf_headers).status_code == 409
    assert client.delete(ROOT + "/nodes/" + type_id, cookies=auth_b, headers=csrf_headers).status_code == 404


def test_index_toggle_document_rename_and_cascade(client, auth_a, auth_b, csrf_headers):
    folder = create_folder(client, auth_a, csrf_headers).json()["id"]
    doc = upload(client, auth_a, csrf_headers).json()
    url = ROOT + "/documents/" + doc["document_id"]
    assert wait_for_result(client, auth_a, doc["document_id"])["status"] == "ready"
    renamed = client.patch(ROOT + "/nodes/" + doc["node_id"], cookies=auth_a, headers=csrf_headers,
                           json={"name": "new study.md", "parent_id": folder, "version": 1})
    assert renamed.status_code == 200
    assert renamed.json()["document_id"] == doc["document_id"]
    assert client.get(url + "/chunks", cookies=auth_a).json()["chunks"] == []

    def toggle(enabled):
        response = client.patch(url + "/indexing", cookies=auth_a, headers=csrf_headers, json={"indexed": enabled})
        assert response.status_code == 200
        assert response.json()["indexed"] is enabled

    toggle(True)
    first = client.get(url + "/chunks", cookies=auth_a).json()["chunks"]
    assert first and first[0]["tainted"] and "diagrams" in first[0]["content"]
    toggle(True)
    assert client.get(url + "/chunks", cookies=auth_a).json()["chunks"] == first
    assert client.get(url + "/chunks", cookies=auth_b).status_code == 404
    toggle(False)
    assert not client.get(url + "/chunks", cookies=auth_a).json()["chunks"]
    toggle(True)
    assert client.delete(ROOT + "/nodes/" + folder, cookies=auth_a, headers=csrf_headers).status_code == 202
    assert client.get(url + "/chunks", cookies=auth_a).status_code == 404

    async def chunks():
        async with client.app.state.sessionmaker() as session:
            return (await session.scalars(select(DocumentChunk.id))).all()

    assert client.portal.call(chunks) == []


def test_over_quota_is_read_only_until_delete(client, auth_a, csrf_headers):
    config = client.app.state.settings
    config.storage_quota_free = 64
    config.storage_quota_plus = 128

    async def set_plan(plan):
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(update(User).where(User.id == USER_A).values(plan=plan))

    client.portal.call(set_plan, "plus")
    doc = upload(client, auth_a, csrf_headers, b"# " + b"a" * 75).json()
    client.portal.call(set_plan, "free")
    assert not client.get(ROOT + "/quota", cookies=auth_a).json()["upload_allowed"]
    assert create_folder(client, auth_a, csrf_headers).json()["error"]["code"] == "STORAGE_READ_ONLY"
    assert create_note(client, auth_a, csrf_headers).status_code == 409
    assert client.get(ROOT + "/documents/" + doc["document_id"], cookies=auth_a).status_code == 200
    assert client.delete(ROOT + "/nodes/" + doc["node_id"], cookies=auth_a, headers=csrf_headers).status_code == 202
    assert create_folder(client, auth_a, csrf_headers).status_code == 201


def wait_for_export(client, url, auth):
    for _ in range(80):
        response = client.get(url, cookies=auth)
        assert response.status_code == 200, response.text
        if response.json()["status"] in ("ready", "failed"):
            return response.json()
        time.sleep(0.1)
    raise AssertionError("export worker did not finish")


def test_zip_password_owner_scope_and_one_time_link(client, seed_account, auth_b, csrf_headers):
    password, sid = seed_account("export_owner", USER_A, with_session=True)
    auth = {"sid": sid, "csrf": CSRF}
    folder = create_folder(client, auth, csrf_headers, "Math").json()["id"]
    assert create_note(client, auth, csrf_headers, "Limits", "My course notes", folder).status_code == 201
    assert create_note(client, auth_b, csrf_headers, "Private", "Another person's notes").status_code == 201
    doc = upload(client, auth, csrf_headers, parent_id=folder).json()["document_id"]
    assert wait_for_result(client, auth, doc)["status"] == "ready"
    queued = client.post(ROOT + "/export", cookies=auth, headers=csrf_headers)
    assert queued.status_code == 202
    assert client.post(ROOT + "/export", cookies=auth, headers=csrf_headers).status_code == 429
    url = ROOT + "/export/" + queued.json()["export_id"]
    assert client.get(url, cookies=auth_b).status_code == 404
    assert wait_for_export(client, url, auth)["status"] == "ready"
    assert client.post(url + "/download-link", cookies=auth, headers=csrf_headers,
                       json={"current_password": "wrong"}).status_code == 403

    def issue():
        response = client.post(url + "/download-link", cookies=auth, headers=csrf_headers,
                               json={"current_password": password})
        assert response.status_code == 200, response.text
        return response.json()["download_url"]

    first = issue()
    async def expire():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(update(StorageExportLink).where(
                StorageExportLink.token_hash == token_hash(first.rsplit("/", 1)[-1]),
            ).values(expires_at=utcnow() - timedelta(seconds=1)))

    client.portal.call(expire)
    assert client.get(first).status_code == 410
    link = issue()
    with ThreadPoolExecutor(max_workers=2) as pool:
        downloads = list(pool.map(lambda _: client.get(link), range(2)))
    assert sorted(result.status_code for result in downloads) == [200, 409]
    archive = next(result for result in downloads if result.status_code == 200)
    assert archive.headers["referrer-policy"] == "no-referrer"
    assert archive.headers["cache-control"] == "no-store"
    with ZipFile(BytesIO(archive.content)) as zipped:
        assert "profile.json" in zipped.namelist()
        assert "plan.json" in zipped.namelist()
        assert "password_hash" not in json.loads(zipped.read("profile.json"))
        notes = [name for name in zipped.namelist() if name.startswith("notes/")]
        assert len(notes) == 1 and notes[0].count("/") == 2 and notes[0].endswith("-Limits.md")
        assert zipped.read(notes[0]) == b"My course notes"
        assert any(name.startswith("documents/") for name in zipped.namelist())

    pending_link = issue()

    async def disable_owner():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(update(User).where(User.id == USER_A).values(status="disabled"))

    client.portal.call(disable_owner)
    assert client.get(pending_link).status_code == 404


def test_oversized_export_is_failed_without_download(client, auth_a, csrf_headers):
    client.app.state.settings.storage_export_max_bytes = 16
    queued = client.post(ROOT + "/export", cookies=auth_a, headers=csrf_headers)
    url = ROOT + "/export/" + queued.json()["export_id"]
    result = wait_for_export(client, url, auth_a)
    assert (result["status"], result["failure_code"], result["size_bytes"]) == ("failed", "EXPORT_TOO_LARGE", None)
    assert not list((client.app.state.settings.storage_document_root / "exports").glob("*.zip"))
