"""Opt-in PostgreSQL read-only checks against a dedicated test database."""
import os
from contextlib import contextmanager
from urllib.parse import unquote, urlsplit
from uuid import UUID

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from database import database_cursor
from student_dashboard import register_student_dashboard


def test_dashboard_queries_against_isolated_database():
    url = os.environ.get("LMS_DASHBOARD_TEST_DATABASE_URL")
    user_id = os.environ.get("LMS_DASHBOARD_TEST_USER_ID")
    if not url or not user_id:
        pytest.skip("Dedicated dashboard test database and user are not configured")
    parsed = urlsplit(url)
    if parsed.scheme not in ("postgres", "postgresql") or not unquote(parsed.path.lstrip("/")).endswith("_test"):
        pytest.fail("Dashboard integration tests require a database name ending in _test")
    user_id = str(UUID(user_id))

    @contextmanager
    def read_only_cursor():
        with database_cursor(url, os.environ.get("LMS_DASHBOARD_TEST_CA_FILE")) as cursor:
            cursor.execute("set transaction read only")
            yield cursor

    app = FastAPI()
    register_student_dashboard(app, lambda: {"id": user_id}, read_only_cursor)
    with TestClient(app) as client:
        for endpoint, field in (
            ("courses", None),
            ("activity?period=week&today=2026-12-21", "totalMinutes"),
            ("goals?today=2026-12-21", "goals"),
            ("certificates", "achievements"),
        ):
            response = client.get("/api/v1/me/dashboard/" + endpoint)
            assert response.status_code == 200
            body = response.json()
            assert isinstance(body, list) if field is None else field in body
