import json
from datetime import datetime, timezone

import pytest

from trajectory_backend.auth_models import Consent
from trajectory_backend.db import set_database_owner
from trajectory_backend.errors import ApiError

from .conftest import USER_A

PRIVACY = "/api/v1/privacy"


def publish(directory, kind, version, scope="_"):
    target = directory / kind / scope / version
    target.mkdir(parents=True, exist_ok=True)
    (target / "metadata.json").write_text(json.dumps({
        "effective_at": datetime(2026, 1, 1, tzinfo=timezone.utc).isoformat(),
    }), encoding="utf-8")
    (target / "ru.md").write_text("Synthetic acceptance-test document.", encoding="utf-8")


def test_published_documents_require_server_version(client, tmp_path, auth_a, csrf_headers):
    config = client.app.state.settings
    config.privacy_documents_dir = tmp_path
    config.auth_ai_provider_document_version = "v0.1"
    publish(tmp_path, "ai_provider_processing", "v0.1")
    publish(tmp_path, "ai_provider_processing", "demo-draft")
    docs = PRIVACY + "/documents/ai_provider_processing"
    published = client.get(docs + "?locale=ru")
    assert published.status_code == 200 and published.json()["version"] == "v0.1"
    assert published.headers["Cache-Control"] == "no-store"
    assert len(published.json()["content_hash"]) == 64
    assert client.get(docs + "?locale=en").status_code == 404
    assert client.get(docs + "?locale=ru&version=demo-draft").status_code == 404
    path = PRIVACY + "/consents"
    consent = {"consent_type": "ai_provider_processing", "document_version": "v0.1", "accepted": True}
    assert client.post(path, cookies=auth_a, json=consent).status_code == 403
    assert client.post(path, cookies=auth_a, headers=csrf_headers, json={
        **consent, "document_version": "demo-draft",
    }).status_code == 409
    assert client.post(path, cookies=auth_a, headers=csrf_headers, json={
        **consent, "accepted": False,
    }).status_code == 422


def test_withdrawal_blocks_gateway_and_keeps_history(client, tmp_path, auth_a, auth_b, csrf_headers):
    config = client.app.state.settings
    config.privacy_documents_dir = tmp_path
    config.auth_ai_provider_document_version = "v0.1"
    config.privacy_cross_border_versions = {"openrouter": "v0.1", "claude": "v0.1"}
    publish(tmp_path, "ai_provider_processing", "v0.1")
    publish(tmp_path, "cross_border_transfer", "v0.1", "openrouter")

    async def seed():
        async with client.app.state.sessionmaker.begin() as session:
            await set_database_owner(session, USER_A)
            session.add(Consent(user_id=USER_A, consent_type="ai_provider_processing", document_version="v0.1"))

    async def reserve(provider):
        usage = client.app.state.token_usage
        request_id, _ = await usage.reserve(USER_A, "chat", provider, lambda _: "mock", 10)
        await usage.release(USER_A, request_id)

    client.portal.call(seed)
    client.portal.call(reserve, "gigachat")
    path = PRIVACY + "/consents"
    scoped = {"consent_type": "cross_border_transfer", "scope": "openrouter", "document_version": "v0.1", "accepted": True}
    assert client.post(path, cookies=auth_a, headers=csrf_headers, json=scoped).status_code == 201
    client.portal.call(reserve, "openrouter")
    with pytest.raises(ApiError, match="CROSS_BORDER_CONSENT_REQUIRED"):
        client.portal.call(reserve, "claude")
    assert client.delete(path + "/cross_border_transfer?scope=openrouter",
                         cookies=auth_a, headers=csrf_headers).status_code == 200
    with pytest.raises(ApiError, match="CROSS_BORDER_CONSENT_REQUIRED"):
        client.portal.call(reserve, "openrouter")
    assert client.delete(path + "/ai_provider_processing", cookies=auth_b, headers=csrf_headers).status_code == 404
    assert client.delete(path + "/ai_provider_processing", cookies=auth_a, headers=csrf_headers).status_code == 200
    with pytest.raises(ApiError, match="AI_PROVIDER_CONSENT_REQUIRED"):
        client.portal.call(reserve, "gigachat")
    consent = {"consent_type": "ai_provider_processing", "document_version": "v0.1", "accepted": True}
    first = client.post(path, cookies=auth_a, headers=csrf_headers, json=consent)
    again = client.post(path, cookies=auth_a, headers=csrf_headers, json=consent)
    assert first.status_code == 201 and first.json() == again.json()
    client.portal.call(reserve, "gigachat")
    history = client.get(path, cookies=auth_a).json()["consents"]
    ai = [row for row in history if row["consent_type"] == "ai_provider_processing"]
    assert len(ai) == 2 and ai[0]["withdrawn_at"] and ai[1]["is_current"]
    assert client.get(path, cookies=auth_b).json()["consents"] == []


def test_draft_marker_is_not_a_publication_even_after_effective_date(client, tmp_path):
    client.app.state.settings.privacy_documents_dir = tmp_path
    publish(tmp_path, "privacy_policy", "v0.1")
    body = tmp_path / "privacy_policy" / "_" / "v0.1" / "ru.md"
    body.write_text("# Fixture\n\nПроект для согласования", encoding="utf-8")
    assert client.get(PRIVACY + "/documents/privacy_policy?locale=ru").status_code == 404
