from uuid import UUID

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import lesson_videos as videos
from media_names import media_key


ASSET = "12345678-1234-4234-8234-123456789abc"


def test_readable_keys_are_safe_and_unique():
    assert media_key("videos", "python-lab", "01 / Reading CSV!", ASSET, ".mp4") == (
        "videos/python-lab/01-reading-csv-" + ASSET + ".mp4")
    assert media_key("images", "python-lab", "Course cover", ASSET, ".jpg").startswith(
        "courses/python-lab/images/course-cover-")
    with pytest.raises(HTTPException):
        media_key("videos", "../other", "title", ASSET, ".mp4")


def test_named_private_upload_and_lookup(monkeypatch):
    objects, keys = {}, {}
    monkeypatch.setenv("MEDIA_STORAGE", "r2")
    monkeypatch.setattr(videos, "put_private_file", lambda path, key, mime: objects.update({key: path.read_bytes()}))
    monkeypatch.setattr(videos, "save_media_key", lambda asset, key: keys.update({asset: key}))
    monkeypatch.setattr(videos, "lookup_media_key", keys.get)
    monkeypatch.setattr(videos, "private_exists", lambda key: key in objects)
    app = FastAPI()
    videos.register_lesson_videos(app, lambda: {}, lambda: {}, lambda _: {}, lambda _: True, lambda *_: None)
    client = TestClient(app)
    result = client.post("/api/v1/private-video/documents/uploads?course=python-lab&name=Practice+workbook",
                         content=b"%PDF-1.7\nexample", headers={"content-type": "application/pdf"})
    assert result.status_code == 201
    asset = result.json()["id"]
    UUID(asset)
    assert keys[asset] == f"documents/python-lab/practice-workbook-{asset}.pdf"
    assert videos.document_file(asset).key == keys[asset]
