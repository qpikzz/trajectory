from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any, Literal, TypeVar

from anyio import CancelScope, fail_after
from pydantic import BaseModel, ValidationError

from ..config import Settings
from .errors import LLMConfigurationError, LLMValidationError
from .openrouter import require_free_openrouter_model
from .provider import LLMProvider
from .schemas import LLMMessage, LLMText
from .usage import TokenUsage

Plan = Literal["free", "plus", "pro"]
SchemaT = TypeVar("SchemaT", bound=BaseModel)


class ModelRegistry:
    def __init__(self, settings: Settings) -> None:
        self._free_model = settings.llm_model_free.strip()
        self._plus_model = settings.llm_model_plus.strip()
        self._pro_model = settings.llm_model_pro.strip()
        self._embedding_model = settings.llm_embedding_model.strip() or "local-lexical"

    def embedding_model(self) -> str:
        return self._embedding_model

    def model_for(self, plan: str) -> str:
        if plan == "free":
            model = self._free_model
        elif plan == "plus":
            model = self._plus_model
        elif plan == "pro":
            model = self._pro_model
        else:
            raise LLMConfigurationError(f"unknown LLM plan: {plan}")
        if not model:
            raise LLMConfigurationError(f"LLM model for plan '{plan}' is not configured")
        return require_free_openrouter_model(model)


class LLMGateway:
    def __init__(
        self, provider: LLMProvider, registry: ModelRegistry, usage: TokenUsage | None = None,
    ) -> None:
        self._provider = provider
        self._registry = registry
        self._usage = usage

    async def complete(
        self,
        task: str,
        payload: str | Mapping[str, Any] | BaseModel | None,
        purpose: str,
        max_tokens: int,
        *,
        plan: str = "free",
        user_id: str | None = None,
        temperature: float | None = None,
    ) -> LLMText:
        if max_tokens <= 0:
            raise ValueError("max_tokens must be positive")
        messages = [
            LLMMessage(role="system", content=task),
        ]
        rendered = _render_payload(payload)
        if rendered:
            messages.append(LLMMessage(role="user", content=rendered))
        if self._usage is None:
            return await self._provider.complete(
                model=self._registry.model_for(plan), messages=messages,
                max_tokens=max_tokens, temperature=temperature,
            )
        if user_id is None:
            raise LLMConfigurationError("Metered gateway requires a server-side user ID")

        # UTF-8 bytes plus fixed framing overhead is a conservative estimate for text.
        input_tokens = sum(len(message.content.encode("utf-8")) + 16 for message in messages) + 32
        request_id, model = await self._usage.reserve(
            user_id, purpose, self._provider.provider_name, self._registry.model_for,
            input_tokens + max_tokens,
        )
        try:
            with fail_after(self._usage.call_timeout):
                response = await self._provider.complete(
                    model=model, messages=messages, max_tokens=max_tokens, temperature=temperature,
                )
        except BaseException:
            with CancelScope(shield=True):
                await self._usage.release(user_id, request_id)
            raise
        with CancelScope(shield=True):
            await self._usage.settle(
                user_id, request_id, response.tokens_in or input_tokens,
                response.tokens_out or len(response.content.encode("utf-8")),
            )
        return response

    async def structured_complete(
        self,
        task: str,
        payload: str | Mapping[str, Any] | BaseModel | None,
        schema: type[SchemaT],
        purpose: str,
        max_tokens: int,
        validation_retries: int = 1,
        *,
        plan: str = "free",
        user_id: str | None = None,
        temperature: float | None = None,
    ) -> SchemaT:
        if validation_retries not in {0, 1}:
            raise ValueError("validation_retries must be 0 or 1")
        schema_json = json.dumps(schema.model_json_schema(), ensure_ascii=False)
        structured_task = (
            f"{task}\n\n"
            "Return exactly one JSON object that matches this JSON Schema. "
            "Do not add prose or Markdown code fences.\n"
            f"{schema_json}"
        )
        for _ in range(validation_retries + 1):
            response = await self.complete(
                structured_task,
                payload,
                purpose,
                max_tokens,
                plan=plan,
                user_id=user_id,
                temperature=temperature,
            )
            try:
                data = _parse_json_object(response.content)
                return schema.model_validate(data)
            except (ValueError, ValidationError):
                continue
        raise LLMValidationError("LLM response does not match the requested schema")

    async def embed(
        self,
        text: str,
        purpose: str = "indexing",
        *,
        plan: str = "free",
        user_id: str | None = None,
    ) -> list[float]:
        if not text.strip():
            return []
        model = self._registry.embedding_model()
        if self._usage is None:
            result = await self._provider.embed(model=model, text=text)
            return result.vector
        if user_id is None:
            raise LLMConfigurationError("Metered gateway requires a server-side user ID")
        estimated_tokens = max(1, len(text.encode("utf-8")) // 4)
        request_id, model = await self._usage.reserve(
            user_id, purpose, self._provider.provider_name, lambda _plan: model, estimated_tokens,
        )
        try:
            with fail_after(self._usage.call_timeout):
                result = await self._provider.embed(model=model, text=text)
        except BaseException:
            with CancelScope(shield=True):
                await self._usage.release(user_id, request_id)
            raise
        with CancelScope(shield=True):
            await self._usage.settle(
                user_id, request_id, result.tokens_in or estimated_tokens, 0,
            )
        return result.vector


def _render_payload(payload: str | Mapping[str, Any] | BaseModel | None) -> str:
    if payload is None:
        return ""
    if isinstance(payload, str):
        return payload
    if isinstance(payload, BaseModel):
        return payload.model_dump_json()
    return json.dumps(payload, ensure_ascii=False, sort_keys=True)


def _parse_json_object(content: str) -> object:
    text = content.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return json.loads(text)
