from __future__ import annotations

import os
import re
import sys
from pathlib import Path


IGNORED_DIRECTORIES = {
    ".git",
    ".venv",
    "__pycache__",
    "build",
    "dist",
    "node_modules",
}

DETECTORS = (
    (
        "private-key",
        re.compile("-" * 5 + r"BEGIN\s+[A-Z0-9 ]*PRIVATE KEY" + "-" * 5),
    ),
    (
        "github-token",
        re.compile(r"\b(?:gh[pousr]_" + r"[A-Za-z0-9_]{30,}|github_pat_" + r"[A-Za-z0-9_]{40,})\b"),
    ),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("slack-token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")),
    ("openai-style-key", re.compile(r"\bsk-[A-Za-z0-9]{20,}\b")),
    (
        "credential-assignment",
        re.compile(
            r"""(?i)\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|passwd|secret|token)\b\s*[:=]\s*(['"])(?P<value>[^'"]{8,})\1"""
        ),
    ),
    (
        "url-credentials",
        re.compile(r"\b(?:https?|postgres(?:ql)?|mysql|redis)://[^/\s:@]+:[^/\s@]+@"),
    ),
)


def ignored_path(path: Path) -> bool:
    return path.name == ".env" or any(
        part in IGNORED_DIRECTORIES for part in path.parts
    )


def find_secrets(root: Path) -> list[tuple[str, int, str]]:
    findings = []
    def fail_on_walk_error(error: OSError) -> None:
        raise error

    for directory, directories, filenames in os.walk(root, onerror=fail_on_walk_error):
        current_directory = Path(directory)
        directories.sort()
        directories[:] = [
            name
            for name in directories
            if name not in IGNORED_DIRECTORIES
            and not (current_directory / name).is_symlink()
        ]
        for name in sorted(filenames):
            path = current_directory / name
            relative_path = path.relative_to(root)
            if path.is_symlink() or ignored_path(relative_path):
                continue
            try:
                lines = path.read_text(encoding="utf-8").splitlines()
            except UnicodeDecodeError:
                continue

            for line_number, line in enumerate(lines, start=1):
                for detector, pattern in DETECTORS:
                    match = pattern.search(line)
                    if match is None:
                        continue
                    if detector == "credential-assignment":
                        value = match.group("value").strip().lower()
                        if value.startswith(
                            (
                                "${",
                                "<",
                                "your-",
                                "your_",
                                "example",
                                "placeholder",
                                "change-me",
                            )
                        ):
                            continue
                    findings.append(
                        (relative_path.as_posix(), line_number, detector)
                    )
                    break
    return findings


def main() -> int:
    root = Path(__file__).resolve().parents[2]
    try:
        findings = find_secrets(root)
    except OSError as error:
        print(f"Could not scan {error.filename or root}.", file=sys.stderr)
        return 2
    if findings:
        for path, line_number, detector in findings:
            print(f"Possible {detector} in {path}:{line_number}", file=sys.stderr)
        print("Remove the value or move local credentials to .env.", file=sys.stderr)
        return 1

    print("No secrets matching the configured patterns were found (excluding .env).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
