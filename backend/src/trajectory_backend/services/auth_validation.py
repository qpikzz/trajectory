from __future__ import annotations

import hashlib
import re
import unicodedata
from functools import lru_cache
from importlib.resources import files

import idna

from ..config import Settings
from ..errors import ApiError

EMAIL_LOCAL = re.compile(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}")
DOMAIN_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
USERNAME = re.compile(r"[a-z][a-z0-9_]{2,19}")
RESERVED = frozenset(
    "admin administrator root superuser superadmin support help moderator moder moderators "
    "api system null undefined none trajectory official staff security mail postmaster webmaster "
    "info team service robot bot guest user users test dev owner".split()
)
STAFF = re.compile(r"admin|администратор|модератор|поддержка|support|moderator|official|staff", re.I)


def auth_error(status: int, code: str) -> ApiError:
    return ApiError(status, code, f"auth.error.{code.lower()}")


def normalize_email(value: str) -> str:
    local, separator, domain = unicodedata.normalize("NFKC", value).strip().lower().rpartition("@")
    if not separator or not EMAIL_LOCAL.fullmatch(local) or local.startswith(".") or local.endswith(".") or ".." in local:
        raise auth_error(422, "EMAIL_INVALID")
    try:
        domain = idna.encode(domain, uts46=True).decode("ascii")
    except idna.IDNAError as exc:
        raise auth_error(422, "EMAIL_INVALID") from exc
    labels = domain.split(".")
    if len(labels) < 2 or not all(DOMAIN_LABEL.fullmatch(label) for label in labels):
        raise auth_error(422, "EMAIL_INVALID")
    if len(local) + len(domain) + 1 > 254:
        raise auth_error(422, "EMAIL_INVALID")
    if labels[-1] not in {"ru", "xn--p1ai", "su"}:
        raise auth_error(422, "EMAIL_DOMAIN_NOT_ALLOWED")
    return f"{local}@{domain}"


def normalize_username(value: str) -> str:
    username = value.strip().lower()
    if not value.isascii() or not USERNAME.fullmatch(username):
        raise auth_error(422, "USERNAME_INVALID")
    return username


def username_reserved(username: str, settings: Settings) -> bool:
    return username in RESERVED or username in settings.auth_reserved_usernames or any(
        word.casefold() in username for word in settings.auth_blocked_name_words if word
    )


def normalize_display_name(value: str, settings: Settings) -> str:
    name = unicodedata.normalize("NFKC", value).strip(" ")
    if (
        not 1 <= len(name) <= 40
        or not any(character.isalpha() for character in name)
        or any(not character.isalpha() and character not in " -'’." for character in name)
        or name.lower().startswith(("http", "www."))
        or STAFF.search(name)
        or any(word.casefold() in name.casefold() for word in settings.auth_blocked_name_words if word)
    ):
        raise auth_error(422, "DISPLAY_NAME_INVALID")
    return name


@lru_cache(maxsize=1)
def common_passwords() -> frozenset[bytes]:
    data = files("trajectory_backend").joinpath("common_passwords.sha256.bin").read_bytes()
    size = hashlib.sha256().digest_size
    return frozenset(data[offset : offset + size] for offset in range(0, len(data), size))


def validate_password(password: str, username: str, email: str) -> None:
    folded = password.casefold()
    local = email.split("@", 1)[0].casefold()
    email_parts = {local, local.split("+", 1)[0]}
    if (
        not 10 <= len(password) <= 128
        or not any(character.isdigit() for character in password)
        or not any(character.isupper() for character in password)
        or not any(character.islower() for character in password)
        or not any(not character.isalnum() for character in password)
        or username in folded
        or any(folded == part or (len(part) >= 3 and part in folded) for part in email_parts)
        or hashlib.sha256(folded.encode()).digest() in common_passwords()
    ):
        raise auth_error(422, "PASSWORD_WEAK")
