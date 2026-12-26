"""Server-side Cloudflare Stream integration for protected lesson videos."""
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from fastapi import HTTPException


def stream_enabled():
    return os.getenv("STREAM_ENABLED", "false").strip().lower() == "true"


def stream_uid(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-fA-F0-9]{32}", value):
        raise HTTPException(422, "Invalid Stream video ID.")
    return value.lower()


def stream_config():
    account = os.getenv("CLOUDFLARE_ACCOUNT_ID", "").strip()
    token = os.getenv("CLOUDFLARE_STREAM_API_TOKEN", "").strip()
    customer = os.getenv("STREAM_CUSTOMER_CODE", "").strip()
    if not stream_enabled() or not re.fullmatch(r"[a-fA-F0-9]{32}", account) or not token or not re.fullmatch(r"[a-zA-Z0-9]+", customer):
        raise HTTPException(503, "Cloudflare Stream is not configured.")
    return account, token, customer


def stream_request(path, payload=None, method="GET"):
    account, token, _ = stream_config()
    request = Request(f"https://api.cloudflare.com/client/v4/accounts/{account}/stream/{path}",
        data=json.dumps(payload).encode() if payload is not None else None, method=method,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=20) as response:
            result = json.load(response)
        if not result.get("success") or not isinstance(result.get("result"), dict):
            raise ValueError()
        return result["result"]
    except (HTTPError, URLError, OSError, ValueError):
        raise HTTPException(503, "Cloudflare Stream is unavailable. Try again later.") from None


def create_stream_upload():
    result = stream_request("direct_upload", {"maxDurationSeconds": 3600, "requireSignedURLs": True}, "POST")
    uid = stream_uid(result.get("uid"))
    url = result.get("uploadURL", "")
    if not re.fullmatch(r"https://[a-zA-Z0-9.-]+(?:/[^\s]*)?", url):
        raise HTTPException(503, "Cloudflare returned an invalid upload URL.")
    return {"id": uid, "uploadURL": url}


def require_ready_stream(value):
    uid = stream_uid(value)
    details = stream_request(uid)
    if not details.get("requireSignedURLs"):
        raise HTTPException(422, "The Stream video must require signed playback.")
    if not details.get("readyToStream"):
        raise HTTPException(422, "The Stream video is still processing or failed. Try again after processing.")
    return uid


def stream_player_url(value):
    uid = require_ready_stream(value)
    token = stream_request(f"{uid}/token", method="POST").get("token", "")
    if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_.-]+", token):
        raise HTTPException(503, "Cloudflare could not authorize playback.")
    _, _, customer = stream_config()
    return f"https://customer-{customer}.cloudflarestream.com/{token}/iframe"
