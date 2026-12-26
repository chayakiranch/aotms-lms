from fastapi.testclient import TestClient
from contextlib import contextmanager
from io import StringIO
import json
import pytest
from fastapi import HTTPException

import main
import payments


@pytest.mark.parametrize("account, status", [((True, True), 403), ((False, False), 401), (None, 401)])
def test_legacy_sessions_reject_inactive_accounts(monkeypatch, account, status):
    monkeypatch.setattr(main, "supabase_config", lambda: ("https://example.invalid", "test"))
    monkeypatch.setattr(main, "verified_claims", lambda *_: None)
    monkeypatch.setattr(main, "urlopen", lambda *args, **kwargs: StringIO(json.dumps({
        "id": "00000000-0000-0000-0000-000000000001",
        "email_confirmed_at": "confirmed"
    })))

    class Cursor:
        def execute(self, *args):
            pass

        def fetchone(self):
            return account

    @contextmanager
    def cursor():
        yield Cursor()

    monkeypatch.setattr(main, "course_cursor", cursor)
    with pytest.raises(HTTPException) as error:
        main._verify_user_remote("test-token")
    assert error.value.status_code == status


def test_private_legacy_certificates_are_not_public():
    client = TestClient(main.app)
    for url in (
        "/shared/assets/certificates/AOTMS-2026-0001.pdf",
        "/shared/assets/certificates/AOTMS-2026-0001.png",
        "/shared/assets/./certificates/anything.pdf",
    ):
        response = client.get(url)
        assert response.status_code == 404


def test_security_headers_and_authentication_boundary():
    client = TestClient(main.app)
    response = client.get("/healthz")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "frame-ancestors 'self'" in response.headers["content-security-policy"]
    assert client.get("/api/v1/admin/session").status_code == 401
    admin_page = client.get("/admin/html/settings.html", follow_redirects=False)
    assert admin_page.status_code == 200
    assert admin_page.headers["cache-control"] == "no-store"
    assert "session-recovery" in admin_page.text


def test_test_checkout_requires_explicit_development(monkeypatch):
    monkeypatch.setenv("PAYMENT_TEST_COURSES", "test-course")
    monkeypatch.delenv("APP_ENV", raising=False)
    assert not payments.test_enabled("test-course")
    monkeypatch.setenv("APP_ENV", "production")
    assert not payments.test_enabled("test-course")
    monkeypatch.setenv("APP_ENV", "development")
    assert payments.test_enabled("test-course")
