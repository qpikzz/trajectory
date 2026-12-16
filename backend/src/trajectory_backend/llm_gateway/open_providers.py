from __future__ import annotations

import httpx

from .errors import (
    LLMKeyInvalidError,
    LLMProviderUnavailableError,
    LLMRateLimitedError,
    LLMTimeoutError,
)
from .provider import ProviderCall
from .schemas import LLMEmbedding, LLMMessage, LLMText


class _HttpProvider:
    provider_name = "http"

    def __init__(self, *, api_key: str, api_url: str, timeout_seconds: float, transport=None) -> None:
        self._api_key = api_key
        self._api_url = api_url
        self._timeout_seconds = timeout_seconds
        self._transport = transport

    async def _post(self, body: dict) -> httpx.Response:
        headers = {"Accept": "application/json", "Content-Type": "application/json", **self._headers()}
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout_seconds, transport=self._transport,
            ) as client:
                return await client.post(self._api_url, headers=headers, json=body)
        except httpx.TimeoutException:
            raise LLMTimeoutError("provider request timed out") from None
        except httpx.HTTPError:
            raise LLMProviderUnavailableError("provider request failed") from None

    async def embed(self, *, model: str, text: str) -> LLMEmbedding:
        raise LLMProviderUnavailableError("provider does not support embeddings")

    @staticmethod
    def _raise(response: httpx.Response) -> None:
        if response.status_code in {400, 401, 403}:
            raise LLMKeyInvalidError("provider rejected the API key")
        if response.status_code == 429:
            raise LLMRateLimitedError("provider rate limit")
        if response.status_code >= 500:
            raise LLMProviderUnavailableError("provider unavailable")
        if response.status_code not in {200, 201}:
            raise LLMProviderUnavailableError("unexpected provider response")


class OpenRouterProvider(_HttpProvider):
    provider_name = "openrouter"

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._api_key}"}

    async def complete(
        self, *, model: str, messages: list[LLMMessage] | tuple[LLMMessage, ...],
        max_tokens: int, temperature: float | None,
    ) -> LLMText:
        body: dict = {
            "model": model,
            "messages": [message.model_dump() for message in messages],
            "max_tokens": max_tokens,
        }
        if temperature is not None:
            body["temperature"] = temperature
        response = await self._post(body)
        self._raise(response)
        try:
            payload = response.json()
            content = payload["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError):
            raise LLMProviderUnavailableError("provider returned an invalid payload") from None
        if not isinstance(content, str):
            raise LLMProviderUnavailableError("provider returned an invalid payload")
        usage = payload.get("usage") if isinstance(payload, dict) else None
        tokens_in = int(usage.get("prompt_tokens", 0) or 0) if isinstance(usage, dict) else 0
        tokens_out = int(usage.get("completion_tokens", 0) or 0) if isinstance(usage, dict) else 0
        return LLMText(
            content=content, model=str(payload.get("model") or model),
            provider=self.provider_name, tokens_in=tokens_in, tokens_out=tokens_out,
        )


class ClaudeProvider(_HttpProvider):
    provider_name = "claude"

    def _headers(self) -> dict[str, str]:
        return {"x-api-key": self._api_key, "anthropic-version": "2023-06-01"}

    async def complete(
        self, *, model: str, messages: list[LLMMessage] | tuple[LLMMessage, ...],
        max_tokens: int, temperature: float | None,
    ) -> LLMText:
        system = "\n".join(m.content for m in messages if m.role == "system")
        chat = [
            {"role": m.role, "content": m.content}
            for m in messages if m.role in {"user", "assistant"}
        ]
        body: dict = {"model": model, "max_tokens": max_tokens, "messages": chat}
        if system:
            body["system"] = system
        if temperature is not None:
            body["temperature"] = temperature
        response = await self._post(body)
        self._raise(response)
        try:
            payload = response.json()
            blocks = payload["content"]
            content = "".join(block["text"] for block in blocks if block.get("type") == "text")
        except (ValueError, KeyError, TypeError):
            raise LLMProviderUnavailableError("provider returned an invalid payload") from None
        if not content:
            raise LLMProviderUnavailableError("provider returned an invalid payload")
        usage = payload.get("usage") if isinstance(payload, dict) else None
        tokens_in = int(usage.get("input_tokens", 0) or 0) if isinstance(usage, dict) else 0
        tokens_out = int(usage.get("output_tokens", 0) or 0) if isinstance(usage, dict) else 0
        return LLMText(
            content=content, model=str(payload.get("model") or model),
            provider=self.provider_name, tokens_in=tokens_in, tokens_out=tokens_out,
        )
