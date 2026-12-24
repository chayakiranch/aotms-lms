from contextlib import contextmanager

from fastapi import FastAPI
from fastapi.testclient import TestClient

import platform_settings


def test_landing_course_selection(monkeypatch):
    saved = {"featured": [], "explore": []}

    class Cursor:
        def execute(self, query, args):
            self.ids = [cid for cid in args if cid in {"python", "html", "sql"}]

        def fetchall(self):
            return [(cid,) for cid in self.ids]

    @contextmanager
    def cursor():
        yield Cursor()

    def save_section(_cursor, _admin, key, value, *_args):
        saved.update(value)
        return {key: value}

    monkeypatch.setattr(platform_settings, "_save_section", save_section)
    monkeypatch.setattr(platform_settings, "read_platform_settings", lambda _: {"landingCourses": saved})
    app = FastAPI()
    platform_settings.register_platform_settings(app, lambda: {"id": "admin"}, cursor)
    client = TestClient(app)
    url = "/api/v1/admin/settings/landing-courses"

    selection = {"featured": ["sql", None, "python"], "explore": ["html", None, None]}
    assert client.put(url, json=selection).json() == selection
    assert client.get("/api/v1/platform/landing-courses").json() == selection
    assert client.put(url, json={"featured": ["python"], "explore": ["python"]}).status_code == 422
    assert client.put(url, json={"featured": ["unpublished"]}).status_code == 422
    assert client.put(url, json={"featured": ["python"] * 4}).status_code == 422
