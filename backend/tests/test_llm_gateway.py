from __future__ import annotations

import json
import time

import httpx
import pytest
from pydantic import BaseModel, Field

from trajectory_backend.config import Settings
from trajectory_backend.llm_gateway import (
    GigaChatProvider,
    LLMConfigurationError,
    LLMGateway,
    LLMKeyInvalidError,
    LLMProviderUnavailableError,
    LLMRateLimitedError,
    LLMMessage,
    LLMTimeoutError,
    LLMValidationError,
    MockLLMProvider,
    ModelRegistry,
    SecretScrubber,
)

CREDENTIALS = "example-credentials-value"
ACCESS_TOKEN = "example-access-token"


class StructuredAnswer(BaseModel):
    answer: str
    score: int = Field(ge=0, le=10)


def future_expiry() -> int:
    return int((time.time() + 3600) * 1000)


def completion_payload(content: str) -> dict[str, object]:
    return {
        "model": "GigaChat-Configured",
        "choices": [{"message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 7, "completion_tokens": 3, "total_tokens": 10},
    }


def provider_with(handler) -> GigaChatProvider:
    return GigaChatProvider(
        credentials=CREDENTIALS,
        scope="GIGACHAT_API_PERS",
        auth_url="https://gigachat.test/api/v2/oauth",
        api_url="https://gigachat.test/api/v1/chat/completions",
        timeout_seconds=5,
        transport=httpx.MockTransport(handler),
    )


@pytest.mark.asyncio
async def test_complete_obtains_token_and_normalizes_response():
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.path == "/api/v2/oauth":
            assert request.headers["authorization"] == f"Basic {CREDENTIALS}"
            assert request.headers["rquid"]
            assert request.content == b"scope=GIGACHAT_API_PERS"
            return httpx.Response(
                200,
                json={"access_token": ACCESS_TOKEN, "expires_at": future_expiry()},
            )
        assert request.headers["authorization"] == f"Bearer {ACCESS_TOKEN}"
        body = json.loads(request.content)
        assert body["model"] == "configured-free-model"
        assert body["messages"][0] == {"role": "system", "content": "Synthetic task"}
        assert body["messages"][1] == {"role": "user", "content": "Synthetic payload"}
        assert body["max_tokens"] == 128
        assert body["temperature"] == 0.2
        return httpx.Response(200, json=completion_payload("Synthetic answer"))

    provider = provider_with(handler)
    try:
        result = await provider.complete(
            model="configured-free-model",
            messages=[
                LLMMessage(role="system", content="Synthetic task"),
                LLMMessage(role="user", content="Synthetic payload"),
            ],
            max_tokens=128,
            temperature=0.2,
        )
    finally:
        await provider.aclose()

    assert result.content == "Synthetic answer"
    assert result.model == "GigaChat-Configured"
    assert result.provider == "gigachat"
    assert (result.tokens_in, result.tokens_out) == (7, 3)
    assert [request.url.path for request in requests] == [
        "/api/v2/oauth",
        "/api/v1/chat/completions",
    ]


@pytest.mark.asyncio
async def test_access_token_is_cached_between_calls():
    auth_calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal auth_calls
        if request.url.path == "/api/v2/oauth":
            auth_calls += 1
            return httpx.Response(
                200,
                json={"access_token": ACCESS_TOKEN, "expires_at": future_expiry()},
            )
        return httpx.Response(200, json=completion_payload("ok"))

    provider = provider_with(handler)
    try:
        for _ in range(2):
            await provider.complete(
                model="configured-free-model",
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()

    assert auth_calls == 1


@pytest.mark.asyncio
async def test_provider_error_is_normalized_without_body():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v2/oauth":
            return httpx.Response(
                200, json={"access_token": ACCESS_TOKEN, "expires_at": future_expiry()}
            )
        return httpx.Response(500, text="sensitive upstream diagnostics")

    provider = provider_with(handler)
    try:
        with pytest.raises(LLMProviderUnavailableError) as error:
            await provider.complete(
                model="configured-free-model",
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()

    assert error.value.code == "LLM_PROVIDER_UNAVAILABLE"
    assert "sensitive upstream diagnostics" not in str(error.value)


@pytest.mark.asyncio
async def test_timeout_is_normalized():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("synthetic timeout", request=request)

    provider = provider_with(handler)
    try:
        with pytest.raises(LLMTimeoutError) as error:
            await provider.complete(
                model="configured-free-model",
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()

    assert error.value.code == "LLM_PROVIDER_UNAVAILABLE"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "status,expected",
    [
        (401, LLMKeyInvalidError),
        (403, LLMKeyInvalidError),
        (429, LLMRateLimitedError),
        (503, LLMProviderUnavailableError),
    ],
)
async def test_auth_statuses_are_normalized(status, expected):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"error": "sensitive"})

    provider = provider_with(handler)
    try:
        with pytest.raises(expected):
            await provider.complete(
                model="configured-free-model",
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()


@pytest.mark.asyncio
async def test_invalid_completion_payload_is_provider_error():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v2/oauth":
            return httpx.Response(
                200, json={"access_token": ACCESS_TOKEN, "expires_at": future_expiry()}
            )
        return httpx.Response(200, json={"choices": []})

    provider = provider_with(handler)
    try:
        with pytest.raises(LLMProviderUnavailableError):
            await provider.complete(
                model="configured-free-model",
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()


def test_model_registry_uses_configured_names_and_cheapest_free_setting():
    settings = Settings(
        llm_model_free="free-explicit",
        llm_model_plus="plus-model",
        llm_model_pro="pro-model",
        gigachat_free_model_set=("free-cheapest", "free-explicit", "free-expensive"),
    )
    registry = ModelRegistry(settings)
    assert registry.model_for("free") == "free-explicit"
    assert registry.model_for("plus") == "plus-model"
    assert registry.model_for("pro") == "pro-model"

    fallback = ModelRegistry(
        Settings(
            gigachat_free_model_set=("free-cheapest", "free-expensive"),
        )
    )
    assert fallback.model_for("free") == "free-cheapest"


def test_model_registry_rejects_missing_or_out_of_set_model():
    with pytest.raises(LLMConfigurationError):
        ModelRegistry(Settings()).model_for("free")
    with pytest.raises(LLMConfigurationError):
        ModelRegistry(Settings(llm_model_free="not-in-set", gigachat_free_model_set=("a",))).model_for(
            "free"
        )
    with pytest.raises(LLMConfigurationError):
        ModelRegistry(Settings()).model_for("plus")
    with pytest.raises(LLMConfigurationError):
        ModelRegistry(Settings()).model_for("unknown")


@pytest.mark.asyncio
async def test_structured_complete_validates_pydantic_schema():
    provider = MockLLMProvider(['{"answer": "synthetic", "score": 8}'])
    gateway = LLMGateway(
        provider,
        ModelRegistry(Settings(gigachat_free_model_set=("free-model",))),
    )

    result = await gateway.structured_complete(
        "Synthetic task",
        {"question": "Synthetic question"},
        StructuredAnswer,
        "synthetic-purpose",
        64,
    )

    assert result == StructuredAnswer(answer="synthetic", score=8)
    assert len(provider.calls) == 1
    call = provider.calls[0]
    assert call.model == "free-model"
    assert call.messages[0].role == "system"
    assert "JSON Schema" in call.messages[0].content
    assert "Synthetic question" in call.messages[1].content


@pytest.mark.asyncio
async def test_structured_complete_retries_once_after_invalid_schema():
    provider = MockLLMProvider(['{"answer": "missing score"}', '{"answer": "ok", "score": 10}'])
    gateway = LLMGateway(
        provider,
        ModelRegistry(Settings(gigachat_free_model_set=("free-model",))),
    )

    result = await gateway.structured_complete(
        "Synthetic task", "Synthetic payload", StructuredAnswer, "synthetic-purpose", 64
    )

    assert result.score == 10
    assert len(provider.calls) == 2


@pytest.mark.asyncio
async def test_structured_complete_fails_after_one_invalid_retry():
    provider = MockLLMProvider(["not json", "still not json"])
    gateway = LLMGateway(
        provider,
        ModelRegistry(Settings(gigachat_free_model_set=("free-model",))),
    )

    with pytest.raises(LLMValidationError) as error:
        await gateway.structured_complete(
            "Synthetic task", "Synthetic payload", StructuredAnswer, "synthetic-purpose", 64
        )

    assert error.value.code == "LLM_VALIDATION_FAILED"
    assert len(provider.calls) == 2


@pytest.mark.asyncio
async def test_structured_complete_honours_zero_retries():
    provider = MockLLMProvider(["not json", '{"answer": "ok", "score": 10}'])
    gateway = LLMGateway(
        provider,
        ModelRegistry(Settings(gigachat_free_model_set=("free-model",))),
    )

    with pytest.raises(LLMValidationError):
        await gateway.structured_complete(
            "Synthetic task",
            "Synthetic payload",
            StructuredAnswer,
            "synthetic-purpose",
            64,
            validation_retries=0,
        )

    assert len(provider.calls) == 1


def test_scrubber_removes_known_secrets_and_token_formats():
    scrubber = SecretScrubber([CREDENTIALS, ACCESS_TOKEN])
    message = (
        f"Authorization: Bearer {ACCESS_TOKEN} "
        f"Authorization: Basic {CREDENTIALS} "
        f"access_token={ACCESS_TOKEN}"
    )
    cleaned = scrubber.scrub(message)
    assert ACCESS_TOKEN not in cleaned
    assert CREDENTIALS not in cleaned
    assert cleaned.count("[REDACTED]") >= 3

@pytest.mark.asyncio
async def test_embed_returns_vector_and_usage():
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.path == "/api/v2/oauth":
            return httpx.Response(
                200,
                json={"access_token": ACCESS_TOKEN, "expires_at": future_expiry()},
            )
        assert request.url.path == "/api/v1/embeddings"
        body = json.loads(request.content)
        assert body == {"model": "EmbeddingsGigaR", "input": ["Synthetic text"]}
        return httpx.Response(
            200,
            json={
                "model": "EmbeddingsGigaR",
                "data": [{"embedding": [0.1, -0.2, 0.3]}],
                "usage": {"prompt_tokens": 4},
            },
        )

    provider = provider_with(handler)
    try:
        result = await provider.embed(model="EmbeddingsGigaR", text="Synthetic text")
    finally:
        await provider.aclose()

    assert result.vector == [0.1, -0.2, 0.3]
    assert result.model == "EmbeddingsGigaR"
    assert result.tokens_in == 4
    assert [request.url.path for request in requests] == [
        "/api/v2/oauth",
        "/api/v1/embeddings",
    ]
