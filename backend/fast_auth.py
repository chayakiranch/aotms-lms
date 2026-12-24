"""Verify Supabase asymmetric access tokens using the project's public keys.

Unsupported signing schemes and unavailable key discovery use the existing
remote verifier. Account status is always checked separately by the caller.
"""
import json
import logging
from threading import Lock, Thread
from time import monotonic, sleep
from urllib.request import urlopen

import jwt

_lock = Lock()
_keys = {}
_project = ""
_expires = 0.0
_last_fetch = 0.0
_activation_wait = 2.0
_logger = logging.getLogger(__name__)


def signing_keys(project_url, kid=None):
    global _keys, _project, _expires, _last_fetch
    with _lock:
        now = monotonic()
        if _project == project_url and now < _expires:
            if kid is None or kid in _keys or now - _last_fetch < 30:
                return dict(_keys)
        try:
            with urlopen(project_url + "/auth/v1/.well-known/jwks.json", timeout=5) as response:
                payload = json.load(response)
            keys = {}
            for item in payload.get("keys", []):
                if (item.get("kty") == "EC" and item.get("crv") == "P-256"
                        and item.get("alg") == "ES256" and item.get("kid")
                        and item.get("use", "sig") == "sig"):
                    keys[item["kid"]] = jwt.PyJWK.from_dict(item).key
            _keys, _project = keys, project_url
            _last_fetch, _expires = now, now + 300
        except (OSError, ValueError, TypeError, jwt.PyJWTError):
            # Never trust stale keys when discovery fails.
            return {}
        return dict(_keys)


def warm_signing_keys(project_url):
    Thread(target=signing_keys, args=(project_url,), daemon=True).start()


def verified_claims(token, project_url):
    """Return verified claims, or None when remote verification is needed.

    Invalid supported tokens raise InvalidTokenError and must be rejected.
    """
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        raise jwt.InvalidTokenError("Invalid token header") from None
    if header.get("alg") != "ES256" or not isinstance(header.get("kid"), str):
        return None
    key = signing_keys(project_url, header["kid"]).get(header["kid"])
    if key is None:
        return None
    # FIX: QA-006 — freshly issued tokens can arrive before the local clock
    # reaches iat. Wait briefly and repeat full verification with zero leeway.
    deadline = monotonic() + _activation_wait
    waited = False
    while True:
        try:
            claims = jwt.decode(token, key, algorithms=["ES256"],
                                audience="authenticated", issuer=project_url + "/auth/v1",
                                options={"require": ["exp", "iat", "sub", "iss", "aud"]})
            break
        except jwt.ImmatureSignatureError:
            remaining = deadline - monotonic()
            if remaining <= 0:
                raise
            waited = True
            sleep(min(0.1, remaining))
    if waited:
        _logger.info("auth_token_activation_wait completed")
    if claims.get("role") != "authenticated":
        raise jwt.InvalidTokenError("Invalid role")
    return claims
