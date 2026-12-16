from __future__ import annotations

import json
from datetime import datetime, timezone

import httpx
import pytest
from sqlalchemy import select

from trajectory_backend.auth_models import Consent
from trajectory_backend.errors import ApiError
from trajectory_backend.llm_gateway.open_providers import ClaudeProvider, OpenRouterProvider
from trajectory_backend.llm_gateway.schemas import LLMMessage
from trajectory_backend.provider_key_models import ProviderDek, ProviderKey
from trajectory_backend.services import provider_keys

from .conftest import USER_A

SETTINGS = "/api/v1/settings"
PRIVACY = "/api/v1/privacy"
KEY = "sk-synthetic-provider-key-1234567890"


def publish(directory, kind, version, scope="_"):
    target = directory / kind / scope / version
    target.mkdir(parents=True, exist_ok=True)
    (target / "metadata.json").write_text(json.dumps({
        "effective_at": datetime(2026, 1, 1, tzinfo=timezone.utc).isoformat(),
    }), encoding="utf-8")
    (target / "ru.md").write_text("Synthetic acceptance-test document.", encoding="utf-8")


def prepare_consents(client, tmp_path, *, ai=True, cross_v1=True, openrouter="v0.1"):
    config = client.app.state.settings
    config.privacy_documents_dir = tmp_path
    config.auth_ai_provider_document_version = "v0.1" if ai else None
    config.privacy_cross_border_versions = {"openrouter": openrouter} if cross_v1 else {}
    if ai:
        publish(tmp_path, "ai_provider_processing", "v0.1")
    if cross_v1:
        publish(tmp_path, "cross_border_transfer", "v0.1", "openrouter")


def accept(client, auth, csrf_headers, *, consent_type, scope=None, version="v0.1"):
    payload = {"consent_type": consent_type, "document_version": version, "accepted": True}
    if scope:
        payload["scope"] = scope
    response = client.post(PRIVACY + "/consents", cookies=auth, headers=csrf_headers, json=payload)
    assert response.status_code == 201, response.text
    return response


def allow_verify(monkeypatch, calls=None):
    async def fake(settings, provider, api_key, *, transport=None):
        if calls is not None:
            calls.append((provider, api_key))
        return None
    monkeypatch.setattr(provider_keys, "verify_with_provider", fake)


def test_key_lifecycle_encrypts_plaintext_and_requires_consents(
    client, tmp_path, auth_a, auth_b, csrf_headers, monkeypatch,
):
    prepare_consents(client, tmp_path)
    path = SETTINGS + "/llm-keys"
    body = {"provider": "openrouter", "api_key": KEY}
    assert client.post(path, cookies=auth_a, json=body).status_code == 403
    assert client.post(path, cookies=auth_a, headers=csrf_headers,
                       json=body).json()["error"]["code"] == "AI_PROVIDER_CONSENT_REQUIRED"

    accept(client, auth_a, csrf_headers, consent_type="ai_provider_processing")
    missing_cross = client.post(path, cookies=auth_a, headers=csrf_headers, json=body)
    assert missing_cross.status_code == 422
    assert missing_cross.json()["error"]["code"] == "CROSS_BORDER_CONSENT_REQUIRED"

    accept(client, auth_a, csrf_headers, consent_type="cross_border_transfer", scope="openrouter")
    calls = []
    allow_verify(monkeypatch, calls)
    created = client.post(path, cookies=auth_a, headers=csrf_headers, json=body)
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "verified"
    assert created.json()["last4"] == "7890"
    assert created.json()["provider"] == "openrouter"
    assert "api_key" not in created.json() and "ciphertext" not in created.json()
    assert calls == [("openrouter", KEY)]

    listed = client.get(path, cookies=auth_a).json()
    assert listed == {"keys": [{
        "provider": "openrouter", "last4": "7890", "key_version": "1",
        "created_at": created.json()["created_at"], "status": "verified",
    }]}
    assert KEY not in json.dumps(listed)

    async def stored():
        async with client.app.state.sessionmaker() as session:
            row = await session.scalar(select(ProviderKey).where(ProviderKey.user_id == USER_A))
            dek = await session.scalar(select(ProviderDek).where(ProviderDek.user_id == USER_A))
            return row, dek

    row, dek = client.portal.call(stored)
    assert row is not None and dek is not None
    assert row.ciphertext and KEY.encode() not in row.ciphertext
    assert row.last4 == "7890" and row.status == "verified"
    assert row.ciphertext != row.nonce

    async def decrypt():
        async with client.app.state.sessionmaker() as session:
            return await provider_keys.load_plaintext(session, client.app.state.settings, USER_A, "openrouter")

    assert client.portal.call(decrypt) == KEY

    assert client.post(path, cookies=auth_a, headers=csrf_headers,
                       json={"provider": "unknown", "api_key": KEY}).status_code == 422
    assert client.post(path, cookies=auth_a, headers=csrf_headers,
                       json={"provider": "openrouter", "api_key": "short"}).status_code == 422
    assert client.get(path, cookies=auth_b).json() == {"keys": []}

    verify = f"{path}/openrouter/verify"
    assert client.post(verify, cookies=auth_a, headers=csrf_headers).status_code == 200
    assert client.post(verify, cookies=auth_a, headers=csrf_headers).json()["last4"] == "7890"
    assert client.post(f"{path}/claude/verify", cookies=auth_a,
                       headers=csrf_headers).status_code == 404
    assert client.delete(path + "/openrouter", cookies=auth_a).status_code == 403
    assert client.delete(path + "/openrouter", cookies=auth_b,
                         headers=csrf_headers).status_code == 404
    assert client.delete(path + "/openrouter", cookies=auth_a, headers=csrf_headers).status_code == 204
    assert client.get(path, cookies=auth_a).json() == {"keys": []}

    async def remaining():
        async with client.app.state.sessionmaker() as session:
            return (
                await session.scalar(select(ProviderKey).where(ProviderKey.user_id == USER_A)),
                await session.scalar(select(ProviderDek).where(ProviderDek.user_id == USER_A)),
            )

    assert client.portal.call(remaining) == (None, None)


def test_verification_failure_marks_key_failed_and_returns_honest_error(
    client, tmp_path, auth_a, csrf_headers, monkeypatch,
):
    prepare_consents(client, tmp_path)
    accept(client, auth_a, csrf_headers, consent_type="ai_provider_processing")

    async def invalid(settings, provider, api_key, *, transport=None):
        raise ApiError(422, "PROVIDER_KEY_INVALID", "llm.key_invalid")

    monkeypatch.setattr(provider_keys, "verify_with_provider", invalid)
    accept(client, auth_a, csrf_headers, consent_type="cross_border_transfer", scope="openrouter")
    response = client.post(SETTINGS + "/llm-keys", cookies=auth_a, headers=csrf_headers,
                           json={"provider": "openrouter", "api_key": KEY})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "PROVIDER_KEY_INVALID"

    listed = client.get(SETTINGS + "/llm-keys", cookies=auth_a).json()["keys"]
    assert listed[0]["status"] == "failed" and listed[0]["last4"] == "7890"


def test_cross_border_revoke_removes_key_and_verification_uses_mock_http(
    client, tmp_path, auth_a, csrf_headers, monkeypatch,
):
    prepare_consents(client, tmp_path)
    accept(client, auth_a, csrf_headers, consent_type="ai_provider_processing")
    accept(client, auth_a, csrf_headers, consent_type="cross_border_transfer", scope="openrouter")

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/v1/key"
        assert request.headers["authorization"] == f"Bearer {KEY}"
        return httpx.Response(200, json={"data": {"label": "ok"}})

    original = provider_keys.verify_with_provider

    async def real_verify(settings, provider, api_key, *, transport=None):
        await original(
            settings, provider, api_key, transport=httpx.MockTransport(handler),
        )

    monkeypatch.setattr(provider_keys, "verify_with_provider", real_verify)
    created = client.post(SETTINGS + "/llm-keys", cookies=auth_a, headers=csrf_headers,
                          json={"provider": "openrouter", "api_key": KEY})
    assert created.status_code == 201, created.text

    withdrawn = client.delete(PRIVACY + "/consents/cross_border_transfer?scope=openrouter",
                              cookies=auth_a, headers=csrf_headers)
    assert withdrawn.status_code == 200
    assert client.get(SETTINGS + "/llm-keys", cookies=auth_a).json() == {"keys": []}

    async def decrypt():
        async with client.app.state.sessionmaker() as session:
            return await provider_keys.load_plaintext(session, client.app.state.settings, USER_A, "openrouter")

    assert client.portal.call(decrypt) is None


def test_verification_rejects_outdated_consent_version_and_provider_errors(
    client, tmp_path, auth_a, csrf_headers, monkeypatch,
):
    prepare_consents(client, tmp_path)
    config = client.app.state.settings
    async def seed():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(Consent(user_id=USER_A, consent_type="ai_provider_processing", document_version="v0.0"))

    client.portal.call(seed)
    response = client.post(SETTINGS + "/llm-keys", cookies=auth_a, headers=csrf_headers,
                           json={"provider": "openrouter", "api_key": KEY})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONSENT_VERSION_OUTDATED"

    config.auth_ai_provider_document_version = "v0.1"
    accept(client, auth_a, csrf_headers, consent_type="ai_provider_processing")
    accept(client, auth_a, csrf_headers, consent_type="cross_border_transfer", scope="openrouter")

    async def run(status_code):
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(status_code, json={"error": "hidden"})

        return await provider_keys.verify_with_provider(
            config, "openrouter", KEY, transport=httpx.MockTransport(handler),
        )

    for status_code, code in ((401, "PROVIDER_KEY_INVALID"), (429, "RATE_LIMITED"), (503, "LLM_PROVIDER_UNAVAILABLE")):
        with pytest.raises(ApiError) as error:
            client.portal.call(run, status_code)
        assert error.value.code == code

    # provider_for_user without a stored key must be an honest error, not a fallback to system key
    async def missing_key():
        async with client.app.state.sessionmaker() as session:
            return await provider_keys.provider_for_user(session, config, USER_A, "openrouter")

    with pytest.raises(ApiError) as error:
        client.portal.call(missing_key)
    assert error.value.code == "LLM_KEY_REQUIRED"



def test_open_provider_adapters_map_responses_and_errors():
    key = "synthetic"
    def openrouter(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == f"Bearer {key}"
        return httpx.Response(200, json={
            "model": "openrouter/test", "choices": [{"message": {"content": "answer"}}],
            "usage": {"prompt_tokens": 3, "completion_tokens": 2},
        })

    def claude(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-api-key"] == key
        assert request.headers["anthropic-version"] == "2023-06-01"
        return httpx.Response(200, json={
            "model": "claude-test", "content": [{"type": "text", "text": "answer"}],
            "usage": {"input_tokens": 4, "output_tokens": 1},
        })

    import asyncio

    async def run():
        provider = OpenRouterProvider(
            api_key=key, api_url="https://provider.test/chat", timeout_seconds=5,
            transport=httpx.MockTransport(openrouter),
        )
        result = await provider.complete(
            model="openrouter/test", messages=[LLMMessage(role="user", content="hi")],
            max_tokens=16, temperature=None,
        )
        assert (result.content, result.provider, result.tokens_in, result.tokens_out) == ("answer", "openrouter", 3, 2)
        claude_provider = ClaudeProvider(
            api_key=key, api_url="https://provider.test/messages", timeout_seconds=5,
            transport=httpx.MockTransport(claude),
        )
        second = await claude_provider.complete(
            model="claude-test", messages=[LLMMessage(role="user", content="hi")],
            max_tokens=16, temperature=None,
        )
        assert (second.content, second.provider, second.tokens_in, second.tokens_out) == ("answer", "claude", 4, 1)

    asyncio.run(run())
