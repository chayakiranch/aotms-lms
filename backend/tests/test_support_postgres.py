"""Opt-in integration tests against the isolated server started by the support test runner."""
import base64
import os

import pytest
from fastapi.testclient import TestClient

pytestmark = pytest.mark.skipif(not os.getenv("SUPPORT_TEST_PG_PORT"), reason="isolated PostgreSQL runner required")


def test_support_workflow_on_postgres():
    from support_test_app import app

    with TestClient(app) as client:
        def request(method, path, role="student", **kwargs):
            return client.request(method, "/api/v1/support/" + path,
                                  headers={"Authorization": "Bearer fixture-" + role}, **kwargs)

        image = base64.b64encode(bytes.fromhex("89504e470d0a1a0a") + b"fixture").decode()
        created = request("POST", "tickets", json={"subject": "Integration issue", "category": "technical",
                          "body": "Synthetic description", "attachments": [
                              {"filename": "test.png", "contentType": "image/png", "data": image}]})
        assert created.status_code == 201
        ticket_id = created.json()["id"]
        path = f"tickets/{ticket_id}"
        for role, count in (("student", 1), ("admin", 1), ("other", 0)):
            result = request("GET", "tickets?category=technical&search=Integration", role)
            assert result.status_code == 200
            assert len(result.json()["tickets"]) == count
        assert request("GET", path, "other").status_code == 404
        detail = request("GET", path, "admin").json()
        attachment = detail["messages"][0]["attachments"][0]["id"]
        assert request("GET", f"{path}/attachments/{attachment}", "admin").status_code == 200
        assert request("GET", f"{path}/attachments/{attachment}", "other").status_code == 404
        assert request("POST", path + "/messages", "admin", json={"body": "Synthetic reply"}).status_code == 201
        assert request("GET", path).json()["messages"][-1]["body"] == "Synthetic reply"
        assert request("PATCH", path, json={"status": "closed"}).status_code == 403
        assert request("PATCH", path, "admin", json={"status": "resolved", "priority": "high", "assignment": "me"}).status_code == 200
        assert request("GET", path).json()["ticket"]["status"] == "resolved"
        assert request("POST", path + "/reopen").status_code == 200
        for role in ("student", "admin"):
            assert request("GET", "notifications", role).status_code == 200
            assert request("POST", path + "/read", role).status_code == 204
