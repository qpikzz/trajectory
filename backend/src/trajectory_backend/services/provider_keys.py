from __future__ import annotations

import hashlib
import os
from datetime import datetime

import httpx
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..db import insert_with_conflict_handling
from ..errors import ApiError
from ..models import utcnow
from ..provider_key_models import PROVIDERS, ProviderDek, ProviderKey
from . import consents


class ProviderKeyError(ApiError):
    pass


def _kek(settings: Settings) -> bytes:
    secret = settings.llm_key_kek.get_secret_value()
    if not secret:
        if settings.is_production:
            raise ApiError(503, "LLM_KEY_STORAGE_UNAVAILABLE", "llm.provider_unavailable")
        secret = settings.auth_hmac_key.get_secret_value()
    if not secret:
        raise ApiError(503, "LLM_KEY_STORAGE_UNAVAILABLE", "llm.provider_unavailable")
    return hashlib.sha256(f"trajectory:llm-key-kek:{settings.llm_key_kek_version}:{secret}".encode()).digest()


def _aad(user_id: str, provider: str, version: str) -> bytes:
    return f"{user_id}:{provider}:{version}".encode("utf-8")


def encrypt_for_user(user_id: str, provider: str, version: str, plaintext: bytes, kek: bytes) -> tuple[bytes, bytes]:
    nonce = os.urandom(12)
    return AESGCM(kek).encrypt(nonce, plaintext, _aad(user_id, provider, version)), nonce


def decrypt_for_user(user_id: str, provider: str, version: str, ciphertext: bytes, nonce: bytes, kek: bytes) -> bytes:
    return AESGCM(kek).decrypt(nonce, ciphertext, _aad(user_id, provider, version))


def validate_provider(provider: str) -> str:
    if provider not in PROVIDERS:
        raise ApiError(422, "VALIDATION_ERROR", "common.error.validation")
    return provider


def validate_api_key(api_key: str) -> str:
    cleaned = api_key.strip()
    if not cleaned or len(cleaned) < 8 or len(cleaned) > 4096 or any(ch.isspace() for ch in cleaned):
        raise ApiError(422, "VALIDATION_ERROR", "common.error.validation")
    return cleaned


async def _consent_check(session: AsyncSession, settings: Settings, user_id: str, provider: str) -> None:
    ai_version = settings.auth_ai_provider_document_version
    if not await consents.has_active_consent(session, user_id, "ai_provider_processing", ai_version):
        history = await consents.consent_history(session, user_id)
        outdated = any(row.consent_type == "ai_provider_processing" and row.withdrawn_at is None for row in history)
        if outdated and ai_version:
            raise ApiError(409, "CONSENT_VERSION_OUTDATED", "privacy.consent_version_outdated")
        raise ApiError(403, "AI_PROVIDER_CONSENT_REQUIRED", "privacy.ai_provider_required")
    if provider in {"openrouter", "claude"}:
        version = settings.privacy_cross_border_versions.get(provider)
        if not await consents.has_active_consent(session, user_id, "cross_border_transfer", version, provider):
            history = await consents.consent_history(session, user_id)
            outdated = any(
                row.consent_type == "cross_border_transfer" and row.scope == provider and row.withdrawn_at is None
                for row in history
            )
            if outdated and version:
                raise ApiError(409, "CONSENT_VERSION_OUTDATED", "privacy.consent_version_outdated")
            raise ApiError(422, "CROSS_BORDER_CONSENT_REQUIRED", "privacy.cross_border_required")


async def save_key(
    session: AsyncSession, settings: Settings, user_id: str, provider: str, api_key: str,
) -> ProviderKey:
    provider = validate_provider(provider)
    plaintext = validate_api_key(api_key)
    await _consent_check(session, settings, user_id, provider)
    kek = _kek(settings)
    version = settings.llm_key_kek_version
    dek = os.urandom(32)
    wrapped, wrap_nonce = encrypt_for_user(user_id, provider, version, dek, kek)
    ciphertext, nonce = encrypt_for_user(user_id, provider, version, plaintext.encode("utf-8"), dek)
    now = utcnow()
    key_statement = insert_with_conflict_handling(session, ProviderKey).values(
        user_id=user_id, provider=provider, ciphertext=ciphertext, nonce=nonce,
        key_version=version, last4=plaintext[-4:], status="testing", failure_code=None,
        created_at=now, verified_at=None, deleted_at=None,
    ).on_conflict_do_update(
        index_elements=[ProviderKey.user_id, ProviderKey.provider],
        set_={
            "ciphertext": ciphertext, "nonce": nonce, "key_version": version,
            "last4": plaintext[-4:], "status": "testing", "failure_code": None,
            "created_at": now, "verified_at": None, "deleted_at": None,
        },
    )
    await session.execute(key_statement)
    dek_statement = insert_with_conflict_handling(session, ProviderDek).values(
        user_id=user_id, provider=provider, wrapped_dek=wrapped, nonce=wrap_nonce,
        key_version=version, created_at=now,
    ).on_conflict_do_update(
        index_elements=[ProviderDek.user_id, ProviderDek.provider],
        set_={"wrapped_dek": wrapped, "nonce": wrap_nonce, "key_version": version, "created_at": now},
    )
    await session.execute(dek_statement)
    await session.flush()
    return await session.get(ProviderKey, (user_id, provider))


async def load_key_row(session: AsyncSession, user_id: str, provider: str) -> ProviderKey:
    row = await session.get(ProviderKey, (user_id, provider))
    if row is None:
        raise ApiError(404, "NOT_FOUND", "common.not_found")
    return row


async def load_plaintext(session: AsyncSession, settings: Settings, user_id: str, provider: str) -> str | None:
    row = await session.get(ProviderKey, (user_id, provider))
    if row is None or row.deleted_at is not None or row.status == "failed":
        return None
    dek_row = await session.get(ProviderDek, (user_id, provider))
    if dek_row is None:
        return None
    kek = _kek(settings)
    try:
        dek = decrypt_for_user(user_id, provider, dek_row.key_version, dek_row.wrapped_dek, dek_row.nonce, kek)
        raw = decrypt_for_user(user_id, provider, row.key_version, row.ciphertext, row.nonce, dek)
    except Exception:  # noqa: BLE001 - corrupted ciphertext must fail closed
        return None
    return raw.decode("utf-8")


async def list_keys(session: AsyncSession, user_id: str) -> dict:
    rows = await session.scalars(select(ProviderKey).where(
        ProviderKey.user_id == user_id, ProviderKey.deleted_at.is_(None),
    ).order_by(ProviderKey.provider))
    return {"keys": [
        {
            "provider": row.provider, "last4": row.last4, "key_version": row.key_version,
            "created_at": row.created_at.isoformat(), "status": row.status,
        }
        for row in rows
    ]}


async def verify_key(
    session: AsyncSession, settings: Settings, user_id: str, provider: str, *, transport=None,
) -> dict:
    provider = validate_provider(provider)
    row = await session.get(ProviderKey, (user_id, provider))
    if row is None or row.deleted_at is not None:
        raise ApiError(404, "NOT_FOUND", "common.not_found")
    plaintext = await load_plaintext(session, settings, user_id, provider)
    if plaintext is None:
        raise ApiError(404, "NOT_FOUND", "common.not_found")
    try:
        await verify_with_provider(settings, provider, plaintext, transport=transport)
    except ApiError as exc:
        row.status = "failed"
        row.failure_code = exc.code
        await session.flush()
        raise
    row.status = "verified"
    row.failure_code = None
    row.verified_at = utcnow()
    await session.flush()
    return {
        "provider": provider, "last4": row.last4, "status": "verified",
        "verified_at": row.verified_at.isoformat(),
    }


async def verify_with_provider(
    settings: Settings, provider: str, api_key: str, *, transport=None,
) -> None:
    timeout = httpx.Timeout(settings.llm_verify_timeout_seconds)
    try:
        async with httpx.AsyncClient(timeout=timeout, transport=transport) as client:
            if provider == "openrouter":
                response = await client.get(
                    settings.openrouter_verify_url,
                    headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
                )
            elif provider == "claude":
                response = await client.get(
                    settings.claude_verify_url,
                    headers={
                        "x-api-key": api_key, "anthropic-version": "2023-06-01",
                        "Accept": "application/json",
                    },
                )
            else:
                response = await client.post(
                    settings.gigachat_auth_url,
                    headers={"Accept": "application/json", "Authorization": f"Basic {api_key}"},
                    data={"scope": settings.gigachat_scope},
                )
    except httpx.HTTPError:
        raise ApiError(502, "LLM_PROVIDER_UNAVAILABLE", "llm.provider_unavailable") from None
    if response.status_code in {400, 401, 403}:
        raise ApiError(422, "PROVIDER_KEY_INVALID", "llm.key_invalid")
    if response.status_code == 429:
        raise ApiError(429, "RATE_LIMITED", "common.error.rate_limited")
    if response.status_code >= 500 or response.status_code not in {200, 201}:
        raise ApiError(502, "LLM_PROVIDER_UNAVAILABLE", "llm.provider_unavailable")


async def delete_key(session: AsyncSession, user_id: str, provider: str) -> None:
    provider = validate_provider(provider)
    row = await session.get(ProviderKey, (user_id, provider))
    if row is None or row.deleted_at is not None:
        raise ApiError(404, "NOT_FOUND", "common.not_found")
    await session.execute(delete(ProviderKey).where(
        ProviderKey.user_id == user_id, ProviderKey.provider == provider,
    ))
    await session.execute(delete(ProviderDek).where(
        ProviderDek.user_id == user_id, ProviderDek.provider == provider,
    ))
    await session.flush()


async def disable_provider_key(session: AsyncSession, user_id: str, provider: str) -> None:
    if provider not in PROVIDERS:
        return
    await session.execute(delete(ProviderKey).where(
        ProviderKey.user_id == user_id, ProviderKey.provider == provider,
    ))
    await session.execute(delete(ProviderDek).where(
        ProviderDek.user_id == user_id, ProviderDek.provider == provider,
    ))
    await session.flush()


async def provider_for_user(
    session: AsyncSession, settings: Settings, user_id: str, provider: str, *, transport=None,
):
    provider = validate_provider(provider)
    await _consent_check(session, settings, user_id, provider)
    plaintext = await load_plaintext(session, settings, user_id, provider)
    if plaintext is None:
        raise ApiError(422, "LLM_KEY_REQUIRED", "llm.key_required")
    from ..llm_gateway.open_providers import ClaudeProvider, OpenRouterProvider

    if provider == "openrouter":
        return OpenRouterProvider(api_key=plaintext, api_url=settings.openrouter_api_url,
                                 timeout_seconds=settings.gigachat_timeout_seconds, transport=transport)
    if provider == "claude":
        return ClaudeProvider(api_key=plaintext, api_url=settings.claude_api_url,
                             timeout_seconds=settings.gigachat_timeout_seconds, transport=transport)
    from ..llm_gateway.gigachat import GigaChatProvider
    return GigaChatProvider(
        credentials=plaintext, scope=settings.gigachat_scope,
        auth_url=settings.gigachat_auth_url, api_url=settings.gigachat_api_url,
        timeout_seconds=settings.gigachat_timeout_seconds, transport=transport,
    )
