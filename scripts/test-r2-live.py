"""Explicit live R2 smoke test. Creates and removes only its own test objects."""
import io
import os
import re
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request as URLRequest, urlopen

from dotenv import load_dotenv
from PIL import Image
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
load_dotenv(root / "backend" / ".env")
from admin_authoring import store_cover
from lesson_videos import register_lesson_videos
from media_storage import private_bucket, r2_client, r2_enabled, setting, signed_read, RemoteAsset


def main():
    if not r2_enabled():
        raise RuntimeError("MEDIA_STORAGE must be r2.")
    client = r2_client()
    cleanup = []
    public_ok = False
    lesson = {"id": "intro", "type": "video"}

    def user(request: Request):
        return {"id": request.headers.get("authorization", "").removeprefix("Bearer ")}

    def admin(request: Request):
        if request.headers.get("authorization") != "admin":
            raise HTTPException(403)
        return {"id": "admin"}

    app = FastAPI()
    register_lesson_videos(app, user, admin, lambda _: {}, lambda _: False,
                           lambda _, uid: ({"curriculum": [{"lessons": [lesson]}]}, uid == "student", None))
    http = TestClient(app)
    try:
        image = io.BytesIO()
        Image.new("RGB", (960, 540), "navy").save(image, "PNG")
        url = store_cover(image.getvalue())
        key = urlsplit(url).path.lstrip("/")
        cleanup.append((setting("R2_PUBLIC_BUCKET"), key))
        try:
            with urlopen(URLRequest(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as response:
                assert response.status == 200 and response.read(3) == b"\xff\xd8\xff"
            public_ok = True
            print("Public image upload and delivery: PASS")
        except HTTPError as error:
            print("Public image upload: PASS; public delivery: HTTP", error.code)
            print("Public response server:", error.headers.get("Server", "unknown"),
                  "Cloudflare response:", bool(error.headers.get("CF-Ray")))
            codes = re.findall(rb"(?i)error(?:\s+code)?[\s:<]+(\d{4})", error.read(8192))
            if codes:
                print("Cloudflare error code:", codes[0].decode())

        headers = {"authorization": "admin", "content-type": "application/pdf"}
        response = http.post("/api/v1/private-video/documents/uploads", content=b"%PDF-1.7\nR2 test", headers=headers)
        assert response.status_code == 201
        key = "documents/" + response.json()["id"] + ".pdf"
        cleanup.append((private_bucket(), key))
        with urlopen(signed_read(RemoteAsset(key)), timeout=20) as response:
            assert response.read().startswith(b"%PDF-")
        print("Private PDF upload and signed read: PASS")

        video = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 30
        response = http.post("/api/v1/private-video/uploads", content=video,
                             headers={"authorization": "admin", "content-type": "video/mp4"})
        assert response.status_code == 201
        lesson["privateVideoId"] = response.json()["id"]
        key = "videos/" + lesson["privateVideoId"] + ".mp4"
        cleanup.append((private_bucket(), key))
        path = "/api/v1/private-video/courses/test/lessons/intro"
        assert http.post(path, headers={"authorization": "visitor"}).status_code == 403
        assert http.post(path, headers={"authorization": "Bearer student"}).status_code == 200
        response = http.get(path, follow_redirects=False)
        assert response.status_code == 307
        with urlopen(response.headers["location"], timeout=20) as remote:
            assert remote.read() == video
        print("Private video upload, enrollment check and signed read: PASS")
        if not public_ok:
            raise RuntimeError("Public delivery failed")
    finally:
        for bucket, key in cleanup:
            try:
                client.delete_object(Bucket=bucket, Key=key)
            except Exception:
                print("Cleanup failed for a test object; inspect the bucket.")


if __name__ == "__main__":
    try:
        main()
    except HTTPError as error:
        print("Live R2 HTTP request failed:", error.code)
        sys.exit(1)
    except Exception as error:
        print("Live R2 test failed:", type(error).__name__)
        sys.exit(1)
