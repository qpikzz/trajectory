from __future__ import annotations

import json
import re
import subprocess
import sys


DATABASE_MARKER = re.compile(
    r"(?:^|[-_])(db|database|postgres(?:ql)?|mysql|mariadb)(?:$|[-_:])",
    re.IGNORECASE,
)


def is_database_service(name: str, service: dict) -> bool:
    if DATABASE_MARKER.search(name):
        return True
    image = service.get("image", "")
    return isinstance(image, str) and DATABASE_MARKER.search(image) is not None


def validate_compose(config: dict) -> list[str]:
    services = config.get("services", {})
    networks = config.get("networks", {})
    errors = []
    database_services = [
        (name, service)
        for name, service in services.items()
        if is_database_service(name, service)
    ]

    if not database_services:
        return []

    for name, service in database_services:
        if service.get("ports"):
            errors.append(f"Database service '{name}' must not publish host ports.")
        if service.get("network_mode"):
            errors.append(f"Database service '{name}' must not use network_mode.")

        attached_networks = service.get("networks", {})
        network_names = (
            list(attached_networks)
            if isinstance(attached_networks, dict)
            else attached_networks
        )
        if not network_names:
            errors.append(
                f"Database service '{name}' must use an explicitly isolated network."
            )
            continue

        for network_name in network_names:
            network = networks.get(network_name, {})
            if not isinstance(network, dict) or network.get("internal") is not True:
                errors.append(
                    f"Database service '{name}' is attached to non-internal "
                    f"network '{network_name}'."
                )
    return errors


def main() -> int:
    result = subprocess.run(
        ["docker", "compose", "config", "--format", "json"],
        capture_output=True,
        check=False,
        text=True,
    )
    if result.returncode:
        print(
            "Could not read the resolved Docker Compose configuration.",
            file=sys.stderr,
        )
        return 1

    try:
        config = json.loads(result.stdout)
    except json.JSONDecodeError:
        print("Docker Compose returned invalid JSON.", file=sys.stderr)
        return 1

    errors = validate_compose(config)
    if errors:
        for error in errors:
            print(error, file=sys.stderr)
        return 1

    if any(is_database_service(name, service) for name, service in config.get("services", {}).items()):
        print("Database services use only internal networks and publish no host ports.")
    else:
        print("No database service is configured; database isolation check is not applicable.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
