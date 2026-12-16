from __future__ import annotations

import json

import httpx
import pytest
from pydantic import BaseModel, Field

from trajectory_backend.config import Settings
from trajectory_backend.llm_gateway import (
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
    OpenRouterProvider,
    SecretScrubber,
)

API_KEY = "example-openrouter-key-value"
MODEL = "deepseek/deepseek-v4-flash-0731"


class StructuredAnswer(BaseModel):
    answer: str
    score: int = Field(ge=0, le=10)


def completion_payload(content: str) -> dict[str, object]:
    return {
        "model": MODEL,
        "choices": [{"message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 7, "completion_tokens": 3, "total_tokens": 10},
    }


def provider_with(handler) -> OpenRouterProvider:
    return OpenRouterProvider(
        api_key=API_KEY,
        api_url="https://openrouter.test/api/v1/chat/completions",
        timeout_seconds=5,
        app_url="https://trajectory.test",
        transport=httpx.MockTransport(handler),
    )


@pytest.mark.asyncio
async def test_complete_calls_openrouter_with_bearer_and_normalizes_response():
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        assert request.url.path == "/api/v1/chat/completions"
        assert request.headers["authorization"] == f"Bearer {API_KEY}"
        assert request.headers["http-referer"] == "https://trajectory.test"
        assert request.headers["x-title"] == "trajectory"
        body = json.loads(request.content)
        assert body["model"] == MODEL
        assert body["messages"][0] == {"role": "system", "content": "Synthetic task"}
        assert body["messages"][1] == {"role": "user", "content": "Synthetic payload"}
        assert body["max_tokens"] == 128
        assert body["temperature"] == 0.2
        assert body["stream"] is False
        return httpx.Response(200, json=completion_payload("Synthetic answer"))

    provider = provider_with(handler)
    try:
        result = await provider.complete(
            model=MODEL,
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
    assert result.model == MODEL
    assert result.provider == "openrouter"
    assert (result.tokens_in, result.tokens_out) == (7, 3)
    assert len(requests) == 1


@pytest.mark.asyncio
async def test_paid_openrouter_model_is_sent_to_provider():
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json=completion_payload("Synthetic answer"))

    provider = provider_with(handler)
    try:
        result = await provider.complete(
            model="vendor/paid-model",
            messages=[LLMMessage(role="user", content="Synthetic")],
            max_tokens=16,
            temperature=None,
        )
    finally:
        await provider.aclose()

    assert result.content == "Synthetic answer"
    assert len(requests) == 1
    assert json.loads(requests[0].content)["model"] == "vendor/paid-model"


@pytest.mark.asyncio
async def test_missing_api_key_is_provider_unavailable():
    provider = OpenRouterProvider(
        api_key="",
        api_url="https://openrouter.test/api/v1/chat/completions",
        timeout_seconds=5,
        transport=httpx.MockTransport(lambda request: httpx.Response(500)),
    )
    try:
        with pytest.raises(LLMProviderUnavailableError):
            await provider.complete(
                model=MODEL,
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()


@pytest.mark.asyncio
async def test_provider_error_is_normalized_without_body():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="sensitive upstream diagnostics")

    provider = provider_with(handler)
    try:
        with pytest.raises(LLMProviderUnavailableError) as error:
            await provider.complete(
                model=MODEL,
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()

    assert error.value.code == "LLM_PROVIDER_UNAVAILABLE"
    assert "sensitive upstream diagnostics" not in str(error.value)
    assert API_KEY not in str(error.value)


@pytest.mark.asyncio
async def test_timeout_is_normalized():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("synthetic timeout", request=request)

    provider = provider_with(handler)
    try:
        with pytest.raises(LLMTimeoutError) as error:
            await provider.complete(
                model=MODEL,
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
        (402, LLMProviderUnavailableError),
        (404, LLMProviderUnavailableError),
        (429, LLMRateLimitedError),
        (503, LLMProviderUnavailableError),
    ],
)
async def test_statuses_are_normalized(status, expected):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"error": "sensitive"})

    provider = provider_with(handler)
    try:
        with pytest.raises(expected):
            await provider.complete(
                model=MODEL,
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()


@pytest.mark.asyncio
async def test_invalid_completion_payload_is_provider_error():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": []})

    provider = provider_with(handler)
    try:
        with pytest.raises(LLMProviderUnavailableError):
            await provider.complete(
                model=MODEL,
                messages=[LLMMessage(role="user", content="Synthetic")],
                max_tokens=16,
                temperature=None,
            )
    finally:
        await provider.aclose()


def test_blank_cross_border_versions_env_uses_empty_mapping(monkeypatch):
    monkeypatch.setenv("PRIVACY_CROSS_BORDER_VERSIONS", "")
    settings = Settings(_env_file=None)
    assert settings.privacy_cross_border_versions == {}


def test_model_registry_uses_configured_models_per_plan():
    settings = Settings(
        llm_model_free="deepseek/deepseek-v4-flash-0731",
        llm_model_plus="deepseek/deepseek-chat",
        llm_model_pro="deepseek/deepseek-v4.1-flash-1017",
    )
    registry = ModelRegistry(settings)
    assert registry.model_for("free") == "deepseek/deepseek-v4-flash-0731"
    assert registry.model_for("plus") == "deepseek/deepseek-chat"
    assert registry.model_for("pro") == "deepseek/deepseek-v4.1-flash-1017"
    assert registry.embedding_model() == "local-lexical"


def test_model_registry_rejects_missing_or_invalid_models():
    with pytest.raises(LLMConfigurationError):
        ModelRegistry(Settings(_env_file=None)).model_for("free")
    for value in ("", "   ", "vendor/bad model"):
        with pytest.raises(LLMConfigurationError):
            ModelRegistry(Settings(_env_file=None, llm_model_free=value)).model_for("free")
    with pytest.raises(LLMConfigurationError):
        ModelRegistry(Settings(_env_file=None)).model_for("plus")
    with pytest.raises(LLMConfigurationError):
        ModelRegistry(Settings(_env_file=None)).model_for("unknown")


@pytest.mark.asyncio
async def test_openrouter_embeddings_are_local_and_do_not_call_network():
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(500)

    provider = provider_with(handler)
    try:
        result = await provider.embed(model="local-lexical", text="derivative limits")
    finally:
        await provider.aclose()

    assert len(result.vector) == 64
    assert result.model == "local-lexical"
    assert result.provider == "openrouter"
    assert requests == []


@pytest.mark.asyncio
async def test_structured_complete_validates_pydantic_schema():
    provider = MockLLMProvider(['{"answer": "synthetic", "score": 8}'])
    gateway = LLMGateway(
        provider,
        ModelRegistry(Settings(_env_file=None, llm_model_free="mock/deepseek-chat")),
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
    assert call.model == "mock/deepseek-chat"
    assert call.messages[0].role == "system"
    assert "JSON Schema" in call.messages[0].content
    assert "Synthetic question" in call.messages[1].content


@pytest.mark.asyncio
async def test_structured_complete_retries_once_after_invalid_schema():
    provider = MockLLMProvider(['{"answer": "missing score"}', '{"answer": "ok", "score": 10}'])
    gateway = LLMGateway(
        provider,
        ModelRegistry(Settings(_env_file=None, llm_model_free="mock/deepseek-chat")),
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
        ModelRegistry(Settings(_env_file=None, llm_model_free="mock/deepseek-chat")),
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
        ModelRegistry(Settings(_env_file=None, llm_model_free="mock/deepseek-chat")),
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
    scrubber = SecretScrubber([API_KEY, "example-access-token"])
    message = (
        f"Authorization: Bearer {API_KEY} "
        f"Authorization: Basic example-access-token "
        f"access_token={API_KEY}"
    )
    cleaned = scrubber.scrub(message)
    assert API_KEY not in cleaned
    assert "example-access-token" not in cleaned
    assert cleaned.count("[REDACTED]") >= 3
