"""Run with AOTMS_TEST_LIVE_CERTIFICATES=1 to check Supabase in a rolled-back transaction."""

import os
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient


@pytest.mark.skipif(os.getenv("AOTMS_TEST_LIVE_CERTIFICATES") != "1", reason="Requires the configured Supabase database")
def test_live_python_certificate_pilot(monkeypatch):
    import courses
    from course_certificates import certificate_requirements
    from database import open_connection
    import main  # Load the backend environment in the same way as Uvicorn.

    url = os.getenv("COURSE_DATABASE_URL") or os.environ["RECOVERY_DATABASE_URL"]
    ca_file = os.getenv("COURSE_DB_CA_FILE") or os.getenv("RECOVERY_DB_CA_FILE") or None
    connection = open_connection(url, ca_file)
    student_id = str(uuid4())
    headers = {"Authorization": "Bearer pilot-test"}
    course_id = "python-for-beginners"

    @contextmanager
    def isolated_cursor():
        yield connection.cursor()

    try:
        cursor = connection.cursor()
        cursor.execute("set local statement_timeout = 5000")
        cursor.execute("select to_regclass('lms.assessment_attempts')")
        if cursor.fetchone()[0] is None:
            migration = Path(__file__).resolve().parents[1] / "migrations/014_assessment_attempts.sql"
            for statement in migration.read_text().split(";"):
                if statement.strip().lower() not in ("begin", "commit", ""):
                    cursor.execute(statement)
        cursor.execute("select published, published_at from lms.courses where id=%s", (course_id,))
        published, published_at = cursor.fetchone()
        requirements = certificate_requirements(published, courses.requires_pass)
        assert published["completion"]["certificate"] is True
        assert len(requirements) == 30
        assert sum(item["passRequired"] for item in requirements) == 3
        cursor.execute("""insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data)
                          values (%s::uuid,%s,now(),'{"full_name":"Certificate Pilot Test"}'::jsonb)""",
                       (student_id, f"pilot-{student_id}@example.invalid"))

        monkeypatch.setattr(courses, "course_cursor", isolated_cursor)
        # The certificate endpoints close over the cursor factory passed at registration.
        # Bind a separate app to that transaction so no request can commit the fixture.
        from fastapi import FastAPI, HTTPException, Request
        from course_certificates import register_certificates

        def student(request: Request):
            if request.headers.get("authorization") != headers["Authorization"]:
                raise HTTPException(401)
            return {"id": student_id}

        def admin(request: Request):
            if request.headers.get("authorization") != "Bearer pilot-admin":
                raise HTTPException(403)
            return {"id": "pilot-admin"}

        test_app = FastAPI()
        courses.register_course_routes(test_app, student, admin)
        from accounts import register_accounts
        register_accounts(test_app, student, admin, isolated_cursor)
        register_certificates(test_app, student, isolated_cursor, courses.requires_pass, admin)
        with TestClient(test_app) as client:
            library = "/api/v1/me/certificates"
            admin_path = "/api/v1/admin/certificates"
            admin_headers = {"Authorization": "Bearer pilot-admin"}
            assert client.post(f"/api/v1/courses/{course_id}/enroll", headers=headers).status_code < 300
            learning = client.get(f"/api/v1/courses/{course_id}/learning", headers=headers).json()
            assert len(learning["certificateRequirements"]) == 30
            assert client.post(library + "/sync", headers=headers).json() == []
            catalogue = "/api/v1/admin/certificate-courses"
            course_cert = f"{catalogue}/{course_id}"
            eligibility = f"{course_cert}/eligibility/{student_id}"
            records_path = "/api/v1/admin/certificate-records"
            assert client.get(catalogue, headers=headers).status_code == 403
            overview = client.get(catalogue, headers=admin_headers).json()
            assert any(row["id"] == course_id and row["enabled"] for row in overview)
            detail = client.get(course_cert, headers=admin_headers).json()
            assert detail["preview"] and len(detail["requirements"]) == 30
            matches = client.get(course_cert + "/students", headers=admin_headers, params={"search": student_id}).json()
            assert matches[0]["id"] == student_id
            blocked = client.get(eligibility, headers=admin_headers).json()
            assert not blocked["eligible"] and len(blocked["missing"]) == 30

            lessons = {lesson["id"]: lesson for module in published["curriculum"] for lesson in module["lessons"]}
            for item in requirements:
                lesson_id = item["id"]
                if item["passRequired"]:
                    questions = courses.practice_questions(lessons[lesson_id])
                    response = client.post(f"/api/v1/courses/{course_id}/lessons/{lesson_id}/practice",
                                           headers=headers,
                                           json={"publishedAt": published_at.isoformat(),
                                                 "answers": [question["correct"] for question in questions]})
                    assert response.status_code == 200 and response.json()["passed"], response.text
                else:
                    response = client.put(f"/api/v1/me/courses/{course_id}/progress", headers=headers,
                                          json={"lessonId": lesson_id, "done": True})
                    assert response.status_code == 200, response.text
            record, = client.get(library, headers=headers).json()
            assert record["recipient"] == "Certificate Pilot Test"
            assert client.post(library + "/sync", headers=headers).json() == [record]
            code = record["id"]
            path = f"{library}/{code}"
            public = f"/api/v1/certificates/{code}"
            assert client.get(path + "/pdf", headers=headers).content.startswith(b"%PDF")
            assert client.get(path + "/png", headers=headers).content.startswith(b"\x89PNG")
            assert client.get(public).json()["recipient"] == record["recipient"]
            assert client.get(admin_path, headers=headers).status_code == 403
            assert client.patch(f"{admin_path}/{code}", headers=admin_headers, json={"revoked": True}).json()["status"] == "Revoked"
            assert client.get(public).json() == {"id": code, "status": "revoked"}
            assert client.post(library + "/sync", headers=headers).json() == []
            assert client.get(path + "/pdf", headers=headers).status_code == 404
            assert client.patch(f"{admin_path}/{code}", headers=admin_headers, json={"revoked": False}).json()["status"] == "Issued"
            check = client.get(eligibility, headers=admin_headers).json()
            assert check["eligible"] and check["existing"]["id"] == code
            filtered = client.get(records_path, headers=admin_headers,
                                  params={"search": code, "course_id": course_id, "status": "Issued"}).json()
            assert [item["id"] for item in filtered["items"]] == [code]
            issued_detail = client.get(f"{records_path}/{code}", headers=admin_headers).json()
            assert issued_detail["preview"] and issued_detail["templateVersion"]
            assert [item["action"] for item in issued_detail["history"]] == [
                "Restored certificate", "Revoked certificate", "Issued"
            ]
            profile_path = "/api/v1/admin/students/" + student_id
            assert client.get(profile_path, headers=headers).status_code == 403
            cursor.execute("""insert into lms.lesson_progress (user_id,course_id,lesson_id,done,viewed_at)
                              values (%s::uuid,%s,'removed-lesson',true,now())""", (student_id, course_id))
            profile_response = client.get(profile_path, headers=admin_headers)
            assert profile_response.status_code == 200, profile_response.text
            profile = profile_response.json()
            assert profile["courses"][0]["done"] == profile["courses"][0]["total"] == 30
            assert profile["courses"][0]["access"] == "Active"
            assert profile["resultsAvailable"] and len(profile["results"]) == 3
            assert profile["certificates"][0]["code"] == code
            assert profile["lastLearningActivity"] and profile["activity"][0]["event"] == "Viewed lesson"
            directory = client.get("/api/v1/admin/directory", headers=admin_headers).json()
            entry = next(item for item in directory["students"] if item["id"] == student_id)
            assert entry["enrollments"][0] == profile["courses"][0]


            assert client.get(library, headers=headers).json() == [record]
    finally:
        connection.rollback()
        connection.close()
