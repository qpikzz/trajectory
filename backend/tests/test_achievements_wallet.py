from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import select

from trajectory_backend.achievement_models import (
    AchievementAward,
    AchievementProfile,
    AchievementRevokeAudit,
    ExperienceLedger,
)
from trajectory_backend.auth_models import User
from trajectory_backend.curriculum_models import SubjectMotivationCard
from trajectory_backend.knowledge_models import CheckAttempt, CheckSession, TopicMastery
from trajectory_backend.models import utcnow
from trajectory_backend.onboarding_models import OnboardingAnswers, OnboardingProgress
from trajectory_backend.plan_models import PlanTask, StudyPlan
from trajectory_backend.services import achievements as achievements_service
from trajectory_backend.services import wallet as wallet_service
from trajectory_backend.stats_models import PlanRestReport
from trajectory_backend.wallet_models import ShopPurchase, WalletAdminAudit, WalletEntry
from trajectory_backend.weekly_plan_model import WeeklyPlan

from .conftest import CSRF, USER_A, USER_B

ACH = "/api/v1/achievements"
WALLET = "/api/v1/wallet"
ZONE = ZoneInfo("Europe/Moscow")


def today_local() -> date:
    return datetime.now(UTC).astimezone(ZONE).date()


def seed_task(
    client, user_id: str, task_id: str, *, confirmed: bool = True, evidence_id: str | None = None,
    subject_id: str | None = None, day: date | None = None, kind: str = "study",
) -> None:
    day = day or today_local()
    starts = datetime.combine(day, datetime.min.time(), tzinfo=ZONE) + timedelta(hours=10)

    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            plan = await session.scalar(
                select(StudyPlan).where(StudyPlan.user_id == user_id, StudyPlan.horizon == "week")
            )
            if plan is None:
                plan = StudyPlan(
                    user_id=user_id, horizon="week",
                    start_date=day - timedelta(days=day.weekday()),
                    end_date=day - timedelta(days=day.weekday()) + timedelta(days=6),
                )
                session.add(plan)
                await session.flush()
            session.add(PlanTask(
                id=task_id, plan_id=plan.id, user_id=user_id, subject_id=subject_id, kind=kind,
                starts_at=starts.astimezone(UTC), ends_at=(starts + timedelta(minutes=30)).astimezone(UTC),
                estimated_minutes=30, status="confirmed" if confirmed else "done",
                evidence_attempt_id=(evidence_id or f"ev-{task_id}") if confirmed else None,
                version=2 if confirmed else 1,
            ))

    client.portal.call(run)


def seed_attempt(
    client, user_id: str, attempt_id: str, *, when: datetime | None = None, status: str = "completed",
) -> None:
    when = when or utcnow()

    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            session_id = f"session-{attempt_id}"
            session.add(CheckSession(
                id=session_id, user_id=user_id, topic_ids=[], source="manual", status=status,
                version=1, created_at=when, expires_at=when + timedelta(hours=1),
                completed_at=when if status == "completed" else None,
            ))
            await session.flush()
            session.add(CheckAttempt(
                id=attempt_id, session_id=session_id, user_id=user_id, score=0.9,
                source_hash="c" * 64, result={"questions": []}, created_at=when,
            ))

    client.portal.call(run)


def seed_mastered_topic(client, user_id: str, topic_id: str = "topic-1") -> None:
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(TopicMastery(
                user_id=user_id, topic_id=topic_id, value=0.95, qualified_checks=2,
                last_qualified_at=utcnow(), last_checked_at=utcnow(),
                next_review_at=utcnow() + timedelta(days=5), review_step=2, version=1,
            ))

    client.portal.call(run)


def seed_goal(client, user_id: str) -> None:
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(OnboardingProgress(
                user_id=user_id, attempt=1, current_step=9, status="completed",
                started_at=utcnow(), updated_at=utcnow(), completed_at=utcnow(),
            ))
            session.add(OnboardingAnswers(
                user_id=user_id, attempt=1, interest_area_ids=[], goal_text="Learn math",
                goal_status="defined", goal_source="user", updated_at=utcnow(),
            ))

    client.portal.call(run)


def seed_motivation(client, user_id: str, subject_id: str = "subj-1") -> None:
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(SubjectMotivationCard(
                user_id=user_id, subject_id=subject_id, cache_key=f"key-{subject_id}",
                facts={}, match_result={}, content={}, source="llm",
                expires_at=utcnow() + timedelta(days=1),
            ))

    client.portal.call(run)


def test_only_confirmed_evidence_and_standalone_attempts_grow_xp(client, auth_a, csrf_headers):
    seed_task(client, USER_A, "done-task", confirmed=False)
    seed_task(client, USER_A, "confirmed-task", confirmed=True, evidence_id="ev-confirmed")
    progress = client.get(ACH + "/me/progress", cookies=auth_a).json()
    assert progress["total_xp"] == 10 and progress["earned_count"] == 0
    assert client.get(ACH + "/me", cookies=auth_a).json()["items"] == []
    assert client.get(WALLET, cookies=auth_a).json()["balance"] == 0

    seed_attempt(client, USER_A, "ev-confirmed")
    seed_attempt(client, USER_A, "standalone-attempt")
    progress = client.get(ACH + "/me/progress", cookies=auth_a).json()
    assert progress["total_xp"] == 25
    again = client.get(ACH + "/me/progress", cookies=auth_a).json()
    assert again["total_xp"] == 25 and again["version"] == progress["version"]

    async def ledger():
        async with client.app.state.sessionmaker() as session:
            rows = list(await session.scalars(
                select(ExperienceLedger).where(ExperienceLedger.user_id == USER_A)
            ))
            return {(row.source_type, row.source_id) for row in rows}

    sources = client.portal.call(ledger)
    assert sources == {("plan_task", "confirmed-task"), ("check_attempt", "standalone-attempt")}


def test_mastery_award_and_coins_are_idempotent(client, auth_a):
    seed_mastered_topic(client, USER_A)
    first = client.get(ACH + "/me", cookies=auth_a).json()
    assert [item["key"] for item in first["items"]] == ["first_topic_mastered"]
    assert "evidence_id" not in first["items"][0]
    assert first["items"][0]["evidence_type"] == "topic_mastered"

    second = client.get(ACH + "/me", cookies=auth_a).json()
    assert len(second["items"]) == 1
    progress = client.get(ACH + "/me/progress", cookies=auth_a).json()
    assert progress["earned_count"] == 1 and progress["total_xp"] >= 25
    wallet = client.get(WALLET, cookies=auth_a).json()
    assert wallet == {"balance": 50, "version": 2, "currency": "coin"}

    async def counts():
        async with client.app.state.sessionmaker() as session:
            awards = list(await session.scalars(select(AchievementAward).where(
                AchievementAward.user_id == USER_A,
            )))
            entries = list(await session.scalars(select(WalletEntry).where(
                WalletEntry.user_id == USER_A,
            )))
            return len(awards), len(entries)

    assert client.portal.call(counts) == (1, 1)


def test_course_defined_needs_goal_motivation_and_confirmed_subject_action(client, auth_a):
    seed_task(client, USER_A, "subject-task", confirmed=True, subject_id="subj-1")
    assert client.get(ACH + "/me", cookies=auth_a).json()["items"] == []

    seed_motivation(client, USER_A, "subj-1")
    keys = [item["key"] for item in client.get(ACH + "/me", cookies=auth_a).json()["items"]]
    assert "course_defined" not in keys

    seed_goal(client, USER_A)
    keys = [item["key"] for item in client.get(ACH + "/me", cookies=auth_a).json()["items"]]
    assert "course_defined" in keys
    assert client.get(WALLET, cookies=auth_a).json()["balance"] == 20


def test_steady_rhythm_awards_after_seven_consecutive_days(client, auth_a):
    today = today_local()
    for offset in range(7):
        day = today - timedelta(days=6 - offset)
        when = datetime.combine(day, datetime.min.time(), tzinfo=ZONE) + timedelta(hours=12)
        seed_attempt(client, USER_A, f"day-{offset}", when=when.astimezone(UTC))
    keys = [item["key"] for item in client.get(ACH + "/me", cookies=auth_a).json()["items"]]
    assert "steady_rhythm" in keys
    assert client.get(WALLET, cookies=auth_a).json()["balance"] == 40


def test_weekly_achievements_use_rest_report_and_confirmed_tasks(client, auth_a, csrf_headers):
    today = today_local()
    week_start = today - timedelta(days=today.weekday())
    for index in range(3):
        seed_task(client, USER_A, f"week-task-{index}", confirmed=True)

    async def add_rest():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(WeeklyPlan(
                user_id=USER_A, week_start=week_start, version=1,
                confirmed={"tasks": [], "rest_windows": [
                    {"date": today.isoformat(), "start": f"{today.isoformat()}T13:00:00+03:00",
                     "end": f"{today.isoformat()}T14:00:00+03:00"},
                ]},
            ))

    client.portal.call(add_rest)
    keys = [item["key"] for item in client.get(ACH + "/me", cookies=auth_a).json()["items"]]
    assert "no_debts" in keys and "balance" not in keys

    from trajectory_backend.services.stats import rest_window_key
    report_id = rest_window_key(week_start, 0)
    response = client.put(
        f"/api/v1/stats/rest-reports/{report_id}", cookies=auth_a,
        headers={**csrf_headers, "If-Match": '"0"'}, json={"kept": True},
    )
    assert response.status_code == 200, response.text
    keys = [item["key"] for item in client.get(ACH + "/me", cookies=auth_a).json()["items"]]
    assert "balance" in keys
    async def report_rows():
        async with client.app.state.sessionmaker() as session:
            return list(await session.scalars(select(PlanRestReport)))
    assert len(client.portal.call(report_rows)) == 1


def test_wallet_purchase_idempotency_ownership_and_isolation(client, auth_a, auth_b, csrf_headers):
    catalog = client.get(WALLET + "/catalog", cookies=auth_a).json()
    assert catalog["catalog_version"] == "v1"
    items = {item["profile_asset_id"]: item for item in catalog["items"]}
    coin_item = items["theme_mint"]
    assert coin_item["coin_price"] == 60 and coin_item["availability"] == "insufficient_funds"
    exclusive = items["theme_aurora"]
    assert exclusive["plan_exclusive"] == "plus" and exclusive["availability"] == "locked_plan"

    purchase_path = WALLET + "/purchases"
    no_csrf = client.post(purchase_path, cookies=auth_a, json={"item_id": coin_item["id"]},
                          headers={"Idempotency-Key": "k1"})
    assert no_csrf.status_code == 403
    no_key = client.post(purchase_path, cookies=auth_a, headers=csrf_headers, json={"item_id": coin_item["id"]})
    assert no_key.status_code == 422
    poor = client.post(purchase_path, cookies=auth_a, headers={**csrf_headers, "Idempotency-Key": "k0"},
                       json={"item_id": coin_item["id"]})
    assert poor.status_code == 409 and poor.json()["error"]["code"] == "WALLET_INSUFFICIENT_FUNDS"

    seed_mastered_topic(client, USER_A)
    seed_task(client, USER_A, "subject-task", confirmed=True, subject_id="subj-1")
    seed_motivation(client, USER_A, "subj-1")
    seed_goal(client, USER_A)
    assert client.get(ACH + "/me", cookies=auth_a).status_code == 200
    assert client.get(WALLET, cookies=auth_a).json()["balance"] == 70

    bought = client.post(purchase_path, cookies=auth_a,
                         headers={**csrf_headers, "Idempotency-Key": "k1"},
                         json={"item_id": coin_item["id"]})
    assert bought.status_code == 201, bought.text
    body = bought.json()
    assert body["amount_debited"] == 60 and body["balance"] == 10 and body["owned"] is True
    assert UUID(body["purchase_id"])

    replay = client.post(purchase_path, cookies=auth_a,
                         headers={**csrf_headers, "Idempotency-Key": "k1"},
                         json={"item_id": coin_item["id"]})
    assert replay.status_code == 201 and replay.json() == body
    assert client.get(WALLET, cookies=auth_a).json()["balance"] == 10

    conflict = client.post(purchase_path, cookies=auth_a,
                           headers={**csrf_headers, "Idempotency-Key": "k1"},
                           json={"item_id": items["theme_ocean"]["id"]})
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "PURCHASE_IDEMPOTENCY_CONFLICT"

    owned_again = client.post(purchase_path, cookies=auth_a,
                              headers={**csrf_headers, "Idempotency-Key": "k2"},
                              json={"item_id": coin_item["id"]})
    assert owned_again.status_code == 409
    assert owned_again.json()["error"]["code"] == "ITEM_ALREADY_OWNED"

    locked = client.post(purchase_path, cookies=auth_a,
                         headers={**csrf_headers, "Idempotency-Key": "k3"},
                         json={"item_id": exclusive["id"]})
    assert locked.status_code == 409
    assert locked.json()["error"]["code"] == "ITEM_NOT_AVAILABLE"

    transactions = client.get(WALLET + "/transactions", cookies=auth_a).json()
    assert len(transactions["entries"]) == 3
    assert all("source_id" not in entry and "actor_id" not in entry for entry in transactions["entries"])
    assert all(entry["source_type"] in {"achievement", "shop_purchase"} for entry in transactions["entries"])

    owned = client.get(WALLET + "/owned", cookies=auth_a).json()["items"]
    assert len(owned) == 1 and owned[0]["profile_asset_id"] == "theme_mint"
    assert owned[0]["active"] is False

    equipped = client.patch("/api/v1/profile/me", cookies=auth_a, headers=csrf_headers,
                            json={"theme_id": "theme_mint"})
    assert equipped.status_code == 200, equipped.text
    owned = client.get(WALLET + "/owned", cookies=auth_a).json()["items"]
    assert owned[0]["active"] is True

    assert client.get(WALLET, cookies=auth_b).json()["balance"] == 0
    assert client.get(WALLET + "/owned", cookies=auth_b).json() == {"items": []}
    assert client.get(WALLET + "/transactions", cookies=auth_b).json()["entries"] == []

    async def rows():
        async with client.app.state.sessionmaker() as session:
            return list(await session.scalars(select(ShopPurchase).where(
                ShopPurchase.user_id == USER_A,
            )))

    assert len(client.portal.call(rows)) == 1


def test_wallet_catalog_free_item_and_unknown_item(client, auth_a, auth_b, csrf_headers):
    catalog = client.get(WALLET + "/catalog", cookies=auth_a, params={"type": "frame"}).json()
    assert {item["item_type"] for item in catalog["items"]} == {"frame"}
    free = next(item for item in catalog["items"] if item["profile_asset_id"] == "frame_default")
    assert free["coin_price"] == 0 and free["availability"] == "available"
    bought = client.post(WALLET + "/purchases", cookies=auth_a,
                         headers={**csrf_headers, "Idempotency-Key": "free-key"},
                         json={"item_id": free["id"]})
    assert bought.status_code == 201 and bought.json()["amount_debited"] == 0

    missing = client.post(WALLET + "/purchases", cookies=auth_b,
                          headers={**csrf_headers, "Idempotency-Key": "missing-key"},
                          json={"item_id": "00000000-0000-0000-0000-000000000000"})
    assert missing.status_code == 404


def test_wallet_two_debits_never_make_balance_negative(client, auth_a, csrf_headers):
    catalog = client.get(WALLET + "/catalog", cookies=auth_a).json()
    items = {item["profile_asset_id"]: item for item in catalog["items"]}
    seed_mastered_topic(client, USER_A)
    seed_task(client, USER_A, "subject-task", confirmed=True, subject_id="subj-1")
    seed_motivation(client, USER_A, "subj-1")
    seed_goal(client, USER_A)
    client.get(ACH + "/me", cookies=auth_a)
    assert client.get(WALLET, cookies=auth_a).json()["balance"] == 70

    first = client.post(
        WALLET + "/purchases", cookies=auth_a,
        headers={**csrf_headers, "Idempotency-Key": "debit-1"},
        json={"item_id": items["theme_mint"]["id"]},
    )
    assert first.status_code == 201 and first.json()["balance"] == 10
    second = client.post(
        WALLET + "/purchases", cookies=auth_a,
        headers={**csrf_headers, "Idempotency-Key": "debit-2"},
        json={"item_id": items["theme_ocean"]["id"]},
    )
    assert second.status_code == 409 and second.json()["error"]["code"] == "WALLET_INSUFFICIENT_FUNDS"
    assert client.get(WALLET, cookies=auth_a).json()["balance"] == 10

    async def ledger_sum():
        from sqlalchemy import func
        async with client.app.state.sessionmaker() as session:
            return await session.scalar(select(func.coalesce(func.sum(WalletEntry.amount), 0)).where(
                WalletEntry.user_id == USER_A,
            ))

    assert client.portal.call(ledger_sum) == 10


def test_admin_adjust_requires_admin_and_original_evidence(client, auth_a, csrf_headers):
    seed_mastered_topic(client, USER_A)
    client.get(ACH + "/me", cookies=auth_a)
    seed_attempt(client, USER_A, "att-1")
    client.get(ACH + "/me", cookies=auth_a)

    async def setup_admin():
        async with client.app.state.sessionmaker.begin() as session:
            session.add(User(
                id="admin-1", email_normalized="admin@example.ru", username="admin_one",
                display_name="Admin", password_hash="x", role="admin", status="active",
                plan="pro", email_verified_at=utcnow(),
            ))

    client.portal.call(setup_admin)

    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            entries = list(await session.scalars(select(WalletEntry).where(
                WalletEntry.user_id == USER_A, WalletEntry.source_type == "achievement",
            )))
            original = entries[0]
            settings = client.app.state.settings
            result = await wallet_service.admin_adjust(
                session, settings, admin_id="admin-1", target_user_id=USER_A,
                source_entry_id=original.id, amount=-10, reason_code="correction",
            )
            audit = await session.scalar(select(WalletAdminAudit).where(
                WalletAdminAudit.id == result["audit_id"],
            ))
            balance = await session.scalar(select(wallet_service.WalletAccount.balance_cache).where(
                wallet_service.WalletAccount.user_id == USER_A,
            ))
            rejected = None
            try:
                await wallet_service.admin_adjust(
                    session, settings, admin_id=USER_A, target_user_id=USER_A,
                    source_entry_id=original.id, amount=-10, reason_code="correction",
                )
            except Exception as exc:  # noqa: BLE001
                rejected = getattr(exc, "code", None)
            too_much = None
            try:
                await wallet_service.admin_adjust(
                    session, settings, admin_id="admin-1", target_user_id=USER_A,
                    source_entry_id=original.id, amount=-500, reason_code="correction",
                )
            except Exception as exc:  # noqa: BLE001
                too_much = getattr(exc, "code", None)
            await session.rollback()
            return result, audit is not None, balance, rejected, too_much

    result, audit, balance, rejected, too_much = client.portal.call(run)
    assert result["amount"] == -10 and audit is True and rejected == "FORBIDDEN"
    assert too_much == "VALIDATION_ERROR"


def test_achievability_profile_does_not_leak_across_users(client, auth_a, auth_b, csrf_headers):
    seed_mastered_topic(client, USER_A)
    assert len(client.get(ACH + "/me", cookies=auth_a).json()["items"]) == 1
    assert client.get(ACH + "/me", cookies=auth_b).json() == {"items": [], "next_cursor": None}
    assert client.get(ACH + "/me/progress", cookies=auth_b).json()["earned_count"] == 0
    assert client.get(WALLET, cookies=auth_b).json()["balance"] == 0
    catalog = client.get(ACH + "/catalog", cookies=auth_b).json()
    assert len(catalog["items"]) == 5
    assert all("title" not in item for item in catalog["items"])

    async def revoke():
        async with client.app.state.sessionmaker.begin() as session:
            settings = client.app.state.settings
            result = await achievements_service.revoke(
                session, USER_A, "first_topic_mastered", "admin-x", "policy",
            )
            audit = await session.scalar(select(AchievementRevokeAudit))
            return result, audit is not None

    result, audit = client.portal.call(revoke)
    assert result["revoked_at"] and audit is True
    assert client.get(ACH + "/me", cookies=auth_a).json()["items"] == []
    async def profile_row():
        async with client.app.state.sessionmaker() as session:
            return await session.get(AchievementProfile, USER_A)
    assert client.portal.call(profile_row) is not None
