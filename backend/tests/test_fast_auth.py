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
