"""Verify two-student course workflows in an isolated Supabase transaction."""
import json
import os
from contextlib import contextmanager
from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient


@pytest.mark.skipif(os.getenv("AOTMS_TEST_LIVE_SECTION5") != "1", reason="Requires Supabase")
def test_course_community_and_progress(monkeypatch):
    import main
    import courses
    import course_community
    from database import open_connection

    connection = open_connection(os.getenv("COURSE_DATABASE_URL") or os.environ["RECOVERY_DATABASE_URL"],
                                 os.getenv("COURSE_DB_CA_FILE") or os.getenv("RECOVERY_DB_CA_FILE"))
    course = "section-five-" + uuid4().hex
    identities = {role: str(uuid4()) for role in ("first", "second", "admin")}

    @contextmanager
    def isolated_cursor():
        yield connection.cursor()

    def current_user(request: Request):
        role = request.headers.get("x-test-role")
        if role not in identities:
            raise HTTPException(401)
        return {"id": identities[role]}

    def is_admin(user):
        return user["id"] == identities["admin"]

    def require_admin(request: Request):
        user = current_user(request)
        if not is_admin(user):
            raise HTTPException(403)
        return user

    try:
        cursor = connection.cursor()
        for user_id in identities.values():
            cursor.execute("insert into auth.users (id,email) values (%s::uuid,%s)",
                           (user_id, user_id + "@example.invalid"))
        version = json.dumps(courses.publication_data({
            "title": "Section 5 test", "intro": "Integration test course", "access": "free", "enrollment": "open",
            "curriculum": [{"id": "module", "title": "Module", "lessons": [
                {"id": "reading", "title": "Reading", "type": "article"}
            ]}]
        }))
        cursor.execute("""insert into lms.courses (id,draft,published,published_at,ever_published)
                          values (%s,%s::jsonb,%s::jsonb,now(),true)""", (course, version, version))
        monkeypatch.setattr(courses, "course_cursor", isolated_cursor)
        monkeypatch.setattr(course_community, "course_cursor", isolated_cursor)
        app = FastAPI()
        invalidate = courses.register_course_routes(app, current_user, require_admin)
        course_community.register_course_community(app, current_user, require_admin, is_admin, invalidate)
        base = "/api/v1/courses/" + course
        community = base + "/community"
        note = "/api/v1/me/courses/" + course + "/lessons/reading/note"
        announcement = "/api/v1/admin/courses/" + course + "/community/announcements"
        first, second, admin = ({"x-test-role": role} for role in identities)

        with TestClient(app) as client:
            assert client.get(note).status_code == 401
            assert client.get(note, headers=first).status_code == 403
            for student in (first, second):
                assert client.post(base + "/enroll", headers=student).status_code == 200
            assert client.put(note, headers=first, json={"body": "Saved note"}).status_code == 200
            assert client.get(note, headers=first).json() == {"body": "Saved note"}
            assert client.get(note, headers=second).json() == {"body": None}
            for rating in (3, 5):
                assert client.put(community + "/review", headers=first,
                                  json={"rating": rating, "body": f"Review {rating}"}).status_code == 200
            payload = {"title": "Update", "body": "New announcement"}
            assert client.post(announcement, headers=first, json=payload).status_code == 403
            assert client.post(announcement, headers=admin, json=payload).status_code == 201
            summary = client.get(community, headers=first).json()
            assert summary["ownReview"] == {"rating": 5, "body": "Review 5"}
            assert summary["ratingSummary"]["count"] == 1
            assert summary["announcements"][0]["title"] == "Update"
            questions = community + "/questions"
            assert client.post(questions, headers=first,
                               json={"question": "A question", "lessonId": "reading"}).status_code == 201
            cursor.execute("select id from lms.course_questions where course_id=%s", (course,))
            thread = questions + "/" + str(cursor.fetchone()[0])
            assert client.post(thread + "/replies", headers=second, json={"answer": "A reply"}).status_code == 201
            assert client.get(thread, headers=first).json()["replies"][0]["body"] == "A reply"
            for _ in range(2):
                assert client.put(thread + "/vote", headers=second, json={"helpful": True}).json()["votes"] == 1
            assert client.put(thread + "/vote", headers=second, json={"helpful": False}).json()["votes"] == 0
            public = client.get(base).json()
            assert (public["learnerCount"], public["reviewCount"], public["averageRating"]) == (2, 1, 5)
            progress = "/api/v1/me/courses/" + course + "/progress"
            assert client.put(progress, headers=first, json={"lessonId": "reading", "done": True}).status_code == 200
            courses_for_student = client.get("/api/v1/me/courses", headers=first).json()
            assert courses_for_student[0]["progress"]["lessons"]["reading"]["done"] is True
            assert client.get(base + "/learning", headers=second).json()["progress"]["lessons"] == {}
    finally:
        connection.rollback()
        connection.close()
