from datetime import datetime, timezone

from student_dashboard import dashboard_courses


def test_dashboard_resumes_last_viewed_unfinished_lesson():
    class Cursor:
        def execute(self, query, args):
            pass

        def fetchall(self):
            published = {"title": "Course", "curriculum": [{"lessons": [
                {"id": "a", "title": "First"},
                {"id": "b", "title": "Second"},
                {"id": "c", "title": "Third"},
            ]}]}
            viewed = datetime(2026, 12, 21, tzinfo=timezone.utc)
            return [("course", published, True, viewed,
                     [["c", False, viewed, None]], viewed)]

    course = dashboard_courses(Cursor(), {"id": "test-user"})[0]
    assert course["lastViewedLessonId"] == "c"
    assert course["nextLessonId"] == "c"
    assert course["nextLessonTitle"] == "Third"


def test_dashboard_uses_next_incomplete_after_viewing_completed_lesson():
    class Cursor:
        def execute(self, query, args):
            pass

        def fetchall(self):
            published = {"title": "Course", "curriculum": [{"lessons": [
                {"id": "a", "title": "First"}, {"id": "b", "title": "Second"}
            ]}]}
            viewed = datetime(2026, 12, 21, tzinfo=timezone.utc)
            return [("course", published, True, viewed,
                     [["a", True, viewed, viewed]], viewed)]

    course = dashboard_courses(Cursor(), {"id": "test-user"})[0]
    assert course["lastViewedLessonId"] == "a"
    assert course["nextLessonId"] == "b"
