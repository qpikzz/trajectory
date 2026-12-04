from __future__ import annotations

from typing import Any


class ApiError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(code)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.fields = fields
        self.headers = headers or {}

    def payload(self) -> dict[str, Any]:
        return {"error": {"code": self.code, "message": self.message, "fields": self.fields}}


def not_found(message: str = "common.error.not_found") -> ApiError:
    return ApiError(404, "NOT_FOUND", message)


def validation_error(message: str = "common.error.validation") -> ApiError:
    return ApiError(422, "VALIDATION_ERROR", message)
