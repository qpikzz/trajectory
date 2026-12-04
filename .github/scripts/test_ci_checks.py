from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from check_compose import validate_compose
from check_secrets import find_secrets


class SecretScanTests(unittest.TestCase):
    def test_detects_credential_and_ignores_dot_env(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            generated_value = "value-" + "x" * 24
            (root / "app.py").write_text(
                "api_key = '" + generated_value + "'\n", encoding="utf-8"
            )
            (root / ".env.example").write_text(
                "API_KEY='" + generated_value + "'\n", encoding="utf-8"
            )
            (root / ".env").write_text(
                "API_KEY='" + generated_value + "'\n", encoding="utf-8"
            )

            self.assertEqual(
                find_secrets(root),
                [
                    (".env.example", 1, "credential-assignment"),
                    ("app.py", 1, "credential-assignment"),
                ],
            )

    def test_detects_private_key_header(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            header = "-" * 5 + "BEGIN RSA PRIVATE KEY" + "-" * 5
            (root / "key.txt").write_text(header, encoding="utf-8")

            self.assertEqual(
                find_secrets(root),
                [("key.txt", 1, "private-key")],
            )


class ComposeIsolationTests(unittest.TestCase):
    def test_accepts_database_on_internal_network_without_published_ports(self) -> None:
        config = {
            "services": {"postgres": {"image": "postgres:16", "networks": ["private"]}},
            "networks": {"private": {"internal": True}},
        }

        self.assertEqual(validate_compose(config), [])

    def test_rejects_published_database_port(self) -> None:
        config = {
            "services": {
                "db": {
                    "image": "postgres:16",
                    "ports": [{"published": "5432"}],
                    "networks": ["private"],
                }
            },
            "networks": {"private": {"internal": True}},
        }

        self.assertTrue(
            any("must not publish host ports" in error for error in validate_compose(config))
        )

    def test_rejects_database_on_non_internal_network(self) -> None:
        config = {
            "services": {"database": {"image": "postgres:16", "networks": ["default"]}},
            "networks": {"default": {}},
        }

        self.assertTrue(
            any("non-internal network" in error for error in validate_compose(config))
        )


if __name__ == "__main__":
    unittest.main()
