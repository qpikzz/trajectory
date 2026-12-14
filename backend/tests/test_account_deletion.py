from __future__ import annotations

from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

from sqlalchemy import delete, select

from trajectory_backend.deletion_models import DeletionReceipt
from trajectory_backend.document_files import document_path
from trajectory_backend.document_models import StoredDocument
from trajectory_backend.models import StorageNode, utcnow
from trajectory_backend.services import privacy_deletion

from .conftest import CSRF

PRIVACY = "/api/v1/privacy"


def deletion_client(seed_account, username="deleter"):
    password, token = seed_account(username, with_session=True)
    return password, {"sid": token, "csrf": CSRF}


def request_deletion(client, auth, headers, password, **extra):
    return client.post(
        PRIVACY + "/deletion",
        json={"current_password": password, "confirm": True, **extra},
        cookies=auth, headers=headers,
    )


def age_job(client, owner):
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            from sqlalchemy import update
            from trajectory_backend.deletion_models import DeletionJob
            await session.execute(
                update(DeletionJob).where(DeletionJob.user_id == owner).values(
                    execute_after=utcnow() - timedelta(minutes=1),
                )
            )

    client.portal.call(run)


def seed_content(client, auth, headers):
    owner = client.get("/api/v1/auth/me", cookies=auth).json()["user"]["id"]
    note = client.post(
        "/api/v1/notes", json={"title": "Private note", "markdown": "secret"},
        cookies=auth, headers=headers,
    )
    assert note.status_code == 201, note.text
    chat = client.get("/api/v1/chats", cookies=auth).json()["mentor_chat"]["id"]

    async def files():
        async with client.app.state.sessionmaker.begin() as session:
            node = StorageNode(user_id=owner, kind="document", display_name="doc.md")
            session.add(node)
            await session.flush()
            document = StoredDocument(
                node_id=node.id, user_id=owner, document_type="text", media_type="text/markdown",
                extension="md", size_bytes=4, checksum="0" * 64, status="ready", extracted_text="text",
            )
            session.add(document)
            await session.flush()
            return document.id

    document_id = client.portal.call(files)
    root = client.app.state.settings.storage_document_root
    path = document_path(root, "objects", document_id, "bin")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"data")
    return {"note_id": note.json()["id"], "chat_id": chat, "document_id": document_id, "path": path}


def test_request_status_read_only_and_cancel(client, seed_account, mail):
    owner = "deleter"
    password, auth = deletion_client(seed_account, owner)
    headers = {"X-CSRF-Token": CSRF, "Origin": "http://testserver"}
    seeded = seed_content(client, auth, headers)

    created = request_deletion(client, auth, headers, password)
    assert created.status_code == 202, created.text
    payload = created.json()
    assert payload["status"] == "scheduled"
    assert payload["cancel_token_delivery"] == "email"

    status = client.get(PRIVACY + "/deletion", cookies=auth).json()
    assert status["status"] == "scheduled" and status["cancelable"] is True

    blocked = client.post(
        "/api/v1/notes", json={"title": "Blocked", "markdown": "x"}, cookies=auth, headers=headers,
    )
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "DELETION_ALREADY_SCHEDULED"

    cancelled = client.delete(PRIVACY + "/deletion", cookies=auth, headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert client.get(PRIVACY + "/deletion", cookies=auth).json()["status"] == "cancelled"

    allowed = client.post(
        "/api/v1/notes", json={"title": "After cancel", "markdown": "ok"}, cookies=auth, headers=headers,
    )
    assert allowed.status_code == 201
    assert seeded["note_id"]


def test_cancel_by_once_token_and_foreign_token(client, seed_account, mail):
    password, auth = deletion_client(seed_account, "token_owner")
    headers = {"X-CSRF-Token": CSRF, "Origin": "http://testserver"}
    assert request_deletion(client, auth, headers, password).status_code == 202
    link = next(
        payload["link"] for template, _, payload, _ in mail.sent if template == "deletion_scheduled"
    )
    token = parse_qs(urlsplit(link).query)["cancel_token"][0]

    cancelled = client.post(PRIVACY + "/deletion/cancel", json={"cancel_token": token})
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"

    reused = client.post(PRIVACY + "/deletion/cancel", json={"cancel_token": token})
    assert reused.status_code == 400
    assert reused.json()["error"]["code"] == "DELETION_CANCEL_EXPIRED"

    foreign = client.post(PRIVACY + "/deletion/cancel", json={"cancel_token": "x" * 43})
    assert foreign.status_code == 400
    assert foreign.json()["error"]["code"] == "DELETION_CANCEL_EXPIRED"

    assert client.get(PRIVACY + "/deletion", cookies=auth).json()["status"] == "cancelled"


def test_worker_deletes_all_data_and_writes_receipt(client, seed_account):
    password, auth = deletion_client(seed_account, "worker_owner")
    headers = {"X-CSRF-Token": CSRF, "Origin": "http://testserver"}
    seeded = seed_content(client, auth, headers)
    assert request_deletion(client, auth, headers, password).status_code == 202
    owner_id = client.get("/api/v1/auth/me", cookies=auth).json()["user"]["id"]
    age_job(client, owner_id)

    processed = client.portal.call(
        privacy_deletion.process_due_deletions,
        client.app.state.sessionmaker, client.app.state.settings,
    )
    assert processed >= 1
    assert not seeded["path"].exists()

    async def inspect():
        async with client.app.state.sessionmaker() as session:
            from trajectory_backend.auth_models import User
            from sqlalchemy import func
            from trajectory_backend.db import Base
            user_left = await session.scalar(select(func.count()).select_from(User))
            residuals = {}
            for table in Base.metadata.sorted_tables:
                if "user_id" in table.c and table.name != "deletion_receipt":
                    count = await session.scalar(select(func.count()).select_from(table))
                    if count:
                        residuals[table.name] = int(count)
            receipts = (await session.scalars(select(DeletionReceipt))).all()
            return user_left, residuals, receipts, list(DeletionReceipt.__table__.columns.keys())

    user_left, residuals, receipts, columns = client.portal.call(inspect)
    assert user_left == 0
    assert residuals == {}
    assert len(receipts) == 1
    assert "user_id" not in columns and "email" not in columns and "ip" not in columns


def test_partial_failure_retries_idempotently(client, seed_account, monkeypatch):
    password, auth = deletion_client(seed_account, "retry_owner")
    headers = {"X-CSRF-Token": CSRF, "Origin": "http://testserver"}
    seed_content(client, auth, headers)
    assert request_deletion(client, auth, headers, password).status_code == 202
    owner_id = client.get("/api/v1/auth/me", cookies=auth).json()["user"]["id"]
    age_job(client, owner_id)

    real_delete = privacy_deletion.delete_user_files
    calls = {"count": 0}

    def flaky(settings, document_ids, export_ids):
        calls["count"] += 1
        if calls["count"] == 1:
            raise OSError("disk unavailable")
        real_delete(settings, document_ids, export_ids)

    monkeypatch.setattr(privacy_deletion, "delete_user_files", flaky)
    client.portal.call(
        privacy_deletion.process_due_deletions,
        client.app.state.sessionmaker, client.app.state.settings,
    )
    status = client.get(PRIVACY + "/deletion", cookies=auth).json()
    assert status["status"] == "running"

    async def failure_code():
        async with client.app.state.sessionmaker() as session:
            from trajectory_backend.deletion_models import DeletionJob
            return await session.scalar(select(DeletionJob.failure_code))

    assert client.portal.call(failure_code) == "DELETION_STEP_FAILED"
    client.portal.call(
        privacy_deletion.process_due_deletions,
        client.app.state.sessionmaker, client.app.state.settings,
    )
    async def receipt_count():
        async with client.app.state.sessionmaker() as session:
            return len((await session.scalars(select(DeletionReceipt))).all())

    assert client.portal.call(receipt_count) == 1


def test_second_factor_required_when_enabled(client, seed_account, mail):
    password, auth = deletion_client(seed_account, "twofa_owner")
    headers = {"X-CSRF-Token": CSRF, "Origin": "http://testserver"}
    client.app.state.settings.auth_2fa_enabled = True

    denied = request_deletion(client, auth, headers, password)
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "DELETION_REAUTH_REQUIRED"

    step_up = client.post(
        PRIVACY + "/deletion/step-up", json={"current_password": password},
        cookies=auth, headers=headers,
    )
    assert step_up.status_code == 202, step_up.text
    challenge_id = step_up.json()["challenge_id"]
    code = mail.codes("deletion_code")[-1]
    accepted = request_deletion(
        client, auth, headers, password,
        second_factor_code=code, challenge_id=challenge_id,
    )
    assert accepted.status_code == 202, accepted.text


def test_production_requires_retention_policy(client, seed_account):
    from trajectory_backend.config import Settings
    from trajectory_backend.errors import ApiError

    settings = Settings(
        _env_file=None, app_env="production",
        privacy_backup_retention_days=0, privacy_log_retention_days=0, privacy_audit_retention_days=0,
    )
    try:
        privacy_deletion.ensure_retention_configured(settings)
        raise AssertionError("production deletion must require retention")
    except ApiError as error:
        assert error.status_code == 503
        assert error.code == "DELETION_CONFIGURATION_REQUIRED"

    settings = Settings(
        _env_file=None, app_env="production",
        privacy_backup_retention_days=30, privacy_log_retention_days=90,
        privacy_audit_retention_days=365,
    )
    privacy_deletion.ensure_retention_configured(settings)
    assert client.portal.call(
        privacy_deletion.process_due_deletions,
        client.app.state.sessionmaker, settings,
    ) == 0


def test_wrong_password_does_not_schedule(client, seed_account):
    password, auth = deletion_client(seed_account, "wrong_pw")
    headers = {"X-CSRF-Token": CSRF, "Origin": "http://testserver"}
    response = request_deletion(client, auth, headers, "wrong-password-value")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "DELETION_REAUTH_REQUIRED"
    assert client.get(PRIVACY + "/deletion", cookies=auth).json()["status"] == "none"
