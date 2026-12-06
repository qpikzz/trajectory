from __future__ import annotations

import io
import time
from concurrent.futures import ThreadPoolExecutor
from zipfile import ZIP_DEFLATED, ZipFile

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, TextStringObject

from trajectory_backend.config import Settings
from trajectory_backend.document_worker import process_queue
from trajectory_backend.main import create_app

ROOT = "/api/v1/storage"


@pytest.fixture
def client(tmp_path):
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'documents.db'}",
        storage_document_root=tmp_path / "objects-root",
        argon2_memory_kib=1024,
    )
    with TestClient(create_app(settings)) as test_client:
        yield test_client


def upload(client, auth, csrf, content=b"# Study notes\nPractice drawing diagrams.", name="study.md", **data):
    return client.post(
        ROOT + "/documents", cookies=auth, headers={**csrf, "X-Document-Size": str(len(content))},
        files={"file": (name, content)}, data=data,
    )


def wait_for_result(client, auth, document_id):
    root = client.app.state.settings.storage_document_root
    for _ in range(40):
        process_queue(root, 10)
        state = client.get(f"{ROOT}/documents/{document_id}", cookies=auth).json()
        if state["status"] in {"ready", "quarantined", "failed"}:
            return state
        time.sleep(0.1)
    pytest.fail("document worker did not report a terminal status")


def test_upload_tree_metadata_download_and_cleanup(client, auth_a, auth_b, csrf_headers):
    folder = client.post(ROOT + "/nodes", json={"name": "Course work", "kind": "folder"},
                         headers=csrf_headers, cookies=auth_a).json()["id"]
    content = b"# Study notes\nPractice drawing diagrams."
    response = upload(client, auth_a, csrf_headers, content, parent_id=folder)
    assert response.status_code == 202
    doc = response.json()
    assert wait_for_result(client, auth_a, doc["document_id"])["status"] == "ready"
    tree = client.get(ROOT + "/tree", params={"parent_id": folder}, cookies=auth_a).json()["nodes"]
    assert tree[0]["document_id"] == doc["document_id"]
    assert tree[0]["status"] == "ready"

    url = ROOT + "/documents/" + doc["document_id"]
    original = client.get(url + "/download", cookies=auth_a)
    assert original.status_code == 200 and original.content == content
    assert original.headers["content-disposition"].startswith("attachment;")
    assert original.headers["x-content-type-options"] == "nosniff"
    assert client.get(url, cookies=auth_b).status_code == 404
    assert client.get(url + "/download", cookies=auth_b).status_code == 404
    assert client.delete(ROOT + "/nodes/" + doc["node_id"], headers=csrf_headers, cookies=auth_b).status_code == 404
    assert client.get(ROOT + "/quota", cookies=auth_a).json()["used_bytes"] == len(content)

    assert client.delete(ROOT + "/nodes/" + folder, headers=csrf_headers, cookies=auth_a).status_code == 202
    assert client.get(url + "/download", cookies=auth_a).status_code == 404
    assert client.get(ROOT + "/quota", cookies=auth_a).json()["used_bytes"] == 0


def test_parallel_uploads_cannot_overspend_free_space(client, auth_a, csrf_headers):
    client.app.state.settings.storage_quota_free = 64
    content = b"# " + b"a" * 46
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: upload(client, auth_a, csrf_headers, content), range(2)))
    assert sorted(result.status_code for result in results) == [202, 413]
    report = client.get(ROOT + "/quota", cookies=auth_a).json()
    assert report["used_bytes"] == len(content) and report["reserved_bytes"] == 0


def test_unsupported_type_and_untrusted_name_leave_quota_unreserved(client, auth_a, csrf_headers):
    assert upload(client, auth_a, csrf_headers, name="study.exe").status_code == 415
    unsafe = upload(client, auth_a, csrf_headers, name="../study.md")
    assert unsafe.status_code == 422
    assert upload(client, auth_a, {}, name="study.md").status_code == 403
    quota = client.get(ROOT + "/quota", cookies=auth_a).json()
    assert quota["used_bytes"] == quota["reserved_bytes"] == 0


def docx_bytes(*, compression_limit=False, macro=False):
    target = io.BytesIO()
    with ZipFile(target, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Override PartName="/word/document.xml" ContentType='
            '"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '</Types>',
        )
        archive.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            '<w:body><w:p><w:r><w:t>Practice writing.</w:t></w:r></w:p></w:body></w:document>',
        )
        if macro:
            archive.writestr("word/vbaProject.bin", "inert format fixture")
        if compression_limit:
            archive.writestr("word/padding.txt", "a" * 50_000)
    return target.getvalue()


def pdf_bytes(*, encrypted=False, active=False):
    writer = PdfWriter()
    page = writer.add_blank_page(width=100, height=100)
    if encrypted:
        writer.encrypt("local-qa")
    if active:
        # Inert action marker with no executable content.
        page[NameObject("/AA")] = DictionaryObject({NameObject("/JS"): TextStringObject("")})
    target = io.BytesIO()
    writer.write(target)
    return target.getvalue()


@pytest.mark.parametrize("name,make_data,status", [
    ("lecture.pdf", pdf_bytes, "ready"),
    ("lecture.docx", docx_bytes, "ready"),
    ("encrypted.pdf", lambda: pdf_bytes(encrypted=True), "quarantined"),
    ("active.pdf", lambda: pdf_bytes(active=True), "quarantined"),
    ("sheet.docx", lambda: docx_bytes(macro=True), "quarantined"),
    ("compressed.docx", lambda: docx_bytes(compression_limit=True), "quarantined"),
    ("marker.md", lambda: b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE", "quarantined"),
])
def test_document_validation_in_worker(client, auth_a, csrf_headers, name, make_data, status):
    response = upload(client, auth_a, csrf_headers, make_data(), name=name)
    assert response.status_code == 202, response.text
    document_id = response.json()["document_id"]
    state = wait_for_result(client, auth_a, document_id)
    assert state["status"] == status, state
    original = client.get(f"{ROOT}/documents/{document_id}/download", cookies=auth_a)
    assert original.status_code == (200 if status == "ready" else 409)
