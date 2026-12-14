from datetime import timedelta

from sqlalchemy import func, select, update

from trajectory_backend.auth_models import ServerSession
from trajectory_backend.chat_models import Chat
from trajectory_backend.chat_schemas import MentorReply
from trajectory_backend.guide_models import GuideStepEvent
from trajectory_backend.models import utcnow
from trajectory_backend.onboarding_models import OnboardingProgress
from trajectory_backend.services.chats import get_mentor_provider
from trajectory_backend.services.guide import VERSION

from .conftest import USER_A, USER_B

GUIDE = "/api/v1/guide"


def complete_onboarding(client, *users):
    async def seed():
        async with client.app.state.sessionmaker.begin() as session:
            session.add_all(
                OnboardingProgress(user_id=user, status="completed", completed_at=utcnow())
                for user in users
            )

    client.portal.call(seed)


def confirmed(response):
    assert response.status_code == 200, response.text
    return {entry["step_id"] for entry in response.json()["steps"] if entry["status"] == "confirmed"}


def test_guide_releases_the_session_refresh_before_rate_limiting(client, auth_a, csrf_headers):
    complete_onboarding(client, USER_A)

    async def age_session():
        async with client.app.state.sessionmaker.begin() as session:
            await session.execute(update(ServerSession).where(ServerSession.user_id == USER_A).values(
                last_seen_at=utcnow() - timedelta(minutes=2),
            ))

    client.portal.call(age_session)
    assert not confirmed(client.get(GUIDE + "/me", cookies=auth_a))

    client.portal.call(age_session)
    result = client.post(GUIDE + "/start", cookies=auth_a, headers=csrf_headers)
    assert result.status_code == 200, result.text
    assert result.json()["status"] == "in_progress"


def test_guide_replays_only_owned_persisted_evidence(client, auth_a, auth_b, csrf_headers):
    def post(path, body=None, cookies=auth_a, current_route=None):
        referer = {"Referer": "http://testserver" + current_route} if current_route else {}
        return client.post(GUIDE + path, json=body or {}, cookies=cookies, headers={**csrf_headers, **referer})

    assert client.get(GUIDE + "/me").status_code == 401
    assert client.get(GUIDE + "/me", cookies=auth_a).status_code == 403
    complete_onboarding(client, USER_A, USER_B)
    welcome = client.get(GUIDE + "/me", cookies=auth_a)
    assert welcome.headers["cache-control"] == "no-store"
    assert welcome.json()["status"] == "not_started"
    assert not confirmed(post("/start"))
    assert post("/route-open", {"path": "/plan", "step_completed": True}).status_code == 422
    assert post("/route-open", {"path": "/guide"}).status_code == 422
    assert post("/route-open", {"path": "/plan", "user_id": USER_B}).status_code == 422
    incorrect_route = post("/route-open", {"path": "/plan"}, current_route="/settings")
    assert incorrect_route.status_code == 422 and incorrect_route.json()["error"]["code"] == "GUIDE_EVENT_INVALID"
    assert not confirmed(client.get(GUIDE + "/me", cookies=auth_a))

    chat_id = client.get("/api/v1/chats", cookies=auth_a).json()["mentor_chat"]["id"]
    assert confirmed(client.get(GUIDE + "/me", cookies=auth_a)) == {"mentor_chat"}

    async def reply(context, content):
        return MentorReply(content="A synthetic response for the test.")

    client.app.dependency_overrides[get_mentor_provider] = lambda: reply
    response = client.post(f"/api/v1/chats/{chat_id}/messages", cookies=auth_a, headers=csrf_headers,
                           json={"content": "Help me plan my study week."})
    assert response.status_code == 200
    assert confirmed(post("/route-open", {"path": "/plan"}, current_route="/plan")) == {
        "mentor_chat", "first_message", "plan",
    }
    assert confirmed(post("/route-open", {"path": "/plan"}, current_route="/plan/")) == {
        "mentor_chat", "first_message", "plan",
    }
    assert confirmed(post("/restart")) == {"mentor_chat", "first_message", "plan"}
    assert not confirmed(post("/start", cookies=auth_b))
    assert client.get(GUIDE + f"/{USER_A}", cookies=auth_b).status_code == 404

    for path in ("/schedule", "/storage", "/notes", "/progress", "/settings"):
        result = post("/route-open", {"path": path}, current_route=path)
    assert result.json()["status"] == "completed"
    assert result.json()["phase"] == "actions"
    assert all(step["reward_status"] == "not_eligible" for step in result.json()["steps"])
    assert post("/dismiss").json()["dismissed"] is True
    assert post("/restart").json()["status"] == "completed"

    async def count():
        async with client.app.state.sessionmaker() as session:
            return await session.scalar(select(func.count()).select_from(GuideStepEvent).where(
                GuideStepEvent.user_id == USER_A, GuideStepEvent.step_id == "plan",
            ))

    assert client.portal.call(count) == 1


def test_skip_provisions_one_mentor_without_confirming_steps(client, auth_a, csrf_headers):
    complete_onboarding(client, USER_A)
    assert client.post(GUIDE + "/skip", cookies=auth_a, json={"guide_version": VERSION}).status_code == 403
    responses = [
        client.post(GUIDE + "/skip", cookies=auth_a, headers=csrf_headers, json={"guide_version": VERSION})
        for _ in range(2)
    ]
    assert all(response.status_code == 200 for response in responses)
    assert responses[0].json() == responses[1].json()
    state = client.get(GUIDE + "/me", cookies=auth_a)
    assert state.json()["status"] == "skipped"
    assert not confirmed(state)

    async def count():
        async with client.app.state.sessionmaker() as session:
            return await session.scalar(select(func.count()).select_from(Chat).where(Chat.user_id == USER_A))

    assert client.portal.call(count) == 1
