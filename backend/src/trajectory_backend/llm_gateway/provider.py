from __future__ import annotations

import hashlib
import json
import math
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Any, Protocol

from pydantic import BaseModel

from .schemas import LLMEmbedding, LLMMessage, LLMText

EMBEDDING_DIMENSIONS = 64
_TOKEN = re.compile(r"[\w\u0400-\u04FF]+", re.UNICODE)


def lexical_embedding(text: str, dimensions: int = EMBEDDING_DIMENSIONS) -> list[float]:
    """Deterministic hashed bag-of-words vector used when a provider is unavailable."""
    vector = [0.0] * dimensions
    for token in _TOKEN.findall(text.lower()):
        bucket = int(hashlib.sha256(token.encode("utf-8")).hexdigest(), 16) % dimensions
        vector[bucket] += 1.0
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0:
        return vector
    return [value / norm for value in vector]


@dataclass(frozen=True)
class ProviderCall:
    model: str
    messages: tuple[LLMMessage, ...]
    max_tokens: int
    temperature: float | None


class LLMProvider(Protocol):
    provider_name: str

    async def complete(
        self,
        *,
        model: str,
        messages: Sequence[LLMMessage],
        max_tokens: int,
        temperature: float | None,
    ) -> LLMText: ...

    async def embed(self, *, model: str, text: str) -> LLMEmbedding: ...


MockResponse = str | dict[str, Any] | list[Any] | BaseModel | LLMText | Exception


class MockLLMProvider:
    provider_name = "mock"

    def __init__(
        self,
        responses: Iterable[MockResponse] = (),
        *,
        model: str = "mock-model",
        provider: str = "mock",
    ) -> None:
        self._responses = list(responses)
        self._model = model
        self._provider = provider
        self.calls: list[ProviderCall] = []
        self.embedding_calls: list[tuple[str, str]] = []

    @property
    def remaining(self) -> int:
        return len(self._responses)

    async def complete(
        self,
        *,
        model: str,
        messages: Sequence[LLMMessage],
        max_tokens: int,
        temperature: float | None,
    ) -> LLMText:
        self.calls.append(
            ProviderCall(
                model=model,
                messages=tuple(messages),
                max_tokens=max_tokens,
                temperature=temperature,
            )
        )
        if not self._responses:
            raise AssertionError("mock provider has no scheduled response")
        response = self._responses.pop(0)
        if isinstance(response, Exception):
            raise response
        if isinstance(response, LLMText):
            return response
        if isinstance(response, BaseModel):
            content = response.model_dump_json()
        elif isinstance(response, (dict, list)):
            content = json.dumps(response, ensure_ascii=False)
        else:
            content = str(response)
        return LLMText(
            content=content,
            model=model or self._model,
            provider=self._provider,
        )

    async def embed(self, *, model: str, text: str) -> LLMEmbedding:
        self.embedding_calls.append((model, text))
        return LLMEmbedding(
            vector=lexical_embedding(text),
            model=model or self._model,
            provider=self._provider,
        )
