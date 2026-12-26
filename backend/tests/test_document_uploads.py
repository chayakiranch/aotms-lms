from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from zipfile import ZipFile

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import lesson_videos


def test_private_pdf_upload(tmp_path, monkeypatch):
    monkeypatch.setenv("MEDIA_STORAGE", "local")
    monkeypatch.setenv("LESSON_VIDEO_DIR", str(tmp_path))
    app = FastAPI()
    lesson_videos.register_lesson_videos(app, lambda: {}, lambda: {}, lambda _: {}, lambda _: True, lambda _: None)
    client = TestClient(app)
    endpoint = "/api/v1/private-video/documents/uploads"
    response = client.post(endpoint, content=b"%PDF-1.7\nfixture", headers={"content-type": "application/pdf"})
    assert response.status_code == 201
    assert lesson_videos.document_file(response.json()["id"]).read_bytes().startswith(b"%PDF-")
    assert client.post(endpoint, content=b"invalid", headers={"content-type": "application/pdf"}).status_code == 422
    assert client.post(endpoint, content=b"invalid", headers={"content-type": "text/plain"}).status_code == 415


def test_powerpoint_conversion(monkeypatch):
    deck = BytesIO()
    with ZipFile(deck, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("ppt/presentation.xml", "<presentation/>")

    def convert(args, **kwargs):
        source = Path(args[-1])
        source.with_suffix(".pdf").write_bytes(b"%PDF-1.7\nslides")
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(lesson_videos.subprocess, "run", convert)
    assert lesson_videos.prepare_document(deck.getvalue(), "pptx").startswith(b"%PDF-")
    with pytest.raises(HTTPException):
        lesson_videos.prepare_document(b"not a presentation", "pptx")
