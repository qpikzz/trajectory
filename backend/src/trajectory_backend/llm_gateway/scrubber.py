from __future__ import annotations

import re
from collections.abc import Iterable


_TOKEN_VALUE = r"[^\s'\",;}]+"
_PATTERNS = (
    re.compile(r"(?i)\b(authorization)\s*[:=]\s*(?:bearer|basic)\s+\S+"),
    re.compile(
        r"(?i)\b(access[_-]?token|refresh[_-]?token|client[_-]?secret|api[_-]?key|"
        r"credentials|password|secret)\b\s*[:=]\s*" + _TOKEN_VALUE
    ),
    re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/=-]+"),
    re.compile(r"(?i)\bbasic\s+[A-Za-z0-9+/=]+"),
)
_REDACTED = "[REDACTED]"


class SecretScrubber:
    def __init__(self, secrets: Iterable[str] = ()) -> None:
        self._secrets = tuple(secret for secret in secrets if secret)

    def scrub(self, value: object) -> str:
        text = str(value)
        for secret in self._secrets:
            text = text.replace(secret, _REDACTED)
        for pattern in _PATTERNS:
            text = pattern.sub(_REDACTED, text)
        return text
