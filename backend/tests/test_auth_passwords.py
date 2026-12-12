from __future__ import annotations

import secrets

from sqlalchemy import select

from trajectory_backend.auth_models import ServerSession, TrustedDevice, User
from trajectory_backend.models import utcnow
from trajectory_backend.services.sessions import token_hash

API = "/api/v1/auth"


def strong_password() -> str:
    return "NewStrong!" + secrets.token_hex(6) + "aZ1"


def csrf(client) -> dict[str, str]:
    token = client.get(f"{API}/csrf").json()["csrf_token"]
    return {"X-CSRF-Token": token, "Origin": "http://testserver"}


def db(client, work):
    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            return await work(session)
    return client.portal.call(run)


def test_password_change_revokes_sessions_and_devices(client, seed_account):
    password, session_token = seed_account("password_owner", with_session=True)
    device_token = secrets.token_urlsafe(32)

    async def add_device(session):
        user = await session.scalar(select(User).where(User.username == "password_owner"))
        now = utcnow()
        session.add(TrustedDevice(
            user_id=user.id, token_hash=token_hash(device_token), created_at=now,
            expires_at=now.replace(year=now.year + 1), last_used_at=now,
            user_agent_hash="a" * 64, user_agent_raw="test", ip_truncated="127.0.0.0/24",
        ))
    db(client, add_device)

    new_password = strong_password()
    client.cookies.set("sid", session_token)
    response = client.put(f"{API}/password", headers=csrf(client), json={
        "current_password": password, "new_password": new_password, "new_password_confirm": new_password,
    })
    assert response.status_code == 200
    assert client.get(f"{API}/me").status_code == 401

    async def count(session):
        session_row = await session.scalar(select(ServerSession).where(ServerSession.token_hash == token_hash(session_token)))
        device_row = await session.scalar(select(TrustedDevice).where(TrustedDevice.token_hash == token_hash(device_token)))
        return session_row.revoked_at is not None, device_row.revoked_at is not None
    assert db(client, count) == (True, True)
