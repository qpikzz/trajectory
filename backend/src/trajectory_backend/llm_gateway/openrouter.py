from __future__ import annotations

from collections.abc import Sequence

import httpx
from pydantic import SecretStr

from ..config import Settings
from .errors import (
    LLMConfigurationError,
    LLMKeyInvalidError,
    LLMProviderUnavailableError,
    LLMRateLimitedError,
    LLMTimeoutError,
)
from .provider import ProviderCall, lexical_embedding
from .schemas import LLMEmbedding, LLMMessage, LLMText
from .scrubber import SecretScrubber

FREE_MODEL_SUFFIX = ":free"
DEFAULT_API_URL = "https://openrouter.ai/api/v1/chat/completions"


def is_free_openrouter_model(model: str) -> bool:
    value = model.strip()
    return bool(value) and value.endswith(FREE_MODEL_SUFFIX) and not any(
        character.isspace() for character in value
    )


def require_free_openrouter_model(model: str) -> str:
    value = model.strip()
    if not is_free_openrouter_model(value):
        raise LLMConfigurationError(
            "OpenRouter provider accepts only free models ending in ':free'"
        )
    return value


class OpenRouterProvider:
    provider_name = "openrouter"

    def __init__(
        self,
        *,
        api_key: SecretStr | str,
        api_url: str = DEFAULT_API_URL,
        timeout_seconds: float,
        app_url: str = "",
        app_title: str = "trajectory",
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = (
            api_key.get_secret_value()
            if isinstance(api_key, SecretStr)
            else api_key
        )
        self._api_url = api_url
        self._timeout_seconds = timeout_seconds
        self._app_url = app_url
        self._app_title = app_title
        self._transport = transport
        self._client: httpx.AsyncClient | None = None

    @classmethod
    def from_settings(
        cls, settings: Settings, *, transport: httpx.AsyncBaseTransport | None = None
    ) -> OpenRouterProvider:
        return cls(
            api_key=settings.openrouter_api_key,
            api_url=settings.openrouter_api_url,
            timeout_seconds=settings.openrouter_timeout_seconds,
            app_url=settings.app_public_url,
            transport=transport,
        )

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def complete(
        self,
        *,
        model: str,
        messages: Sequence[LLMMessage],
        max_tokens: int,
        temperature: float | None,
    ) -> LLMText:
        free_model = require_free_openrouter_model(model)
        if not self._api_key:
            raise LLMProviderUnavailableError("OpenRouter API key is not configured")
        call = ProviderCall(
            model=free_model,
            messages=tuple(messages),
            max_tokens=max_tokens,
            temperature=temperature,
        )
        headers = {
            "Accept": "application/json",
            "Authorization": f"Bearer {self._api_key}",
            "X-Title": self._app_title,
        }
        if self._app_url:
            headers["HTTP-Referer"] = self._app_url
        body: dict[str, object] = {
            "model": call.model,
            "messages": [message.model_dump() for message in call.messages],
            "max_tokens": call.max_tokens,
            "stream": False,
        }
        if call.temperature is not None:
            body["temperature"] = call.temperature
        response = await self._request("POST", self._api_url, headers=headers, json=body)
        self._raise_for_status(response)
        return self._parse_completion(response, call.model)

    async def embed(self, *, model: str, text: str) -> LLMEmbedding:
        # OpenRouter has no embedding endpoint. Keep RAG fully free and local:
        # deterministic hashed embeddings are computed without an external call.
        return LLMEmbedding(
            vector=lexical_embedding(text),
            model=model or "local-lexical",
            provider=self.provider_name,
            tokens_in=0,
        )

    async def _request(self, method: str, url: str, **kwargs: object) -> httpx.Response:
        try:
            client = self._get_client()
            return await client.request(method, url, **kwargs)
        except httpx.TimeoutException:
            raise LLMTimeoutError("OpenRouter request timed out") from None
        except httpx.HTTPError:
            raise LLMProviderUnavailableError("OpenRouter request failed") from None

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(self._timeout_seconds),
                verify=True,
                transport=self._transport,
                follow_redirects=False,
            )
        return self._client

    def _scrubber(self) -> SecretScrubber:
        return SecretScrubber(secret for secret in (self._api_key,) if secret)

    def _raise_for_status(self, response: httpx.Response) -> None:
        status = response.status_code
        if 200 <= status < 300:
            return
        if status in {401, 403}:
            raise LLMKeyInvalidError(
                self._scrubber().scrub(f"OpenRouter rejected credentials (HTTP {status})")
            )
        if status == 429:
            raise LLMRateLimitedError(
                self._scrubber().scrub("OpenRouter rate limit exceeded (HTTP 429)")
            )
        raise LLMProviderUnavailableError(
            self._scrubber().scrub(f"OpenRouter is unavailable (HTTP {status})")
        )

    def _json_object(self, response: httpx.Response, action: str) -> dict[str, object]:
        try:
            payload = response.json()
        except ValueError:
            raise LLMProviderUnavailableError(
                self._scrubber().scrub(f"{action} returned invalid JSON")
            ) from None
        if not isinstance(payload, dict):
            raise LLMProviderUnavailableError(
                self._scrubber().scrub(f"{action} returned an unexpected payload")
            )
        return payload

    def _parse_completion(self, response: httpx.Response, requested_model: str) -> LLMText:
        payload = self._json_object(response, "OpenRouter completion")
        choices = payload.get("choices")
        if not isinstance(choices, list) or not choices:
            raise LLMProviderUnavailableError("OpenRouter completion has no choices")
        first = choices[0]
        if not isinstance(first, dict):
            raise LLMProviderUnavailableError("OpenRouter completion choice is malformed")
        message = first.get("message")
        if not isinstance(message, dict) or not isinstance(message.get("content"), str):
            raise LLMProviderUnavailableError("OpenRouter completion has no content")

        usage = payload.get("usage")
        tokens_in = 0
        tokens_out = 0
        if isinstance(usage, dict):
            tokens_in = _non_negative_int(usage.get("prompt_tokens"))
            tokens_out = _non_negative_int(usage.get("completion_tokens"))

        model = payload.get("model")
        return LLMText(
            content=message["content"],
            model=model if isinstance(model, str) and model else requested_model,
            provider=self.provider_name,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
        )


def _non_negative_int(value: object) -> int:
    if isinstance(value, bool):
        return 0
    if isinstance(value, int):
        return max(value, 0)
    return 0
