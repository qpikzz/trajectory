from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any, Literal, TypeVar

from anyio import CancelScope, fail_after
from pydantic import BaseModel, ValidationError

from ..config import Settings
from .errors import LLMConfigurationError, LLMValidationError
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
        self._free_model_set = tuple(
            model.strip() for model in settings.gigachat_free_model_set if model.strip()
        )

    def model_for(self, plan: str) -> str:
        if plan == "free":
            if self._free_model:
                if self._free_model_set and self._free_model not in self._free_model_set:
                    raise LLMConfigurationError(
                        "LLM_MODEL_FREE is not part of GIGACHAT_FREE_MODEL_SET"
                    )
                return self._free_model
            if self._free_model_set:
                # The configured set is ordered from the cheapest model.
                return self._free_model_set[0]
            raise LLMConfigurationError(
                "set LLM_MODEL_FREE or GIGACHAT_FREE_MODEL_SET for the free plan"
            )
        if plan == "plus" and self._plus_model:
            return self._plus_model
        if plan == "pro" and self._pro_model:
            return self._pro_model
        if plan not in {"plus", "pro"}:
            raise LLMConfigurationError(f"unknown LLM plan: {plan}")
        raise LLMConfigurationError(f"LLM model for plan '{plan}' is not configured")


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
