from __future__ import annotations

import argparse
import asyncio
import getpass
import logging
import sys

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from .auth_models import AdminBootstrapMarker, User
from .config import Settings
from .db import create_engine, create_sessionmaker, insert_with_conflict_handling
from .errors import ApiError
from .models import utcnow
from .services.accounts import password_hasher
from .services.auth_validation import normalize_display_name, normalize_email, normalize_username, validate_password

logger = logging.getLogger(__name__)


async def bootstrap_admin(
    settings: Settings,
    email: str,
    username: str,
    display_name: str,
    password: str,
) -> None:
    engine = create_engine(settings)
    try:
        async with create_sessionmaker(engine).begin() as session:
            claim = insert_with_conflict_handling(session, AdminBootstrapMarker).values(id=1)
            claimed = await session.scalar(claim.on_conflict_do_nothing().returning(AdminBootstrapMarker.id))
            if claimed is None or await session.scalar(select(User.id).where(User.role == "admin").limit(1)):
                raise ApiError(409, "ADMIN_ALREADY_EXISTS", "auth.error.admin_already_exists")
            session.add(User(
                email_normalized=email,
                username=username,
                display_name=display_name,
                password_hash=password_hasher(settings).hash(password),
                role="admin",
                status="active",
                email_verified_at=utcnow(),
            ))
    finally:
        await engine.dispose()
    logger.info("auth.admin_bootstrap")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description="Create the first administrator")
    parser.add_argument("--email", required=True)
    parser.add_argument("--username", required=True)
    parser.add_argument("--display-name", required=True)
    parser.add_argument("--password-stdin", action="store_true", help="Read one password line from standard input")
    args = parser.parse_args()
    settings = Settings()
    try:
        email = normalize_email(args.email)
        username = normalize_username(args.username)
        display_name = normalize_display_name(args.display_name, settings)
        if args.password_stdin:
            password = sys.stdin.readline(130).removesuffix("\n").removesuffix("\r")
        else:
            password = getpass.getpass("Password: ")
            if password != getpass.getpass("Confirm password: "):
                parser.error("Passwords do not match")
        validate_password(password, username, email)
        asyncio.run(bootstrap_admin(settings, email, username, display_name, password))
    except ApiError as exc:
        parser.exit(1, f"{exc.code}\n")
    except SQLAlchemyError:
        parser.exit(1, "Could not create the administrator. Check the database and auth migrations.\n")
    print("Administrator created.")


if __name__ == "__main__":
    main()
