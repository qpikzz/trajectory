from __future__ import annotations

import asyncio

from alembic import context

from trajectory_backend.achievement_models import (
    AchievementAward,
    AchievementDefinition,
    AchievementProfile,
    AchievementRevokeAudit,
    ExperienceLedger,
)
from trajectory_backend.auth_models import (
    AgeVerificationToken,
    AdminBootstrapMarker,
    AuthAttemptState,
    AuthRateCounter,
    Consent,
    EmailVerificationChallenge,
    LoginChallenge,
    PasswordResetChallenge,
    ServerSession,
    TrustedDevice,
    User,
)
from trajectory_backend.billing_models import AdminReauth, PlanChangeAudit
from trajectory_backend.chat_models import Chat, Message
from trajectory_backend.config import Settings
from trajectory_backend.curriculum_models import (
    CurriculumCache,
    CurriculumImport,
    CurriculumProposal,
    SubjectMotivationCard,
    Topic,
)
from trajectory_backend.db import Base, create_engine, normalize_database_url
from trajectory_backend.document_models import DocumentReservation, StoredDocument
from trajectory_backend.guide_models import GuideProgress, GuideStepEvent
from trajectory_backend.knowledge_models import KNOWLEDGE_TABLES
from trajectory_backend.mail_models import EmailDeliveryLog
from trajectory_backend.models import Note, NoteLink, NoteVersion, StorageNode
from trajectory_backend.profile_models import (
    ProfileAvatar,
    ProfileBackground,
    ProfileFrame,
    ProfileShowcase,
    ProfileTheme,
    UserProfile,
    UsernameHistory,
)
from trajectory_backend.provider_key_models import ProviderDek, ProviderKey
from trajectory_backend.onboarding_llm_models import LLMCache, OnboardingClarification, OnboardingLLMBudget
from trajectory_backend.schedule_models import Deadline, SchedulePattern, Semester, Subject
from trajectory_backend.settings_models import ConsentDecision, EmailChangeChallenge, UserSettings
from trajectory_backend.storage_models import DocumentChunk, StorageExport, StorageExportLink, SystemFile
from trajectory_backend.usage_models import Usage, UsagePreference
from trajectory_backend.wallet_models import (
    OwnedItem,
    ShopItem,
    ShopPurchase,
    WalletAccount,
    WalletAdminAudit,
    WalletEntry,
)
from trajectory_backend.weekly_plan_model import WeeklyPlan
from trajectory_backend.onboarding_models import (
    InterestArea,
    OnboardingAnswers,
    OnboardingProgress,
    StudentProfile,
    StudentType,
    UserGoal,
)

AUTH_TABLES = {
    model.__tablename__
    for model in (
        User, Consent, AgeVerificationToken, EmailVerificationChallenge, LoginChallenge,
        AuthAttemptState, AuthRateCounter, ServerSession, TrustedDevice,
        PasswordResetChallenge, AdminBootstrapMarker,
    )
}
ONBOARDING_TABLES = {
    model.__tablename__
    for model in (
        InterestArea, StudentType, OnboardingProgress, OnboardingAnswers,
        UserGoal, StudentProfile, OnboardingClarification, OnboardingLLMBudget, LLMCache,
    )
}
MIGRATED_TABLES = AUTH_TABLES | ONBOARDING_TABLES | {model.__tablename__ for model in KNOWLEDGE_TABLES} | {
    AdminReauth.__tablename__, PlanChangeAudit.__tablename__,
    Chat.__tablename__, Message.__tablename__, UserProfile.__tablename__,
    StoredDocument.__tablename__, DocumentReservation.__tablename__, StorageNode.__tablename__,
    Note.__tablename__, NoteLink.__tablename__, NoteVersion.__tablename__,
    Subject.__tablename__, Semester.__tablename__, SchedulePattern.__tablename__, Deadline.__tablename__,
    WeeklyPlan.__tablename__, Usage.__tablename__, UsagePreference.__tablename__,
    EmailDeliveryLog.__tablename__, ProviderKey.__tablename__, ProviderDek.__tablename__,
    DocumentChunk.__tablename__, StorageExport.__tablename__, StorageExportLink.__tablename__, SystemFile.__tablename__,
    GuideProgress.__tablename__, GuideStepEvent.__tablename__, UserSettings.__tablename__,
    EmailChangeChallenge.__tablename__, ConsentDecision.__tablename__,
    CurriculumImport.__tablename__, CurriculumProposal.__tablename__, CurriculumCache.__tablename__,
    SubjectMotivationCard.__tablename__, Topic.__tablename__,
    ProfileTheme.__tablename__, ProfileBackground.__tablename__, ProfileFrame.__tablename__,
    ProfileAvatar.__tablename__, ProfileShowcase.__tablename__, UsernameHistory.__tablename__,
    AchievementDefinition.__tablename__, AchievementAward.__tablename__,
    ExperienceLedger.__tablename__, AchievementProfile.__tablename__,
    AchievementRevokeAudit.__tablename__,
    WalletEntry.__tablename__, WalletAccount.__tablename__, ShopItem.__tablename__,
    OwnedItem.__tablename__, WalletAdminAudit.__tablename__, ShopPurchase.__tablename__,
}


def include_name(name, type_, parent_names):
    return type_ != "table" or name in MIGRATED_TABLES


def include_object(obj, name, type_, reflected, compare_to):
    return type_ != "table" or name in MIGRATED_TABLES


def migrate(connection):
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        include_name=include_name,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


async def migrate_online():
    engine = create_engine(Settings())
    try:
        async with engine.connect() as connection:
            await connection.run_sync(migrate)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    context.configure(url=normalize_database_url(Settings().database_url), literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    asyncio.run(migrate_online())
