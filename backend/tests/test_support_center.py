"""Offline support route tests using an in-memory cursor double."""
from contextlib import contextmanager
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from support_center import register_support_center


class Store:
    def __init__(self):
        self.tickets = {}
        self.messages = []
        self.notifications = []
        self.result = []

    def execute(self, sql, args=()):
        sql = " ".join(sql.split()).lower()
        self.result = []
        if sql.startswith("insert into lms.support_tickets"):
            uid, subject, category, priority = args
            tid = len(self.tickets) + 1
            self.tickets[tid] = (tid, uid, subject, category, priority, "open", None, None, None)
            self.result = [(tid,)]
        elif sql.startswith("select id,user_id::text"):
            tid, admin, uid = args
            row = self.tickets.get(tid)
            if row and (admin or row[1] == uid):
                self.result = [row]
        elif sql.startswith("insert into lms.support_messages"):
            self.messages.append(args)
            self.result = [(len(self.messages),)]
        elif sql.startswith("insert into lms.support_notifications"):
            self.notifications.append(args)
        elif sql.startswith("update lms.support_tickets set status="):
            if len(args) == 4:
                status, priority, assigned, tid = args
                row = list(self.tickets[tid])
                row[4:7] = [priority, status, assigned]
            elif len(args) == 2:
                status, tid = args
                row = list(self.tickets[tid])
                row[5] = status
            else:
                tid = args[0]
                row = list(self.tickets[tid])
                row[5] = "open"
            self.tickets[tid] = tuple(row)

    def fetchone(self):
        return self.result.pop(0) if self.result else None

    def fetchall(self):
        return self.result


def setup():
    store = Store()

    @contextmanager
    def cursor():
        yield store

    def user(x_user: str = Header("student-a")):
        return {"id": x_user}

    app = FastAPI()
    register_support_center(app, user, lambda u: u["id"] == "admin", cursor)
    return TestClient(app), store


def test_private_ticket_reply_and_resolution():
    client, store = setup()
    created = client.post("/api/v1/support/tickets", json={
        "subject": "Certificate issue", "category": "certificates", "body": "Download failed"
    })
    assert created.status_code == 201
    assert created.json()["id"] == 1
    assert store.notifications[0][2] is True
    assert client.post("/api/v1/support/tickets/1/messages", headers={"x-user":"student-b"},
                       json={"body":"Hello"}).status_code == 404
    assert client.patch("/api/v1/support/tickets/1", json={"status":"resolved"}).status_code == 403
    assert client.post("/api/v1/support/tickets/1/messages", headers={"x-user":"admin"},
                       json={"body":"Please retry"}).status_code == 201
    assert store.tickets[1][5] == "waiting"
    assert client.patch("/api/v1/support/tickets/1", headers={"x-user":"admin"},
                        json={"status":"resolved","assignment":"me"}).status_code == 200
    assert store.tickets[1][5:7] == ("resolved", "admin")
    assert client.post("/api/v1/support/tickets/1/reopen").status_code == 200
    assert store.tickets[1][5] == "open"


def test_invalid_screenshots_and_admin_creation_are_rejected():
    client, store = setup()
    body = {"subject":"Problem", "category":"technical", "body":"Details",
            "attachments":[{"filename":"file.png", "contentType":"image/png", "data":"bm90LWFuLWltYWdl"}]}
    assert client.post("/api/v1/support/tickets", json=body).status_code == 422
    assert client.post("/api/v1/support/tickets", headers={"x-user":"admin"},
                       json={k:v for k,v in body.items() if k != "attachments"}).status_code == 403
    assert not store.tickets


def test_request_size_limit():
    client, store = setup()
    response = client.post("/api/v1/support/tickets", content=b"x" * (9*1024*1024 + 1))
    assert response.status_code == 413
    assert not store.tickets


def test_storage_error_is_specific_and_does_not_log_database_details(caplog):
    @contextmanager
    def unavailable():
        try:
            raise RuntimeError({"C": "42P01", "M": "private database details"})
        except RuntimeError:
            raise HTTPException(503, "Course storage is temporarily unavailable.") from None
        yield

    app = FastAPI()
    register_support_center(app, lambda: {"id": "student"}, lambda user: False, unavailable)
    response = TestClient(app).get("/api/v1/support/tickets")
    assert response.status_code == 503
    assert "support migration" in response.json()["detail"]
    assert "42P01" in caplog.text
    assert "private database details" not in caplog.text


def test_admin_notification_reads_are_independent():
    # FIX: USER-ROLES — one administrator must not clear another's alerts.
    from contextlib import contextmanager
    from fastapi import FastAPI, Header
    from fastapi.testclient import TestClient
    from support_center import register_support_center

    reads = set()

    class Cursor:
        rows = []

        def execute(self, query, args=()):
            sql = " ".join(query.lower().split())
            if sql.startswith("select id,user_id::text,subject"):
                self.rows = [(1, "student", "Issue", "account", "normal", "open", None, None, None)]
            elif sql.startswith("select n.id,n.ticket_id"):
                self.rows = [] if args[0] in reads else [(1, 1, "New ticket", None)]
            elif sql.startswith("insert into lms.support_admin_notification_reads"):
                reads.add(args[0])
            else:
                raise AssertionError(sql)

        def fetchone(self):
            return self.rows[0] if self.rows else None

        def fetchall(self):
            return self.rows

    @contextmanager
    def cursor():
        yield Cursor()

    def user(x_user: str = Header()):
        return {"id": x_user}

    app = FastAPI()
    register_support_center(app, user, lambda _: True, cursor)
    client = TestClient(app)
    assert client.post("/api/v1/support/tickets/1/read", headers={"x-user": "admin-a"}).status_code == 204
    assert client.get("/api/v1/support/notifications", headers={"x-user": "admin-a"}).json() == []
    assert len(client.get("/api/v1/support/notifications", headers={"x-user": "admin-b"}).json()) == 1


def test_support_queue_summary_and_filters_require_admin():
    # FIX: SUPPORT-DASHBOARD — students cannot inspect platform-wide support counts.
    client, _ = setup()
    assert client.get("/api/v1/support/summary").status_code == 403
    assert client.get("/api/v1/support/tickets?queue=unresolved").status_code == 403
    assert client.get("/api/v1/support/tickets?queue=invalid", headers={"x-user":"admin"}).status_code == 422


def test_support_queue_summary_and_inbox_use_matching_filters():
    queries = []

    class Cursor:
        def execute(self, sql, args=()):
            queries.append(" ".join(sql.lower().split()))

        def fetchone(self):
            return (2, 3, 1, 5)

        def fetchall(self):
            return []

    @contextmanager
    def cursor():
        yield Cursor()

    app = FastAPI()
    register_support_center(app, lambda: {"id":"admin"}, lambda _: True, cursor)
    client = TestClient(app)
    response = client.get("/api/v1/support/summary")
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"new":2, "needsReply":3, "high":1, "unresolved":5}
    for queue in ("new", "needs-reply", "high", "unresolved"):
        assert client.get("/api/v1/support/tickets", params={"queue":queue}).status_code == 200
        assert "t.status in ('open','in_progress','waiting')" in queries[-1]
    assert "not exists" in queries[1] and "order by m.id desc" in queries[2]
    assert "t.priority='high'" in queries[3]
