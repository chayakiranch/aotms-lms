from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
import pytest

import cloudflare_stream as stream
import lesson_videos as videos
from media_storage import RemoteAsset


def test_r2_upload_and_authorized_redirect(monkeypatch):
    objects = {}
    monkeypatch.setenv("MEDIA_STORAGE", "r2")
    monkeypatch.setattr(videos, "private_exists", lambda key: key in objects)
    monkeypatch.setattr(videos, "lookup_media_key", lambda _: None)
    monkeypatch.setattr(videos, "put_private_file", lambda path, key, mime: objects.update({key: path.read_bytes()}))
    monkeypatch.setattr(videos, "signed_read", lambda asset, method="GET": "https://r2.example/" + asset.key)
    lesson = {"id": "intro", "type": "video"}
    version = {"curriculum": [{"lessons": [lesson]}]}

    def user(request: Request):
        return {"id": request.headers.get("authorization", "").removeprefix("Bearer ")}

    def admin(request: Request):
        if request.headers.get("authorization") != "Bearer admin":
            raise HTTPException(403)
        return {"id": "admin"}

    def learning(course, uid):
        return version, uid == "student", None

    app = FastAPI()
    videos.register_lesson_videos(app, user, admin, lambda _: {}, lambda _: False, learning)
    client = TestClient(app)
    content = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 30
    result = client.post("/api/v1/private-video/uploads", content=content,
                         headers={"authorization": "Bearer admin", "content-type": "video/mp4"})
    assert result.status_code == 201
    lesson["privateVideoId"] = result.json()["id"]
    assert objects["videos/" + lesson["privateVideoId"] + ".mp4"] == content
    assert isinstance(videos.video_file(lesson["privateVideoId"])[0], RemoteAsset)
    assert client.post("/api/v1/private-video/courses/c/lessons/intro",
                       headers={"authorization": "visitor"}).status_code == 403
    path = "/api/v1/private-video/courses/c/lessons/intro"
    assert client.post(path, headers={"authorization": "Bearer student"}).status_code == 200
    response = client.get(path, follow_redirects=False)
    assert response.status_code == 307
    assert response.headers["location"].endswith(lesson["privateVideoId"] + ".mp4")


def test_stream_requires_private_ready_video(monkeypatch):
    uid = "a" * 32
    monkeypatch.setattr(stream, "stream_request", lambda *_: {"requireSignedURLs": False, "readyToStream": True})
    with pytest.raises(HTTPException):
        stream.require_ready_stream(uid)
    monkeypatch.setattr(stream, "stream_request", lambda *_: {"requireSignedURLs": True, "readyToStream": False})
    with pytest.raises(HTTPException):
        stream.require_ready_stream(uid)
    with pytest.raises(HTTPException):
        stream.require_ready_stream("../other")


def test_stream_playback_requires_enrollment(monkeypatch):
    uid = "a" * 32
    version = {"curriculum": [{"lessons": [{"id": "intro", "streamVideoId": uid}]}]}
    monkeypatch.setattr(videos, "stream_player_url", lambda value: "https://example.com/" + value)

    def user(request: Request):
        return {"id": request.headers.get("authorization", "")}

    app = FastAPI()
    videos.register_lesson_videos(app, user, lambda: {}, lambda _: {}, lambda _: False,
                                 lambda _, uid: (version, uid == "student", None))
    client = TestClient(app)
    path = "/api/v1/private-video/courses/c/lessons/intro/stream"
    assert client.post(path, headers={"authorization": "visitor"}).status_code == 403
    assert client.post(path, headers={"authorization": "student"}).json()["url"].endswith(uid)
