import json
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import audit_log


def test_sanitize_audit_data_strips_secrets_and_images():
    cleaned = audit_log.sanitize_audit_data({
        "name": "Admin",
        "password": "my-secret-password",
        "access_token": "tok-123",
        "signatureImage": "data:image/png;base64,AAAA",
        "nested": {"razorpay_key_secret": "rzp_sec", "mode": "test"},
    })
    assert cleaned["name"] == "Admin"
    assert "password" not in cleaned
    assert "access_token" not in cleaned
    assert cleaned["signatureImage"] == "[image data]"
    assert cleaned["nested"] == {"mode": "test"}


def test_cursor_pagination_filters_and_verified_security_events(monkeypatch):
    admin_id = "00000000-0000-0000-0000-000000000001"
    monkeypatch.setenv("ADMIN_USER_ID", admin_id)
    base = datetime(2026, 12, 18, 12, 0, tzinfo=timezone.utc)
    events = [
        {
            "id": 103,
            "actor": "admin@aotms.in",
            "actor_id": admin_id,
            "actor_name": "Chaya Admin",
            "actor_role": "admin",
            "category": "Category",
            "action": "Created category",
            "action_key": "category.create",
            "target": "Python",
            "target_id": "cat-1",
            "entity_type": "category",
            "entity_name": "Python",
            "details": {"updated": {"name": "Python", "slug": "python"}},
            "outcome": "success",
            "created_at": base,
        },
        {
            "id": 102,
            "actor": "System",
            "actor_id": None,
            "actor_name": "System",
            "actor_role": "system",
            "category": "Orders",
            "action": "Order paid",
            "action_key": "order.paid",
            "target": "Python 101",
            "target_id": "ord-1",
            "entity_type": "order",
            "entity_name": "Python 101",
            "details": None,
            "outcome": "success",
            "created_at": base - timedelta(minutes=5),
        },
    ]
    state = {"mfa_verified": False}

    class FakeCursor:
        def __init__(self):
            self.one = None
            self.many = []

        def execute(self, query, args=()):
            q = " ".join(query.split()).lower()
            if "select settings->'analytics'->>'timezone'" in q:
                self.one = ("Asia/Kolkata",)
            elif "select 1 from auth.mfa_factors" in q:
                self.one = (1,) if state["mfa_verified"] else None
            elif "from auth.users u join lms.user_roles r" in q:
                self.one = (admin_id,) if args[0].lower() == "admin@aotms.in" else None
            elif "select 1 from lms.admin_events" in q:
                self.one = None
            elif q.startswith("insert into lms.admin_events"):
                actor, actor_id, actor_name, role, cat, action, action_key, target, target_id, etype, ename, details, outcome = args
                events.insert(0, {
                    "id": 104 + len(events),
                    "actor": actor,
                    "actor_id": actor_id,
                    "actor_name": actor_name,
                    "actor_role": role,
                    "category": cat,
                    "action": action,
                    "action_key": action_key,
                    "target": target,
                    "target_id": target_id,
                    "entity_type": etype,
                    "entity_name": ename,
                    "details": json.loads(details) if details else None,
                    "outcome": outcome,
                    "created_at": base + timedelta(minutes=len(events)),
                })
            elif "select distinct on (coalesce(e.actor_id::text" in q:
                self.many = [(e["actor_id"] or e["actor"], e["actor"], e["actor_role"], e["actor_name"] or e["actor"]) for e in events]
            elif "select distinct category, action, action_key from lms.admin_events" in q:
                self.many = sorted({(e["category"], e["action"], e["action_key"]) for e in events})
            elif "select distinct entity_type from lms.admin_events" in q:
                self.many = sorted({(e["entity_type"],) for e in events if e["entity_type"]})
            elif q.startswith("select count(*) from lms.admin_events"):
                self.one = (len(events),)
            elif "from lms.admin_events e" in q and "order by e.created_at desc" in q:
                rows = list(events)
                if "(e.created_at, e.id) <" in q:
                    c_ts, c_id = args[-3], args[-2]
                    rows = [e for e in rows if (e["created_at"], e["id"]) < (c_ts, c_id)]
                lim = args[-1]
                self.many = [
                    (
                        e["id"], e["actor"], e["actor_id"], e["actor_role"],
                        e["actor_name"] or e["actor"], False, e["actor_id"],
                        e["category"], e["action"], e["action_key"],
                        e["target"], e["target_id"], e["entity_type"], e["entity_name"],
                        e["details"], e["outcome"], e["created_at"],
                    )
                    for e in rows[:lim]
                ]

        def fetchone(self):
            return self.one

        def fetchall(self):
            return self.many

    @contextmanager
    def fake_cursor():
        yield FakeCursor()

    app = FastAPI()
    admin_dep = lambda: {"id": admin_id, "email": "admin@aotms.in", "name": "Chaya Admin"}
    audit_log.register_audit_routes(app, admin_dep, fake_cursor)
    client = TestClient(app)

    f = client.get("/api/v1/admin/audit/filters")
    assert f.status_code == 200
    assert f.json()["timezone"] == "Asia/Kolkata"
    assert "category" in f.json()["entityTypes"]

    page1 = client.get("/api/v1/admin/audit?limit=1").json()
    assert page1["total"] == 2
    assert len(page1["events"]) == 1
    assert page1["events"][0]["category"] == "Categories"
    assert page1["hasMore"] is True and page1["nextCursor"]

    page2 = client.get("/api/v1/admin/audit", params={"limit": 1, "cursor": page1["nextCursor"]}).json()
    assert len(page2["events"]) == 1
    assert page2["events"][0]["id"] != page1["events"][0]["id"]
    assert page2["events"][0]["actorRole"] == "system"
    assert page2["hasMore"] is False

    # Verified security event enforcement
    assert client.post("/api/v1/admin/security-events", json={"eventType": "mfa_enabled"}).status_code == 409
    state["mfa_verified"] = True
    assert client.post("/api/v1/admin/security-events", json={"eventType": "mfa_enabled"}).status_code == 204
    assert client.post("/api/v1/auth/admin-failed-login", json={"email": "admin@aotms.in", "reason": "invalid_credentials"}).status_code == 204
    assert any(e["outcome"] == "failure" and e["actor"] == "ad***@aotms.in" for e in events)


def test_audit_routes_require_admin():
    app = FastAPI()

    def deny():
        raise HTTPException(403, "Admin only.")

    @contextmanager
    def unused():
        raise AssertionError("DB should not be queried")
        yield

    audit_log.register_audit_routes(app, deny, unused)
    client = TestClient(app)
    assert client.get("/api/v1/admin/audit").status_code == 403
    assert client.get("/api/v1/admin/audit/filters").status_code == 403
    assert client.post("/api/v1/admin/security-events", json={"eventType": "password_changed"}).status_code == 403


def test_role_scopes_exclude_other_actors():
    admin = {"id": "00000000-0000-0000-0000-000000000001", "email": "admin@example.com"}
    assert audit_log._actor_role_scope(None, admin) == ("", ())
    admin_sql, admin_args = audit_log._actor_role_scope("admin", admin)
    learner_sql, learner_args = audit_log._actor_role_scope("student", admin)
    assert "e.actor_role = %s" in admin_sql and "e.actor_id::text = %s" in admin_sql
    assert admin_args == ("admin", admin["id"], admin["email"])
    assert "not coalesce" in learner_sql
    assert learner_args == ("student", admin["id"], admin["email"])


def test_role_scope_is_applied_to_report_and_filter_options():
    queries = []

    class Cursor:
        def execute(self, query, args=()):
            queries.append((" ".join(query.split()), args))

        def fetchone(self):
            return (0,)

        def fetchall(self):
            return []

    @contextmanager
    def cursor():
        yield Cursor()

    app = FastAPI()
    audit_log.register_audit_routes(app, lambda: {"id": "admin-id", "email": "admin@example.com"}, cursor)
    client = TestClient(app)
    for role in ("student", "admin"):
        queries.clear()
        assert client.get("/api/v1/admin/audit", params={"actorRole": role}).status_code == 200
        assert client.get("/api/v1/admin/audit/filters", params={"actorRole": role}).status_code == 200
        scoped = [(sql, args) for sql, args in queries if "e.actor_role = %s" in sql]
        assert len(scoped) == 5
        assert all(args[0] == role for _, args in scoped)
    assert client.get("/api/v1/admin/audit?actorRole=system").status_code == 422
