"""Exercise the local Compose API against PostgreSQL as the application role."""

from __future__ import annotations

import asyncio
import json
import os
import secrets
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

import asyncpg


BASE_URL = os.environ.get("TRAJECTORY_SMOKE_BASE_URL", "http://127.0.0.1:8000")
AUTH = "/api/v1/auth"
SUBJECTS = "/api/v1/curriculum/subjects"


def request(client, path, *, status=200, method="GET", body=None, csrf=None):
    headers = {"Origin": BASE_URL}
    if csrf is not None:
        headers["X-CSRF-Token"] = csrf
    if body is not None:
        headers["Content-Type"] = "application/json"
    data = json.dumps(body).encode() if body is not None else None
    try:
        with client.open(Request(BASE_URL + path, data=data, headers=headers, method=method), timeout=10) as response:
            assert response.status == status, (path, response.status, status)
            return json.load(response) if status != 204 else None
    except HTTPError as error:
        raise AssertionError(f"{method} {path}: expected HTTP {status}, got {error.code}") from None


def register_and_login(client, users):
    username = "pg_smoke_" + secrets.token_hex(4)
    password = "A1!" + secrets.token_urlsafe(24)
    csrf = request(client, AUTH + "/csrf")["csrf_token"]
    age = request(client, AUTH + "/age-check", method="POST", body={"birth_date": "2000-01-01"}, csrf=csrf)
    registration = request(
        client, AUTH + "/register", method="POST", status=202, csrf=csrf,
        body={
            "username": username, "email": f"{username}@example.ru", "display_name": "Smoke Account",
            "age_token": age["age_token"], "password": password, "password_confirm": password,
            "test_registration": True,
        },
    )
    owner = registration["user"]["id"]
    users.append(owner)
    csrf = request(client, AUTH + "/csrf")["csrf_token"]
    request(client, AUTH + "/logout", method="POST", status=204, csrf=csrf)
    csrf = request(client, AUTH + "/csrf")["csrf_token"]
    login = request(client, AUTH + "/login", method="POST", csrf=csrf,
                    body={"identifier": username, "password": password})
    assert login["user"]["id"] == owner
    return request(client, AUTH + "/csrf")["csrf_token"]


async def main():
    dsn = os.environ["DATABASE_URL"].replace("postgresql+asyncpg://", "postgresql://", 1)
    db = await asyncpg.connect(dsn)
    users = []
    try:
        privileges = await db.fetchrow("""
            SELECT current_user = 'trajectory_app' AS app_role,
                   NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb) AS restricted,
                   NOT has_schema_privilege(current_user, 'public', 'CREATE') AS no_ddl,
                   NOT pg_has_role(current_user, 'trajectory_migrator', 'MEMBER') AS separate_roles
            FROM pg_roles WHERE rolname = current_user
        """)
        assert privileges is not None and all(privileges.values()), "Unexpected database privileges"
        assert await db.fetchval("SELECT relforcerowsecurity AND relrowsecurity FROM pg_class WHERE oid = 'public.subject'::regclass")

        owner_client = build_opener(HTTPCookieProcessor(CookieJar()))
        other_client = build_opener(HTTPCookieProcessor(CookieJar()))
        owner_csrf = register_and_login(owner_client, users)
        register_and_login(other_client, users)
        subject = request(owner_client, SUBJECTS, method="POST", status=201, csrf=owner_csrf,
                          body={"name": "PostgreSQL smoke", "priority_weight": 3})
        assert request(owner_client, SUBJECTS)["subjects"][0]["id"] == subject["id"]
        assert not request(other_client, SUBJECTS)["subjects"]
        assert await db.fetchval("SELECT count(*) FROM subject") == 0
        async with db.transaction():
            await db.execute("SELECT set_config('trajectory.schedule_user_id', $1, true)", users[0])
            assert await db.fetchval("SELECT id FROM subject WHERE id = $1", subject["id"]) == subject["id"]
        assert await db.fetchval("SELECT count(*) FROM subject") == 0
        print("PostgreSQL smoke passed: registration, repeat login, application grants, transaction-scoped RLS.")
    finally:
        try:
            if users:
                await db.execute("DELETE FROM users WHERE id = ANY($1::varchar[])", users)
        finally:
            await db.close()


if __name__ == "__main__":
    asyncio.run(main())
