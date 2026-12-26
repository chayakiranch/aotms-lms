"""Isolated support test application. Never imports the production app or its environment."""
import os
import sys
from contextlib import contextmanager
from pathlib import Path
from threading import Lock

from fastapi import FastAPI, Header, HTTPException
from pg8000 import dbapi

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from support_center import register_support_center

USERS = {
    "student": "00000000-0000-0000-0000-000000000001",
    "admin": "00000000-0000-0000-0000-000000000002",
    "other": "00000000-0000-0000-0000-000000000003",
}
database_lock = Lock()


@contextmanager
def test_cursor():
    port = int(os.environ["SUPPORT_TEST_PG_PORT"])
    # PGlite multiplexes one PostgreSQL instance, so serialize complete transactions.
    with database_lock:
        connection = dbapi.connect(user="postgres", database="postgres", host="127.0.0.1",
                                   port=port, ssl_context=False, timeout=5)
        try:
            cursor = connection.cursor()
            cursor.execute("select marker from public.aotms_support_test_guard")
            if cursor.fetchone()[0] != "isolated-support-test-v1":
                raise RuntimeError("Refusing to use an unverified test database")
            yield cursor
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()


def test_user(authorization: str = Header(default="")):
    role = authorization.removeprefix("Bearer fixture-") if authorization.startswith("Bearer fixture-") else ""
    if role not in USERS:
        raise HTTPException(401, "Test session required.")
    return {"id": USERS[role]}


app = FastAPI()
register_support_center(app, test_user, lambda user: user["id"] == USERS["admin"], test_cursor)


@app.get("/health")
def health():
    with test_cursor() as cursor:
        cursor.execute("select 1")
    return {"status": "isolated-support-test-v1"}
