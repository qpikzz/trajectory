from __future__ import annotations


class LLMGatewayError(Exception):
    code = "LLM_PROVIDER_UNAVAILABLE"
    message_key = "llm.provider_unavailable"
    http_status = 502

    def __init__(self, detail: str = "") -> None:
        self.detail = detail
        super().__init__(detail or self.message_key)


class LLMProviderUnavailableError(LLMGatewayError):
    code = "LLM_PROVIDER_UNAVAILABLE"
    message_key = "llm.provider_unavailable"
    http_status = 502


class LLMTimeoutError(LLMProviderUnavailableError):
    pass


class LLMKeyInvalidError(LLMGatewayError):
    code = "LLM_KEY_INVALID"
    message_key = "llm.key_invalid"
    http_status = 422


class LLMRateLimitedError(LLMGatewayError):
    code = "LLM_RATE_LIMITED"
    message_key = "llm.rate_limited"
    http_status = 429


class LLMValidationError(LLMGatewayError):
    code = "LLM_VALIDATION_FAILED"
    message_key = "llm.validation_failed"
    http_status = 422


class LLMConfigurationError(RuntimeError):
    pass
