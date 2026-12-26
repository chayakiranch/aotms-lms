"""Offline session endpoint regression tests. No external services are contacted."""
from contextlib import nullcontext
import time

import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

import fast_auth
import main


def test_twenty_strictly_verified_session_requests(monkeypatch, caplog):
    # FIX: QA-006 — exercise the actual session endpoint with ephemeral signing keys.
    private = ec.generate_private_key(ec.SECP256R1())
    project = "https://example.supabase.co"
    monkeypatch.setattr(fast_auth, "signing_keys", lambda *_: {"test": private.public_key()})
    monkeypatch.setattr(main, "supabase_config", lambda: (project, "unused"))
    monkeypatch.setattr(main, "is_admin", lambda _: False)
    monkeypatch.setattr(main, "read_user_role", lambda *_: "student")
    monkeypatch.setattr(main, "course_cursor", lambda: nullcontext(None))
    monkeypatch.setattr(main, "record_audit_event", lambda *args, **kwargs: None)

    class AccountCursor:
        def execute(self, *args):
            pass

        def fetchone(self):
            return ("fixture@example.invalid", True, False)

    monkeypatch.setattr(main, "course_read_cursor", lambda: nullcontext(AccountCursor()))
    client = TestClient(main.app)
    for _ in range(20):
        now = int(time.time())
        claims = {"sub": "00000000-0000-0000-0000-000000000001", "role": "authenticated",
                  "iss": project + "/auth/v1", "aud": "authenticated", "iat": now, "exp": now + 60}
        signed = jwt.encode(claims, private, algorithm="ES256", headers={"kid": "test"})
        response = client.post("/api/v1/auth/session", headers={"Authorization": "Bearer " + signed})
        assert response.status_code == 200
        assert response.json() == {"portal": "student"}

    other_key = ec.generate_private_key(ec.SECP256R1())
    invalid = jwt.encode(claims, other_key, algorithm="ES256", headers={"kid": "test"})
    response = client.post("/api/v1/auth/session", headers={"Authorization": "Bearer " + invalid})
    assert response.status_code == 401
    assert signed not in caplog.text and invalid not in caplog.text
