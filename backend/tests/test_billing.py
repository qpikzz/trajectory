from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from unittest.mock import AsyncMock
import secrets

import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from trajectory_backend.auth_models import User
from trajectory_backend.billing_models import AdminReauth, PlanChangeAudit
from trajectory_backend.models import utcnow
from trajectory_backend.services import documents, storage_quota
from trajectory_backend.errors import ApiError

from .conftest import USER_A
from .test_chats_multi import create_chat
from .test_documents import upload, wait_for_result

API = "/api/v1"
ME = API + "/billing/me"
PLANS = API + "/billing/plans"
REAUTH = API + "/admin/reauth"
TARGET = API + "/admin/users/" + USER_A + "/plan"
CHANGE = {"plan": "plus", "reason_code": "pilot"}


@pytest.fixture
def admin(client, seed_account):
    def make(name):
        password, _ = seed_account(name)

        async def promote():
            async with client.app.state.sessionmaker.begin() as session:
                await session.execute(update(User).where(User.username == name).values(role="admin"))

        client.portal.call(promote)
        headers = {"Origin": "http://testserver", "X-CSRF-Token": client.get(API + "/auth/csrf").json()["csrf_token"]}
        challenge = client.post(API + "/auth/login", headers=headers, json={
            "identifier": name, "password": password,
        }).json()
        assert challenge["status"] == "2fa_required"
        code = client.app.state.mail_sender.codes("login_code")[-1]
        answer = client.post(API + "/auth/login/verify", headers=headers, json={
            "challenge_id": challenge["challenge_id"], "code": code, "trust_device": False,
        })
        assert answer.status_code == 200 and answer.json()["user"]["role"] == "admin"
        credentials = {
            "Origin": "http://testserver",
            "X-CSRF-Token": client.cookies["csrf"],
            "Cookie": f"sid={client.cookies['sid']}; csrf={client.cookies['csrf']}",
        }
        client.cookies.clear()
        return credentials, password
    return make


def proof(client, admin_session):
    headers, password = admin_session
    credentials = {"current_password": password, "action": "change_plan"}
    issued = client.post(REAUTH, headers=headers, json=credentials)
    assert issued.status_code == 202
    code = client.app.state.mail_sender.codes("admin_plan_code")[-1]
    result = client.post(REAUTH, headers=headers, json={**credentials, "second_factor_code": code})
    assert result.status_code == 200
    assert result.json()["expires_in"] <= 600
    return {**headers, "X-Reauth-Token": result.json()["reauth_token"]}


def history(client):
    async def read():
        async with client.app.state.sessionmaker() as session:
            return (await session.scalars(select(PlanChangeAudit))).all()
    return client.portal.call(read)


@pytest.mark.asyncio
async def test_postgres_storage_totals_are_json_integers(client):
    session = AsyncMock()
    session.scalar.side_effect = [Decimal("0"), Decimal("123")]
    quota = await storage_quota.quota(session, client.app.state.settings, USER_A, "free")
    assert type(quota["used_bytes"]) is int and quota["used_bytes"] == 0
    assert type(quota["reserved_bytes"]) is int and quota["reserved_bytes"] == 123


def test_matrix_and_summary_use_deployment_limits(client, auth_a, csrf_headers):
    settings = client.app.state.settings
    settings.plan_config_version = "v2026"
    settings.plan_free_max_file_bytes = 12
    settings.llm_daily_tokens_free = 77
    matrix = client.get(PLANS).json()
    assert matrix["payment_status"] == "payment_in_development"
    assert matrix["version"] == "v2026"
    assert [plan["id"] for plan in matrix["plans"]] == ["free", "plus", "pro"]
    assert all("price" not in plan and "model" not in plan for plan in matrix["plans"])
    assert client.get(ME).status_code == 401
    assert client.post(PLANS, cookies=auth_a, json={"plan": "pro"}).status_code == 405
    forged = {"X-Plan": "pro", **csrf_headers}
    data = client.get(ME + "?plan=pro", cookies=auth_a, headers=forged)
    assert data.headers["cache-control"] == "no-store"
    assert data.json()["limits"] == matrix["plans"][0]
    assert data.json()["plan"] == "free"
    assert data.json()["usage"]["tokens_limit"] == 77
    assert data.json()["usage"]["extra_chats_used"] == 0
    assert client.post(API + "/chats", json={"name": "Demo", "plan": "pro"},
                       cookies=auth_a, headers=forged).status_code == 422
    assert upload(client, auth_a, forged, b"x" * 13).json()["error"]["code"] == "FILE_TOO_LARGE"
    assert client.patch(TARGET, cookies=auth_a, headers=forged, json=CHANGE).status_code == 403
    assert not history(client)
    settings.plan_free_model_class = "unsupported"
    invalid = client.get(PLANS)
    assert invalid.status_code == 500 and invalid.json()["error"]["code"] == "PLAN_CONFIG_INVALID"


def test_reauth_password_code_csrf_ttl_and_session_binding(client, auth_a, admin):
    first = admin("operator_one")
    second = admin("operator_two")
    headers, password = first
    credentials = {"action": "change_plan", "current_password": password}
    assert client.post(REAUTH, headers=headers, json={**credentials, "current_password": "wrong"}).status_code == 400
    assert client.post(REAUTH, headers=headers, json=credentials).status_code == 202
    code = client.app.state.mail_sender.codes("admin_plan_code")[-1]
    wrong = "123456" if code != "123456" else "654321"
    assert client.post(REAUTH, headers=headers, json={**credentials, "second_factor_code": wrong}).status_code == 400
    assert client.patch(TARGET, headers=headers, json=CHANGE).status_code == 403
    approved = proof(client, first)
    assert client.patch(TARGET, headers={**approved, "X-CSRF-Token": ""}, json=CHANGE).status_code == 403
    assert client.patch(TARGET, headers={**second[0], "X-Reauth-Token": approved["X-Reauth-Token"]},
                        json=CHANGE).status_code == 403
    for invalid in [{"plan": "ultimate"}, {"reason_code": "any free text"}, {"actor_id": USER_A}]:
        assert client.patch(TARGET, headers=approved, json={**CHANGE, **invalid}).status_code == 422

    async def expire():
        async with client.app.state.sessionmaker.begin() as session:
            stored = (await session.scalars(select(AdminReauth))).one()
            assert stored.code_hmac is None and stored.token_hash != approved["X-Reauth-Token"]
            stored.expires_at = utcnow() - timedelta(seconds=1)

    client.portal.call(expire)
    assert client.patch(TARGET, headers=approved, json=CHANGE).status_code == 403
    assert history(client) == []


def test_concurrent_admin_changes_have_single_immutable_audit(client, auth_a, admin):
    proofs = [proof(client, admin(name)) for name in ("operator_one", "operator_two")]

    def change(headers):
        return client.patch(TARGET, headers=headers, json=CHANGE)

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(change, proofs))
    assert [result.status_code for result in results] == [200, 200]
    assert sorted(result.json()["old_plan"] for result in results) == ["free", "plus"]
    assert change(proofs[0]).status_code == 403
    audit, = history(client)
    assert (audit.old_plan, audit.new_plan, audit.reason_code) == ("free", "plus", "pilot")
    assert len(audit.actor_ref) == len(audit.target_ref) == 64
    summary = client.get(ME, cookies=auth_a).json()
    assert summary["plan"] == "plus"
    assert all(result.json()["effective_at"] == summary["effective_at"] for result in results)

    async def attempt(statement):
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(statement)

    for statement in (update(PlanChangeAudit).values(reason_code="correction"), delete(PlanChangeAudit)):
        with pytest.raises(IntegrityError):
            client.portal.call(attempt, statement)
    assert len(history(client)) == 1


def test_downgrade_preserves_content_and_blocks_new_allocations(client, auth_a, admin, csrf_headers):
    settings = client.app.state.settings
    settings.chat_active_limit_free = 1
    settings.storage_quota_free = 8
    settings.plan_free_max_file_bytes = 16
    operator = admin("billing_operator")
    assert client.patch(TARGET, headers=proof(client, operator), json=CHANGE).status_code == 200
    uploads = upload(client, auth_a, csrf_headers)
    assert uploads.status_code == 202
    doc = uploads.json()
    assert wait_for_result(client, auth_a, doc["document_id"])["status"] == "ready"
    assert create_chat(client, auth_a, csrf_headers).status_code == 201
    assert create_chat(client, auth_a, csrf_headers, name="Physics").status_code == 201
    result = client.patch(TARGET, headers=proof(client, operator), json={**CHANGE, "plan": "free"})
    assert result.json()["old_plan"] == "plus"
    usage = client.get(ME, cookies=auth_a).json()["usage"]
    assert usage["extra_chats_used"] == 2 > usage["extra_chats_limit"]
    assert usage["storage_used_bytes"] > usage["storage_limit_bytes"] == 8
    assert usage["tokens_limit"] == settings.llm_daily_tokens_free
    assert len(client.get(API + "/chats", cookies=auth_a).json()["chats"]) == 2
    assert create_chat(client, auth_a, csrf_headers).json()["error"]["code"] == "CHAT_LIMIT_EXCEEDED"
    assert upload(client, auth_a, csrf_headers, b"tiny").json()["error"]["code"] == "QUOTA_EXCEEDED"
    path = API + "/storage/documents/" + doc["document_id"] + "/download"
    assert client.get(path, cookies=auth_a).status_code == 200
    assert client.delete(API + "/storage/nodes/" + doc["node_id"], cookies=auth_a, headers=csrf_headers).is_success
    assert client.get(ME, cookies=auth_a).json()["usage"]["storage_used_bytes"] == 0
    assert len(history(client)) == 2


def test_pending_upload_checks_file_limit_again_after_downgrade(client, auth_a):
    settings = client.app.state.settings
    settings.plan_free_max_file_bytes = 10

    async def run():
        maker = client.app.state.sessionmaker
        async with maker.begin() as session:
            owner = await session.get(User, USER_A)
            owner.plan = "pro"
        document_id = await documents.reserve(maker, settings, owner, 15)
        async with maker.begin() as session:
            await session.execute(update(User).where(User.id == USER_A).values(plan="free"))
        with pytest.raises(ApiError, match="FILE_TOO_LARGE"):
            await documents.create_document(maker, settings, USER_A, document_id, "test.md", None,
                                            "file", "md", "text/markdown", secrets.token_hex(32))

    client.portal.call(run)
