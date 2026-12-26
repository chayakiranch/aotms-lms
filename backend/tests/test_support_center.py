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
