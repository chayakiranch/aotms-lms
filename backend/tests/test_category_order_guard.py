from contextlib import contextmanager
from uuid import uuid4
import json

from fastapi import FastAPI
from fastapi.testclient import TestClient

import admin_authoring


def test_reorder_rejects_stale_expected_order_before_writing():
    first, second = str(uuid4()), str(uuid4())
    queries = []

    class Cursor:
        def execute(self, query, args=()):
            queries.append(" ".join(query.lower().split()))

        def fetchall(self):
            return [(first,), (second,)]

    @contextmanager
    def cursor():
        yield Cursor()

    app = FastAPI()
    admin_authoring.register_admin_authoring(app, lambda: {"id": str(uuid4())}, cursor)
    response = TestClient(app).put(
        "/api/v1/admin/authoring/categories/reorder/all",
        json={"ids": [second, first], "expectedIds": [second, first]},
    )
    assert response.status_code == 409
    assert not any(query.startswith(("update ", "insert ", "delete ")) for query in queries)


def test_reorder_and_undo_with_isolated_category_state():
    original = [str(uuid4()), str(uuid4()), str(uuid4())]
    state = list(original)

    class Cursor:
        def execute(self, query, args=()):
            if "update lms.course_categories c set position" in " ".join(query.lower().split()):
                state[:] = json.loads(args[0])

        def fetchall(self):
            return [(item,) for item in state]

    @contextmanager
    def cursor():
        yield Cursor()

    app = FastAPI()
    admin_authoring.register_admin_authoring(app, lambda: {"id": str(uuid4())}, cursor)
    client = TestClient(app)
    url = "/api/v1/admin/authoring/categories/reorder/all"
    moved = list(reversed(original))
    assert client.put(url, json={"ids": moved, "expectedIds": original}).status_code == 200
    assert state == moved
    assert client.put(url, json={"ids": original, "expectedIds": original}).status_code == 409
    assert state == moved
    assert client.put(url, json={"ids": original, "expectedIds": moved}).status_code == 200
    assert state == original
