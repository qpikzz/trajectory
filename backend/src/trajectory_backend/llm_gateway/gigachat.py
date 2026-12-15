from __future__ import annotations

import time
import uuid
from collections.abc import Sequence
from pathlib import Path

import httpx
from pydantic import SecretStr

from ..config import Settings
from .errors import (
    LLMKeyInvalidError,
    LLMProviderUnavailableError,
    LLMRateLimitedError,
    LLMTimeoutError,
)
from .provider import ProviderCall
from .schemas import LLMEmbedding, LLMMessage, LLMText
from .scrubber import SecretScrubber

_TOKEN_REFRESH_MARGIN_SECONDS = 30.0


class GigaChatProvider:
    provider_name = "gigachat"

    def __init__(
        self,
        *,
        credentials: SecretStr | str,
        scope: str,
        auth_url: str,
        api_url: str,
        timeout_seconds: float,
        embeddings_url: str = "https://gigachat.devices.sberbank.ru/api/v1/embeddings",
        ca_bundle: Path | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._credentials = (
            credentials.get_secret_value()
            if isinstance(credentials, SecretStr)
            else credentials
        )
        self._scope = scope
        self._auth_url = auth_url
        self._api_url = api_url
        self._embeddings_url = embeddings_url
        self._timeout_seconds = timeout_seconds
        self._ca_bundle = ca_bundle
        self._transport = transport
        self._client: httpx.AsyncClient | None = None
        self._access_token: str | None = None
        self._token_expires_at = 0.0

    @classmethod
    def from_settings(
        cls, settings: Settings, *, transport: httpx.AsyncBaseTransport | None = None
    ) -> GigaChatProvider:
        return cls(
            credentials=settings.gigachat_credentials,
            scope=settings.gigachat_scope,
            auth_url=settings.gigachat_auth_url,
            api_url=settings.gigachat_api_url,
            embeddings_url=settings.gigachat_embeddings_url,
            timeout_seconds=settings.gigachat_timeout_seconds,
            ca_bundle=settings.gigachat_ca_bundle,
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
        call = ProviderCall(
            model=model,
            messages=tuple(messages),
            max_tokens=max_tokens,
            temperature=temperature,
        )
        token = await self._get_token()
        response = await self._post_completion(call, token)
        if response.status_code == 401:
            token = await self._get_token(force_refresh=True)
            response = await self._post_completion(call, token)
        self._raise_for_status(response, authenticated=False)
        return self._parse_completion(response, call.model)

    async def embed(self, *, model: str, text: str) -> LLMEmbedding:
        token = await self._get_token()
        response = await self._post_embeddings(model, text, token)
        if response.status_code == 401:
            token = await self._get_token(force_refresh=True)
            response = await self._post_embeddings(model, text, token)
        self._raise_for_status(response, authenticated=False)
        return self._parse_embedding(response, model)

    async def _get_token(self, *, force_refresh: bool = False) -> str:
        if (
            not force_refresh
            and self._access_token is not None
            and time.time() < self._token_expires_at - _TOKEN_REFRESH_MARGIN_SECONDS
        ):
            return self._access_token
        if not self._credentials:
            raise LLMProviderUnavailableError("GigaChat credentials are not configured")

        response = await self._request(
            "POST",
            self._auth_url,
            headers={
                "Accept": "application/json",
                "Authorization": f"Basic {self._credentials}",
                "RqUID": str(uuid.uuid4()),
            },
            data={"scope": self._scope},
        )
        self._raise_for_status(response, authenticated=True)
        payload = self._json_object(response, "GigaChat authentication")
        token = payload.get("access_token")
        expires_at = payload.get("expires_at")
        if not isinstance(token, str) or not token:
            raise LLMProviderUnavailableError("GigaChat did not return an access token")
        if not isinstance(expires_at, (int, float)):
            raise LLMProviderUnavailableError("GigaChat did not return token expiry")
        self._access_token = token
        self._token_expires_at = float(expires_at) / 1000.0
        return token

    async def _post_completion(self, call: ProviderCall, token: str) -> httpx.Response:
        body: dict[str, object] = {
            "model": call.model,
            "messages": [message.model_dump() for message in call.messages],
            "max_tokens": call.max_tokens,
            "stream": False,
        }
        if call.temperature is not None:
            body["temperature"] = call.temperature
        return await self._request(
            "POST",
            self._api_url,
            headers={
                "Accept": "application/json",
                "Authorization": f"Bearer {token}",
            },
            json=body,
        )

    async def _post_embeddings(self, model: str, text: str, token: str) -> httpx.Response:
        return await self._request(
            "POST",
            self._embeddings_url,
            headers={
                "Accept": "application/json",
                "Authorization": f"Bearer {token}",
            },
            json={"model": model, "input": [text]},
        )

    async def _request(self, method: str, url: str, **kwargs: object) -> httpx.Response:
        try:
            client = self._get_client()
            return await client.request(method, url, **kwargs)
        except httpx.TimeoutException:
            raise LLMTimeoutError("GigaChat request timed out") from None
        except httpx.HTTPError:
            raise LLMProviderUnavailableError("GigaChat request failed") from None

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            verify: bool | str = True
            if self._ca_bundle is not None:
                verify = str(self._ca_bundle)
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(self._timeout_seconds),
                verify=verify,
                transport=self._transport,
                follow_redirects=False,
            )
        return self._client

    def _scrubber(self) -> SecretScrubber:
        return SecretScrubber(
            secret
            for secret in (self._credentials, self._access_token)
            if secret
        )

    def _raise_for_status(self, response: httpx.Response, *, authenticated: bool) -> None:
        status = response.status_code
        if 200 <= status < 300:
            return
        if status in {400, 401, 403} or (authenticated and status == 422):
            raise LLMKeyInvalidError(
                self._scrubber().scrub(f"GigaChat rejected credentials (HTTP {status})")
            )
        if status == 429:
            raise LLMRateLimitedError(
                self._scrubber().scrub("GigaChat rate limit exceeded (HTTP 429)")
            )
        raise LLMProviderUnavailableError(
            self._scrubber().scrub(f"GigaChat is unavailable (HTTP {status})")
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
        payload = self._json_object(response, "GigaChat completion")
        choices = payload.get("choices")
        if not isinstance(choices, list) or not choices:
            raise LLMProviderUnavailableError("GigaChat completion has no choices")
        first = choices[0]
        if not isinstance(first, dict):
            raise LLMProviderUnavailableError("GigaChat completion choice is malformed")
        message = first.get("message")
        if not isinstance(message, dict) or not isinstance(message.get("content"), str):
            raise LLMProviderUnavailableError("GigaChat completion has no content")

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

    def _parse_embedding(self, response: httpx.Response, requested_model: str) -> LLMEmbedding:
        payload = self._json_object(response, "GigaChat embeddings")
        data = payload.get("data")
        if not isinstance(data, list) or not data or not isinstance(data[0], dict):
            raise LLMProviderUnavailableError("GigaChat embeddings have no data")
        raw_vector = data[0].get("embedding")
        if not isinstance(raw_vector, list) or not raw_vector:
            raise LLMProviderUnavailableError("GigaChat embeddings have no vector")
        vector: list[float] = []
        for value in raw_vector:
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise LLMProviderUnavailableError("GigaChat embeddings are malformed")
            vector.append(float(value))
        usage = payload.get("usage")
        tokens_in = _non_negative_int(usage.get("prompt_tokens")) if isinstance(usage, dict) else 0
        model = payload.get("model")
        return LLMEmbedding(
            vector=vector,
            model=model if isinstance(model, str) and model else requested_model,
            provider=self.provider_name,
            tokens_in=tokens_in,
        )


def _non_negative_int(value: object) -> int:
    if isinstance(value, bool):
        return 0
    if isinstance(value, int):
        return max(value, 0)
    return 0
