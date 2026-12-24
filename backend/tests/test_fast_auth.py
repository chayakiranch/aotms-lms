import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec

import fast_auth


@pytest.fixture
def signing_key(monkeypatch):
    private = ec.generate_private_key(ec.SECP256R1())
    monkeypatch.setattr(fast_auth, "signing_keys", lambda *_: {"test": private.public_key()})
    return private


def token(key, **changes):
    claims = {"sub": "00000000-0000-0000-0000-000000000001", "role": "authenticated",
              "iss": "https://example.supabase.co/auth/v1", "aud": "authenticated",
              "iat": int(time.time()), "exp": int(time.time()) + 60}
    claims.update(changes)
    return jwt.encode(claims, key, algorithm="ES256", headers={"kid": "test"})


def test_valid_signature(signing_key):
    assert fast_auth.verified_claims(token(signing_key), "https://example.supabase.co")["role"] == "authenticated"


@pytest.mark.parametrize("changes", [
    {"exp": 1}, {"aud": "other"}, {"iss": "https://other.supabase.co/auth/v1"},
    {"role": "service_role"},
])
def test_reject_invalid_claims(signing_key, changes):
    with pytest.raises(jwt.InvalidTokenError):
        fast_auth.verified_claims(token(signing_key, **changes), "https://example.supabase.co")


def test_reject_wrong_signature(signing_key):
    other = ec.generate_private_key(ec.SECP256R1())
    with pytest.raises(jwt.InvalidTokenError):
        fast_auth.verified_claims(token(other), "https://example.supabase.co")


def test_legacy_algorithm_uses_remote_fallback(signing_key):
    legacy = jwt.encode({"sub": "test"}, "a" * 32, algorithm="HS256")
    assert fast_auth.verified_claims(legacy, "https://example.supabase.co") is None


def test_fresh_token_waits_until_issued(signing_key):
    # FIX: QA-006 — a valid token must still pass strict time checks after issuance.
    issued = int(time.time()) + 1
    claims = fast_auth.verified_claims(token(signing_key, iat=issued), "https://example.supabase.co")
    assert claims["iat"] == issued


def test_future_token_still_rejected_after_bounded_wait(signing_key, monkeypatch):
    # FIX: QA-006 — the activation wait never accepts a future token early.
    monkeypatch.setattr(fast_auth, "_activation_wait", 0.05)
    with pytest.raises(jwt.ImmatureSignatureError):
        fast_auth.verified_claims(token(signing_key, iat=int(time.time()) + 30),
                                 "https://example.supabase.co")


def test_future_token_with_wrong_signature_rejected(signing_key):
    # FIX: QA-006 — a future iat cannot bypass signature verification.
    other = ec.generate_private_key(ec.SECP256R1())
    with pytest.raises(jwt.InvalidSignatureError):
        fast_auth.verified_claims(token(other, iat=int(time.time()) + 30),
                                 "https://example.supabase.co")
