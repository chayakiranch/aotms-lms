import json

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from courses import lesson_content, publication_data
from lesson_videos import VIDEO_LIMIT, register_lesson_videos


def test_private_upload_and_playback(tmp_path, monkeypatch):
    monkeypatch.setenv("MEDIA_STORAGE", "local")
    monkeypatch.setenv("LESSON_VIDEO_DIR", str(tmp_path))
    monkeypatch.setenv("APP_ENV", "development")
    lesson = {"id": "intro", "title": "Intro", "type": "video", "minutes": 1, "sample": True}
    version = {"title": "Video test", "intro": "Video test course", "price": 0, "access": "free",
               "enrollment": "open", "curriculum": [{"id": "first", "title": "First", "lessons": [lesson]}]}
    active_students = {"student"}

    def verify(token):
        if token not in {"admin", "student", "visitor"}:
            raise HTTPException(401)
        return {"id": token}

    def user(request: Request):
        return verify(request.headers.get("authorization", "").removeprefix("Bearer "))

    def is_admin(account):
        return account["id"] == "admin"

    def admin(request: Request):
        if not is_admin(user(request)):
            raise HTTPException(403)

    def learning(course_id, user_id):
        if course_id != "video-test":
            raise HTTPException(404)
        return version, user_id in active_students, None

    app = FastAPI()
    register_lesson_videos(app, user, admin, verify, is_admin, learning)
    client = TestClient(app)
    prefix = "/api/v1/private-video"
    upload = prefix + "/uploads"
    video = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 30
    admin_headers = {"Authorization": "Bearer admin"}
    student_headers = {"Authorization": "Bearer student"}
    visitor_headers = {"Authorization": "Bearer visitor"}
    headers = {**admin_headers, "Content-Type": "video/mp4"}

    assert client.post(upload, content=video, headers={**headers, **student_headers}).status_code == 403
    assert client.post(upload, content=b"unrecognized data", headers=headers).status_code == 422
    assert client.post(upload, content=video, headers={**headers, "Content-Length": str(VIDEO_LIMIT + 1)}).status_code == 413
    assert list(tmp_path.iterdir()) == []
    saved = client.post(upload, content=video, headers=headers)
    assert saved.status_code == 201
    asset = saved.json()["id"]
    assert (tmp_path / (asset + ".mp4")).read_bytes() == video

    preview = f"{prefix}/preview/{asset}"
    assert client.post(preview, headers=student_headers).status_code == 403
    assert client.post(preview, headers=admin_headers).status_code == 200
    assert client.get(preview).content == video

    lesson["privateVideoId"] = asset
    version = publication_data(json.loads(json.dumps(version)))
    lesson = version["curriculum"][0]["lessons"][0]
    assert "privateVideoId" not in lesson_content(lesson)
    assert lesson_content(lesson, enrolled=True)["privateVideoId"] == asset
    play = prefix + "/courses/video-test/lessons/intro"
    assert client.post(play, headers=visitor_headers).status_code == 403
    assert TestClient(app).get(play).status_code == 401
    assert client.post(play, headers=student_headers).json() == {"url": play}
    part = client.get(play, headers={"Range": "bytes=4-11"})
    assert part.status_code == 206 and part.content == video[4:12]
    assert part.headers["content-range"] == f"bytes 4-11/{len(video)}"
    assert client.head(play).headers["accept-ranges"] == "bytes"
    assert client.get(preview).status_code == 403
    active_students.clear()
    assert client.get(play, headers={"Range": "bytes=8-12"}).status_code == 403
    (tmp_path / (asset + ".mp4")).unlink()
    with pytest.raises(HTTPException) as missing:
        publication_data(version)
    assert missing.value.status_code == 422
