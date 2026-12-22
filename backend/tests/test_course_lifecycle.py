from contextlib import contextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.testclient import TestClient

import courses


def test_draft_deletion_and_archive(monkeypatch):
    now = datetime.now(timezone.utc)
    version = {"title": "Course"}
    rows = {
        "new": ("new", version, None, 1, now, None, None, False),
        "used": ("used", version, None, 1, now, None, None, False),
        "live": ("live", version, version, 1, now, now, None, True),
        "archived-used": ("archived-used", version, None, 1, now, None, now, True),
    }

    class Cursor:
        def execute(self, query, args=()):
            if "set_config" in query:
                return
            if "for update" in query:
                self.result = rows.get(args[0])
            elif "select exists" in query:
                self.result = (args[0] in {"used", "archived-used"},)
            elif "to_regclass" in query:
                self.result = (False,)
            elif query.startswith("delete"):
                del rows[args[0]]
            elif "archived_at = now()" in query:
                course_id, revision = args
                row = rows.get(course_id)
                self.result = None
                if row and row[3] == revision and row[6] is None:
                    self.result = rows[course_id] = (
                        course_id, row[1], None, revision + 1, now, None, now, row[7]
                    )
            else:
                raise AssertionError(query)

        def fetchone(self):
            return self.result

    @contextmanager
    def database():
        yield Cursor()

    monkeypatch.setattr(courses, "course_cursor", database)
    app = FastAPI()
    courses.register_course_routes(app, lambda: {}, lambda: {})
    client = TestClient(app)
    base = "/api/v1/admin/courses/"

    def delete(course_id, revision=1):
        return client.request("DELETE", base + course_id, json={"revision": revision})

    assert delete("live").status_code == 409
    assert delete("used").status_code == 409
    assert delete("new", 2).status_code == 409
    assert delete("new").json() == {"deleted": True}
    assert delete("new").status_code == 404
    archived = client.post(base + "live/archive", json={"revision": 1}).json()
    assert archived["status"] == "archived"
    assert archived["published"] is None
    assert archived["draft"] == version
    assert delete("live", 2).status_code == 409
    assert archived["canDeleteArchived"] is True
    assert client.request("DELETE", base + "archived-used/archived", json={"revision": 1}).status_code == 409
    assert client.request("DELETE", base + "live/archived", json={"revision": 1}).status_code == 409
    assert client.request("DELETE", base + "live/archived", json={"revision": 2}).json() == {"deleted": True}
