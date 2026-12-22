from contextlib import contextmanager
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import admin_authoring
import courses


def test_information_model_and_course_outline_fields():
    info = admin_authoring.Information(
        revision=0,
        title="Python Mastery",
        slug="python-mastery",
        intro="Learn Python from scratch.",
        description='<h2>Overview</h2><p>Hands-on <strong>Python</strong>.</p><script>alert(1)</script><a href="javascript:alert(2)">bad</a>',
        featuredImage="",
        imageAlt="",
        categoryIds=[],
        access="paid",
        enrollment="open",
        accessPeriod="lifetime",
        topics=["Python", "Automation"],
        projects=[admin_authoring.ProjectItem(id="p1", title="API Server", description="Build FastAPI app")],
        sectionVisibility={"faqs": False, "outcomes": True},
        coverPosition="25% 75%",
        projectImages=["https://example.com/proj.png"],
        primaryPreviewId="l1",
        previewOrder=["l1", "l2"],
    )
    assert info.topics == ["Python", "Automation"]
    assert info.coverPosition == "25% 75%"
    assert info.sectionVisibility == {"faqs": False, "outcomes": True}
    assert "<script>" not in info.description and "javascript:" not in info.description
    assert "<h2>Overview</h2>" in info.description
    assert info.projects[0].title == "API Server"

    outline = courses.course_outline(
        "python-mastery",
        {
            "title": "Python Mastery",
            "intro": "Learn Python from scratch.",
            "access": "paid",
            "enrollment": "open",
            "price": 1499,
            "topics": ["Python"],
            "sectionVisibility": {"faqs": False},
            "coverPosition": "25% 75%",
            "projectImages": ["https://example.com/proj.png"],
            "primaryPreviewId": "l1",
            "previewOrder": ["l1"],
            "curriculum": [],
        },
        datetime.now(timezone.utc),
    )
    assert outline["topics"] == ["Python"]
    assert outline["sectionVisibility"] == {"faqs": False}
    assert outline["coverPosition"] == "25% 75%"
    assert outline["primaryPreviewId"] == "l1"


def test_admin_course_reviews_and_moderation_visibility():
    admin_id = "00000000-0000-0000-0000-000000000001"
    reviewer_id = str(uuid4())
    state = {"hidden": False, "audit": []}

    class FakeCursor:
        def __init__(self):
            self.one = None
            self.many = []

        def execute(self, query, args=()):
            q = " ".join(query.split()).lower()
            if "select 1 from lms.courses where id" in q:
                self.one = (1,)
            elif "select 1 from lms.course_reviews where course_id" in q:
                self.one = (1,)
            elif "group by r.rating" in q:
                self.many = [(5, 1, 1 if state["hidden"] else 0, 1)]
            elif "from base" in q:
                self.many = [(
                    reviewer_id, "Priya Sharma", "priya@aotms.in", 5, "Great course!",
                    datetime.now(timezone.utc), 4, 0, state["hidden"], 1, ["Duplicate text"]
                )]
            elif "insert into lms.community_hidden" in q:
                state["hidden"] = True
            elif "delete from lms.community_hidden" in q:
                state["hidden"] = False
            elif "insert into lms.admin_events" in q:
                state["audit"].append(args)

        def fetchone(self):
            return self.one

        def fetchall(self):
            return self.many

    @contextmanager
    def fake_cursor():
        yield FakeCursor()

    app = FastAPI()
    admin_dep = lambda: {"id": admin_id, "email": "admin@aotms.in", "name": "Chaya Admin"}
    invalidated = {"count": 0}
    admin_authoring.register_admin_authoring(
        app, admin_dep, fake_cursor, lambda: invalidated.__setitem__("count", invalidated["count"] + 1)
    )
    client = TestClient(app)

    res = client.get("/api/v1/admin/authoring/courses/python-101/reviews")
    assert res.status_code == 200
    data = res.json()
    assert data["summary"]["average"] == 5.0
    assert data["summary"]["total"] == 1
    assert data["reviews"][0]["helpful"] == 4
    assert data["reviews"][0]["hidden"] is False

    hide = client.post(
        f"/api/v1/admin/authoring/courses/python-101/reviews/{reviewer_id}/visibility",
        json={"action": "hide"},
    )
    assert hide.status_code == 200 and hide.json()["hidden"] is True
    assert state["hidden"] is True
    assert invalidated["count"] == 1
    assert len(state["audit"]) == 1

    restore = client.post(
        f"/api/v1/admin/authoring/courses/python-101/reviews/{reviewer_id}/visibility",
        json={"action": "restore"},
    )
    assert restore.status_code == 200 and restore.json()["hidden"] is False
    assert state["hidden"] is False
    assert invalidated["count"] == 2


def test_admin_course_reviews_require_admin():
    app = FastAPI()

    def deny():
        raise HTTPException(403, "Admin only.")

    @contextmanager
    def unused():
        raise AssertionError("DB should not be touched")
        yield

    admin_authoring.register_admin_authoring(app, deny, unused)
    client = TestClient(app)
    assert client.get("/api/v1/admin/authoring/courses/python-101/reviews").status_code == 403
