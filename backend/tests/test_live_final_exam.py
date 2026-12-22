"""Exercise a single isolated exam with a transaction that always rolls back."""
import json
import os
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


@pytest.mark.skipif(os.getenv("AOTMS_TEST_LIVE_EXAMS") != "1", reason="Requires Supabase")
def test_final_exam_lifecycle(monkeypatch):
    import courses
    import main
    from database import open_connection

    connection = open_connection(os.getenv("COURSE_DATABASE_URL") or os.environ["RECOVERY_DATABASE_URL"],
                                 os.getenv("COURSE_DB_CA_FILE") or os.getenv("RECOVERY_DB_CA_FILE"))
    student = str(uuid4())
    course = "exam-test-" + uuid4().hex

    @contextmanager
    def isolated_cursor():
        yield connection.cursor()

    try:
        cursor = connection.cursor()
        cursor.execute("select to_regclass('lms.assessment_attempts')")
        if cursor.fetchone()[0] is None:
            migration = Path(__file__).resolve().parents[1] / "migrations/014_assessment_attempts.sql"
            for statement in migration.read_text().split(";"):
                if statement.strip().lower() not in ("begin", "commit", ""):
                    cursor.execute(statement)
        cursor.execute("insert into auth.users (id,email) values (%s::uuid,%s)",
                       (student, student + "@example.invalid"))
        version = courses.publication_data({
            "title": "Exam test", "intro": "Isolated exam", "access": "free", "enrollment": "open",
            "completion": {"certificate": True},
            "curriculum": [{"id": "module", "title": "Exam module", "lessons": [{
                "id": "final", "title": "Final exam", "type": "exam",
                "assessment": {"minutes": 5, "attempts": 3, "questions": [
                    {"text": "Two plus two?", "choices": ["Four", "Five"], "correct": 0}
                ]}
            }]}]
        })
        document = json.dumps(version)
        cursor.execute("""insert into lms.courses (id,draft,published,published_at,ever_published)
                          values (%s,%s::jsonb,%s::jsonb,now(),true)""", (course, document, document))
        monkeypatch.setattr(courses, "course_cursor", isolated_cursor)
        app = FastAPI()
        from fastapi.staticfiles import StaticFiles

        courses.register_course_routes(app, lambda: {"id": student}, lambda: None)
        frontend = Path(__file__).resolve().parents[2] / "frontend"
        for directory in ("student", "shared"):
            app.mount("/" + directory, StaticFiles(directory=frontend / directory))

        def certificate_count():
            cursor.execute("select count(*) from lms.issued_certificates where course_id=%s", (course,))
            return cursor.fetchone()[0]

        base = f"/api/v1/courses/{course}"
        exam = base + "/lessons/final/exam"
        with TestClient(app) as client:
            assert client.post(exam).status_code == 403
            assert client.post(base + "/enroll").status_code == 200
            if os.getenv("AOTMS_TEST_EXAM_BROWSER") == "1":
                first = check_browser_refresh(client, course, exam, student)
            else:
                first_response = client.post(exam)
                assert first_response.status_code == 200, first_response.text
                first = first_response.json()["attempt"]
            assert first["questions"] == [{"text": "Two plus two?", "choices": ["Four", "Five"]}]
            if os.getenv("AOTMS_TEST_EXAM_BROWSER") != "1":
                assert client.put(exam, json={"id": first["id"], "action": "save", "answers": [1]}).status_code == 200
                resumed = client.get(exam).json()["attempt"]
                assert (resumed["id"], resumed["deadline"], resumed["answers"]) == (first["id"], first["deadline"], [1])
                assert client.post(exam).json()["attempt"]["id"] == first["id"]
            assert client.put(exam, json={"id": first["id"], "action": "submit", "answers": [1]}).json()["state"] == "Failed"
            assert certificate_count() == 0

            second = client.post(exam).json()["attempt"]
            cursor.execute("update lms.assessment_attempts set deadline=clock_timestamp() where id=%s::uuid",
                           (second["id"],))
            assert client.put(exam, json={"id": second["id"], "action": "submit", "answers": [0]}).json()["state"] == "Timed out"
            assert certificate_count() == 0

            third = client.post(exam).json()["attempt"]
            answer = {"id": third["id"], "action": "submit", "answers": [0]}
            result = client.put(exam, json=answer)
            assert result.status_code == 200, result.text
            assert result.json()["passed"] is True
            assert client.put(exam, json=answer).json() == result.json()
            assert certificate_count() == 1
            assert client.post(exam).json()["remaining"] == 0
            assert [row["state"] for row in client.get("/api/v1/me/results").json()] == ["Passed", "Timed out", "Failed"]
    finally:
        connection.rollback()
        connection.close()

def check_browser_refresh(client, course, exam, student):
    from urllib.parse import urlsplit

    from playwright.sync_api import expect, sync_playwright

    origin = "http://lms.test"
    page_root = origin + "/student/html/"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("AOTMS_TEST_CHROME_PATH"))
        page = browser.new_page()
        page.set_default_timeout(15000)

        def relay(route):
            url = urlsplit(route.request.url)
            if url.hostname == "cdn.jsdelivr.net" and "supabase-js" in url.path:
                session = json.dumps({"data": {"session": {
                    "access_token": "exam-test", "user": {"id": student, "email": "exam@example.invalid"}
                }}})
                route.fulfill(content_type="application/javascript", body=
                    "window.supabase={createClient:()=>({auth:{getSession:async()=>("
                    + session + "),onAuthStateChange(){}}})};")
                return
            if url.hostname != "lms.test":
                route.abort()
                return
            if url.path == "/api/v1/auth/config":
                route.fulfill(json={"supabaseUrl": "https://fixture.supabase.co",
                                    "supabasePublishableKey": "sb_publishable_fixture"})
                return
            if url.path == "/api/v1/auth/session":
                route.fulfill(json={"id": student, "email": "exam@example.invalid"})
                return
            request = route.request
            if url.path.startswith("/api/v1/"):
                assert request.headers.get("authorization") == "Bearer exam-test"
            response = client.request(request.method, request.url.removeprefix(origin),
                                      headers={"Content-Type": request.headers["content-type"]}
                                      if "content-type" in request.headers else {},
                                      content=request.post_data, follow_redirects=False)
            route.fulfill(status=response.status_code, body=response.content,
                          headers={key: value for key, value in response.headers.items()
                                   if key != "content-length"})

        page.route("**/*", relay)
        page.goto(page_root + "learning.html?course=" + course + "&lessonId=final")
        expect(page.get_by_role("button", name="Start exam", exact=True)).to_be_visible(timeout=15000)
        page.get_by_role("button", name="Start exam", exact=True).click()
        answer = page.get_by_role("radio", name="Five")
        expect(answer).to_be_visible()
        assert page.evaluate("document.fullscreenElement?.tagName") == "COURSE-ASSESSMENT-PLAYER"
        with page.expect_response(lambda response: response.url.endswith(exam) and response.request.method == "PUT") as saved:
            answer.check()
        first = saved.value.json()
        assert first["answers"] == [1]

        with page.expect_response(lambda response: response.url.endswith(exam) and response.request.method == "GET") as resumed:
            page.reload()
        status = resumed.value.json()
        assert status["remaining"] == 2
        assert status["attempt"]["id"] == first["id"]
        assert status["attempt"]["deadline"] == first["deadline"]
        page.get_by_role("button", name="Resume in fullscreen").click()
        expect(answer).to_be_checked()
        assert page.evaluate("document.fullscreenElement?.tagName") == "COURSE-ASSESSMENT-PLAYER"
        page.get_by_role("button", name="Submit answers").click()
        expect(page.get_by_text("Failed · 0%", exact=True)).to_be_visible()
        page.goto(page_root + "my-results.html")
        expect(page.get_by_text("Exam · Failed · 0%", exact=False)).to_be_visible()
        expect(page.get_by_text("2 attempts remaining after this attempt")).to_be_visible()
        browser.close()
        return status["attempt"]
