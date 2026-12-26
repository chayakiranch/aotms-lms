"""Offline role authorization tests; no Supabase connection is used."""
from contextlib import contextmanager

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import main
import user_roles

OWNER = "00000000-0000-0000-0000-000000000001"
ADMIN = "00000000-0000-0000-0000-000000000002"
STUDENT = "00000000-0000-0000-0000-000000000003"


def test_role_authorization_and_changes(monkeypatch):
    roles = {OWNER: "owner", ADMIN: "admin"}
    accounts = {OWNER: (True, True), ADMIN: (True, True), STUDENT: (True, True)}
    audit = []
    actor = {"id": OWNER}

    class Cursor:
        row = None

        def execute(self, sql, args=()):
            q = " ".join(sql.lower().split())
            self.row = None
            if q.startswith("select role from lms.user_roles"):
                role = roles.get(args[0])
                self.row = (role,) if role else None
            elif q.startswith("select email_confirmed_at"):
                self.row = accounts.get(args[0])
            elif q.startswith("insert into lms.user_roles"):
                roles[args[0]] = "admin"
            elif q.startswith("delete from lms.user_roles"):
                roles.pop(args[0], None)
            else:
                assert q.startswith("select pg_advisory_xact_lock")

        def fetchone(self):
            return self.row

    @contextmanager
    def cursor():
        yield Cursor()

    def require_admin():
        role = roles.get(actor["id"], "student")
        if role not in ("admin", "owner"):
            raise HTTPException(403)
        return {**actor, "role": role}

    monkeypatch.setattr(user_roles, "record_audit_event", lambda *a, **kw: audit.append(kw))
    app = FastAPI()
    user_roles.register_user_roles(app, require_admin, cursor)
    client = TestClient(app)
    endpoint = "/api/v1/admin/user-roles/"
    assert client.patch(endpoint + STUDENT, json={"role": "admin"}).status_code == 200
    assert roles[STUDENT] == "admin" and len(audit) == 1
    actor["id"] = STUDENT
    assert client.patch(endpoint + ADMIN, json={"role": "student"}).status_code == 403
    actor["id"] = OWNER
    assert client.patch(endpoint + OWNER, json={"role": "student"}).status_code == 403
    assert client.patch(endpoint + STUDENT, json={"role": "student"}).status_code == 200
    assert STUDENT not in roles and len(audit) == 2
    accounts[STUDENT] = (False, True)
    assert client.patch(endpoint + STUDENT, json={"role": "admin"}).status_code == 409
    assert client.patch(endpoint + STUDENT, json={"role": "owner"}).status_code == 422
    assert not main.is_admin({"id": STUDENT, "role": "student"})
    assert main.is_admin({"id": ADMIN, "role": "admin"})
    assert main.is_admin({"id": OWNER, "role": "owner"})


def test_role_list_orders_before_pagination():
    captured = {}

    class Cursor:
        def execute(self, sql, args):
            captured.update(sql=" ".join(sql.lower().split()), args=args)

        def fetchall(self):
            return [(0, None, None, None, None, None)]

    @contextmanager
    def cursor():
        yield Cursor()

    app = FastAPI()
    user_roles.register_user_roles(app, lambda: {"id": OWNER, "role": "owner"}, cursor)
    response = TestClient(app).get("/api/v1/admin/user-roles", params={"page": 2})
    assert response.status_code == 200
    assert response.json()["users"] == []
    assert "when 'owner' then 0 when 'admin' then 1 else 2 end as role_rank" in captured["sql"]
    assert "order by role_rank,lower(name) nulls last,id limit 30 offset %s" in captured["sql"]
    assert "order by f.role_rank,lower(f.name) nulls last,f.id" in captured["sql"]
    assert captured["args"][-1] == 30
