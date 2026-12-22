from datetime import date, datetime, timezone
from fastapi import FastAPI
from fastapi.testclient import TestClient

from student_dashboard import dashboard_achievements, dashboard_activity, dashboard_courses, dashboard_goals, register_student_dashboard


def test_student_dashboard_endpoints_with_isolated_fake_cursor():
    class FakeCursor:
        def __init__(self):
            self.mode = None

        def execute(self, query, args=()):
            q = " ".join(query.lower().split())
            if "from lms.enrollments e join lms.courses c" in q and "last_activity" in q:
                self.mode = "courses"
            elif "from lms.study_weeks w" in q and "w.week =" in q:
                self.mode = "goals"
            elif "from lms.study_weeks w" in q:
                self.mode = "activity"
            elif "from lms.issued_certificates" in q and "count(*)" in q:
                self.mode = "cert_summary"
            elif "from lms.issued_certificates" in q:
                self.mode = "cert_list"
            elif "from lms.assessment_attempts" in q:
                self.mode = "attempts"
            elif "from lms.lesson_progress" in q:
                self.mode = "progress_count"

        def fetchall(self):
            if self.mode == "courses":
                published = {
                    "title": "Python Basics",
                    "catalogueImage": "https://cdn.example.com/py.png",
                    "facts": ["Beginner", "2h", "Python"],
                    "curriculum": [{"lessons": [{"id": "l1", "title": "Intro"}, {"id": "l2", "title": "Loops"}]}],
                }
                return [("python-basics", published, True, datetime(2026, 12, 1, tzinfo=timezone.utc),
                         [["l1", True, None, "2026-12-20T10:00:00Z"]], datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc))]
            if self.mode == "activity":
                return [("2026-12-21", 45), ("2026-12-21", 15)]
            if self.mode == "goals":
                published = {
                    "title": "Python Basics",
                    "curriculum": [{"lessons": [{"id": "l2", "title": "Loops"}]}],
                }
                return [("s1", "python-basics", published, "l2", "2026-12-21", 30, "learn", False)]
            if self.mode == "cert_list":
                return [("AOTMS-2026-111122223333444455556666", "python-basics", "Python Basics", "Course", date(2026, 12, 20))]
            return []

        def fetchone(self):
            if self.mode == "cert_summary":
                return (1, 1, "Python Basics")
            if self.mode == "progress_count":
                return (1,)
            return None

    from contextlib import contextmanager

    @contextmanager
    def fake_cursor():
        yield FakeCursor()

    app = FastAPI()
    register_student_dashboard(app, lambda: {"id": "00000000-0000-0000-0000-000000000001"}, fake_cursor)
    client = TestClient(app)

    courses = client.get("/api/v1/me/dashboard/courses").json()
    assert len(courses) == 1
    assert courses[0]["cover"] == "https://cdn.example.com/py.png"
    assert courses[0]["nextLessonId"] == "l2"
    assert courses[0]["nextLessonTitle"] == "Loops"

    activity = client.get("/api/v1/me/dashboard/activity?period=week&today=2026-12-21").json()
    assert activity["totalMinutes"] == 60
    assert len(activity["days"]) == 7
    assert activity["days"][0]["minutes"] == 60

    goals = client.get("/api/v1/me/dashboard/goals?today=2026-12-21").json()
    assert goals["totalCount"] == 1
    assert goals["completedCount"] == 0
    assert goals["goals"][0]["title"] == "Loops"

    certs = client.get("/api/v1/me/dashboard/certificates").json()
    assert certs["count"] == 1
    assert certs["achievements"][0]["kind"] == "certificate"
