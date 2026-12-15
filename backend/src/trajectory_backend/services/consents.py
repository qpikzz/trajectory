from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth_models import Consent
from ..config import Settings
from ..models import utcnow
from ..settings_models import ConsentDecision

REVOCABLE_TYPES = frozenset({"ai_provider_processing", "cross_border_transfer", "public_profile_sharing"})
from .verification import as_utc

DOCUMENT_TYPES = {
    "privacy_policy", "terms", "pd_processing", "ai_provider_processing",
    "cross_border_transfer", "public_profile_sharing",
}
VERSION_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,31}")


def current_version(settings: Settings, kind: str, scope: str = "") -> str | None:
    return {
        "privacy_policy": settings.privacy_policy_document_version,
        "terms": settings.auth_terms_document_version,
        "terms_acceptance": settings.auth_terms_document_version,
        "pd_processing": settings.auth_pd_document_version,
        "ai_provider_processing": settings.auth_ai_provider_document_version,
        "cross_border_transfer": settings.privacy_cross_border_versions.get(scope),
        "public_profile_sharing": settings.privacy_public_profile_document_version,
    }.get(kind)


def published_document(
    directory: Path, kind: str, scope: str, version: str | None, locale: str,
) -> dict | None:
    if not version or version == "demo-draft" or not VERSION_PATTERN.fullmatch(version):
        return None
    root = directory.resolve()
    folder = (root / kind / (scope or "_") / version).resolve()
    if not folder.is_relative_to(root):
        return None
    try:
        effective_at = datetime.fromisoformat(json.loads(
            (folder / "metadata.json").read_text(encoding="utf-8"),
        )["effective_at"])
        content = (folder / f"{locale}.md").read_text(encoding="utf-8")
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if "проект для согласования" in content.casefold():
        return None
    if effective_at.utcoffset() is None or effective_at > utcnow() or not content.strip():
        return None
    return {
        "document_type": kind, "version": version, "locale": locale,
        "effective_at": effective_at.isoformat(), "content_markdown": content,
        "content_hash": hashlib.sha256(content.encode("utf-8")).hexdigest(),
    }


def has_publication(settings: Settings, kind: str, version: str | None, scope: str = "") -> bool:
    document_type = "terms" if kind == "terms_acceptance" else kind
    return any(
        published_document(settings.privacy_documents_dir, document_type, scope, version, locale)
        for locale in ("ru", "en", "zh")
    )


def registration_documents_available(settings: Settings, versions: dict[str, str]) -> bool:
    required = {"privacy_policy": settings.privacy_policy_document_version, **versions}
    return all(has_publication(settings, kind, version) for kind, version in required.items())


async def has_active_consent(
    session: AsyncSession, user_id: str, kind: str, version: str | None, scope: str = "",
) -> bool:
    if not version:
        return False
    decision = await session.scalar(select(ConsentDecision.accepted).where(
        ConsentDecision.user_id == user_id, ConsentDecision.consent_type == kind,
        ConsentDecision.scope == scope, ConsentDecision.document_version == version,
    ).order_by(ConsentDecision.sequence.desc()).limit(1))
    if decision is not None:
        return decision
    if scope:
        return False
    return await session.scalar(select(Consent.id).where(
        Consent.user_id == user_id, Consent.consent_type == kind, Consent.document_version == version,
    ).limit(1)) is not None


@dataclass
class ConsentPeriod:
    consent_id: str
    consent_type: str
    scope: str
    document_version: str
    accepted_at: datetime
    source: str
    withdrawn_at: datetime | None = None

    def payload(self, settings: Settings) -> dict:
        return {
            "consent_id": self.consent_id, "consent_type": self.consent_type, "scope": self.scope or None,
            "document_version": self.document_version, "accepted_at": as_utc(self.accepted_at).isoformat(),
            "withdrawn_at": as_utc(self.withdrawn_at).isoformat() if self.withdrawn_at else None,
            "is_current": self.withdrawn_at is None and self.document_version == current_version(
                settings, self.consent_type, self.scope,
            ),
            "revocable": self.consent_type in REVOCABLE_TYPES,
            "source": self.source,
        }


async def record_public_profile(
    session: AsyncSession, user_id: str, visible_fields: list[str], audience: str, version: str,
) -> ConsentDecision:
    decision = ConsentDecision(
        user_id=user_id,
        consent_type="public_profile_sharing",
        scope=audience,
        document_version=version,
        accepted=True,
        created_at=utcnow(),
        snapshot={"visible_fields": list(visible_fields), "audience": audience},
    )
    session.add(decision)
    await session.flush()
    return decision


async def revoke_public_profile(session: AsyncSession, user_id: str) -> datetime | None:
    active = [
        row for row in await consent_history(session, user_id)
        if row.consent_type == "public_profile_sharing" and row.withdrawn_at is None
    ]
    if not active:
        return None
    now = utcnow()
    session.add_all(
        ConsentDecision(
            user_id=user_id,
            consent_type=row.consent_type,
            scope=row.scope,
            document_version=row.document_version,
            accepted=False,
            created_at=now,
        )
        for row in active
    )
    return now


async def consent_history(session: AsyncSession, user_id: str) -> list[ConsentPeriod]:
    registrations = await session.scalars(select(Consent).where(Consent.user_id == user_id).order_by(
        Consent.accepted_at, Consent.id,
    ))
    history = [
        ConsentPeriod(row.id, row.consent_type, "", row.document_version, row.accepted_at, row.source)
        for row in registrations
    ]
    active = {(row.consent_type, row.scope, row.document_version): row for row in history}
    decisions = await session.scalars(select(ConsentDecision).where(
        ConsentDecision.user_id == user_id,
    ).order_by(ConsentDecision.sequence))
    for decision in decisions:
        key = (decision.consent_type, decision.scope, decision.document_version)
        if decision.accepted:
            period = ConsentPeriod(decision.event_id, *key, decision.created_at, "settings")
            active[key] = period
            history.append(period)
        else:
            period = active.pop(key, None)
            if period is not None:
                period.withdrawn_at = decision.created_at
    return history
