from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from trajectory_backend.auth_models import Consent, User
from trajectory_backend.errors import ApiError
from trajectory_backend.llm_gateway import LLMGateway, LLMText, MockLLMProvider, ModelRegistry
from trajectory_backend.llm_gateway.errors import LLMProviderUnavailableError
from trajectory_backend.llm_gateway.usage import usage_windows
from trajectory_backend.usage_models import Usage, UsagePreference

from .conftest import USER_A, USER_B
from .test_chats import CHATS, mentor_id

USAGE_URL = "/api/v1/llm/usage"


async def configure(client, *, plan="free"):
    state = client.app.state
    state.settings.auth_ai_provider_document_version = "test-version"
    state.settings.llm_model_free = "test-lite:free"
    state.settings.llm_model_plus = "test-plus:free"
    async with state.sessionmaker.begin() as session:
        user = await session.get(User, USER_A)
        user.plan = plan
        session.add(Consent(
            user_id=USER_A, consent_type="ai_provider_processing", document_version="test-version",
        ))


def test_usage_is_private_and_reports_local_calendar(client, auth_a, auth_b, monkeypatch):
    now = datetime(2026, 12, 31, 16, tzinfo=UTC)
    monkeypatch.setattr("trajectory_backend.llm_gateway.usage.utcnow", lambda: now)
    time_before_month = now - timedelta(minutes=75)
    time_this_month = now - timedelta(minutes=30)

    async def seed():
        async with client.app.state.sessionmaker.begin() as session:
            user = await session.get(User, USER_A)
            user.plan = "plus"
            session.add(UsagePreference(user_id=USER_A, timezone="Asia/Tokyo"))
            for owner, ts, count in ((USER_A, time_before_month, 9), (USER_A, time_this_month, 14), (USER_B, now, 7)):
                session.add(Usage(
                    id=f"{owner[:10]}-{count}", user_id=owner, ts=ts, purpose="test",
                    provider="mock", model="test", reserved=0, tokens_in=count, tokens_out=1,
                ))

    client.portal.call(seed)
    assert client.get(USAGE_URL).status_code == 401
    result = client.get(USAGE_URL, cookies=auth_a)
    assert result.headers["cache-control"] == "no-store"
    body = result.json()
    assert body["plan"] == "plus"
    assert body["timezone"] == "Asia/Tokyo"
    assert body["reset_at"] == "2027-01-02T00:00:00+09:00"
    assert body["monthly"]["reset_at"] == "2027-02-01T00:00:00+09:00"
    assert body["tokens_used"] == 15
    assert body["monthly"]["tokens_remaining"] == 240_000 - 15
    other = client.get(USAGE_URL, cookies=auth_b).json()
    assert other["timezone"] == "Europe/Moscow"
    assert other["tokens_used"] == 8


def test_daily_boundaries_respect_dst():
    _, (start, end, _, _) = usage_windows(datetime(2026, 3, 8, 12, tzinfo=UTC), "America/New_York")
    assert end.astimezone(UTC) - start.astimezone(UTC) == timedelta(hours=23)


def test_mentor_route_accounts_for_provider_tokens(client, auth_a, csrf_headers):
    client.portal.call(configure, client)
    state = client.app.state
    provider = MockLLMProvider([
        LLMText(content="Start with a weekly review.", model="test-lite", provider="mock",
                tokens_in=24, tokens_out=7),
    ])
    state.llm_gateway = LLMGateway(provider, ModelRegistry(state.settings), state.token_usage)
    url = f"{CHATS}/{mentor_id(client, auth_a)}/messages"

    response = client.post(url, json={"content": "How can I study consistently?"},
                           cookies=auth_a, headers=csrf_headers)
    assert response.status_code == 200, response.text
    assert response.json()["assistant_message"]["content"] == "Start with a weekly review."
    assert client.get(USAGE_URL, cookies=auth_a).json()["tokens_used"] == 31

    state.settings.llm_daily_tokens_free = 31
    blocked = client.post(url, json={"content": "What should I review next?"},
                          cookies=auth_a, headers=csrf_headers)
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "LLM_LIMIT_EXCEEDED"
    assert len(provider.calls) == 1


def test_atomic_reservations_fail_closed_and_reconcile(client, auth_a):
    async def run():
        await configure(client, plan="plus")
        state = client.app.state
        state.settings.llm_daily_tokens_plus = 100
        state.settings.llm_monthly_tokens_plus = 1000
        started = asyncio.Event()
        finish = asyncio.Event()

        class SlowProvider(MockLLMProvider):
            async def complete(self, **kwargs):
                started.set()
                await finish.wait()
                return await super().complete(**kwargs)

        provider = SlowProvider([LLMText(content="ok", model="test-plus", provider="mock", tokens_in=12, tokens_out=3)])
        gateway = LLMGateway(provider, ModelRegistry(state.settings), state.token_usage)

        def call():
            return gateway.complete("guide", "math", "test", 24, user_id=USER_A, plan="free")

        pending = asyncio.create_task(call())
        await asyncio.wait_for(started.wait(), timeout=3)
        try:
            with pytest.raises(ApiError) as failure:
                await call()
            assert failure.value.code == "LLM_LIMIT_EXCEEDED"
            assert failure.value.fields["reset_at"]
            assert int(failure.value.headers["Retry-After"]) > 0
            assert (await state.token_usage.summary(USER_A)).tokens_used == 97
        finally:
            finish.set()
            await pending
        assert provider.calls[0].model == "test-plus:free"
        assert len(provider.calls) == 1
        assert (await state.token_usage.summary(USER_A)).tokens_used == 15
        async with state.sessionmaker.begin() as session:
            row = (await session.scalars(select(Usage))).one()
            assert (row.purpose, row.tokens_in, row.tokens_out, row.reserved) == ("test", 12, 3, 0)
    client.portal.call(run)


def test_month_limit_and_provider_failure(client, auth_a, auth_b):
    async def run():
        await configure(client)
        state = client.app.state
        provider = MockLLMProvider([LLMProviderUnavailableError(), "test"])
        gateway = LLMGateway(provider, ModelRegistry(state.settings), state.token_usage)
        with pytest.raises(ApiError, match="AI_PROVIDER_CONSENT_REQUIRED"):
            await gateway.complete("a", "b", "test", 30, user_id=USER_B)
        assert provider.remaining == 2

        with pytest.raises(LLMProviderUnavailableError):
            await gateway.complete("a", "b", "test", 30, user_id=USER_A)
        assert (await state.token_usage.summary(USER_A)).tokens_used == 0

        state.settings.llm_monthly_tokens_free = 100
        await gateway.complete("a", "b", "test", 30, user_id=USER_A)
        summary = await state.token_usage.summary(USER_A)
        assert summary.tokens_used == 70
        assert summary.monthly.tokens_remaining == 30
        with pytest.raises(ApiError) as failure:
            await gateway.complete("a", "b", "test", 30, user_id=USER_A)
        assert failure.value.fields["reset_at"] == summary.monthly.reset_at.isoformat()
        assert len(provider.calls) == 2
    client.portal.call(run)
    assert client.get("/api/v1/chats", cookies=auth_a).status_code == 200
