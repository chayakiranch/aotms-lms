from contextlib import contextmanager
from datetime import date, datetime, timezone
from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import admin_dashboard
import main as lms_main


def test_resolve_period_presets_and_validation():
    now = datetime(2026, 12, 17, 11, 0, tzinfo=timezone.utc)

    p_today = admin_dashboard.resolve_period("today", now_utc=now)
    assert p_today.start_date == date(2026, 12, 17)
    assert p_today.end_date == date(2026, 12, 17)
    assert p_today.prev_start_date == date(2026, 12, 16)
    assert p_today.span_days == 1
    assert p_today.granularity == "hour"

    p_7d = admin_dashboard.resolve_period("7d", now_utc=now)
    assert p_7d.start_date == date(2026, 12, 11)
    assert p_7d.end_date == date(2026, 12, 17)
    assert p_7d.prev_start_date == date(2026, 12, 4)
    assert p_7d.prev_end_date == date(2026, 12, 10)
    assert p_7d.span_days == 7
    assert p_7d.granularity == "day"

    p_30d = admin_dashboard.resolve_period("30d", now_utc=now)
    assert p_30d.span_days == 30
    assert p_30d.granularity == "day"

    p_week = admin_dashboard.resolve_period("custom", date(2026, 9, 1), date(2026, 11, 30), now_utc=now)
    assert p_week.granularity == "week"

    p_month = admin_dashboard.resolve_period("custom", date(2026, 1, 1), date(2026, 12, 17), now_utc=now)
    assert p_month.granularity == "month"

    with pytest.raises(HTTPException) as missing:
        admin_dashboard.resolve_period("custom", now_utc=now)
    assert missing.value.status_code == 422

    with pytest.raises(HTTPException) as inverted:
        admin_dashboard.resolve_period("custom", date(2026, 12, 10), date(2026, 12, 1), now_utc=now)
    assert inverted.value.status_code == 422

    with pytest.raises(HTTPException) as too_long:
        admin_dashboard.resolve_period("custom", date(2025, 1, 1), date(2026, 12, 17), now_utc=now)
    assert too_long.value.status_code == 422


def test_math_helpers():
    assert admin_dashboard.pct_change(0, 0) == 0.0
    assert admin_dashboard.pct_change(5, 0) is None
    assert admin_dashboard.pct_change(15, 10) == 50.0
    assert admin_dashboard.pct_change(5, 10) == -50.0
    assert admin_dashboard.rate_percent(3, 0) is None
    assert admin_dashboard.rate_percent(3, 4) == 75.0


def test_daily_chart_uses_seven_days_ending_at_selected_end():
    selected = admin_dashboard.resolve_period("custom", date(2026, 11, 25), date(2026, 12, 24))
    chart = admin_dashboard._daily_chart_period(selected)
    assert chart.start_date == date(2026, 12, 18)
    assert chart.end_date == selected.end_date
    assert chart.span_days == 7
    assert chart.prev_start_date == date(2026, 12, 11)
    assert selected.span_days == 30


def test_admin_dashboard_authorization_enforcement(monkeypatch):
    admin_id = str(uuid4())
    student_id = str(uuid4())
    monkeypatch.setenv("ADMIN_USER_ID", admin_id)

    client = TestClient(lms_main.app)

    # 1. Protected pages restore the session at the original URL without exposing the shell.
    page_res = client.get("/admin/html/index.html", follow_redirects=False)
    assert page_res.status_code == 200
    assert page_res.headers["cache-control"] == "no-store"
    assert "session-recovery.js" in page_res.text
    assert "admin-welcome-panel" not in page_res.text

    # 2. Unauthenticated API calls return 401
    endpoints = [
        "/api/v1/admin/dashboard/bundle",
        "/api/v1/admin/dashboard/overview",
        "/api/v1/admin/dashboard/learner-analytics",
        "/api/v1/admin/dashboard/revenue-analytics",
        "/api/v1/admin/dashboard/course-analytics",
        "/api/v1/admin/dashboard/top-courses",
        "/api/v1/admin/dashboard/enrollment-analytics",
        "/api/v1/admin/dashboard/recent-activities",
        "/api/v1/admin/dashboard/pending-actions",
        "/api/v1/admin/dashboard/platform-health",
        "/api/v1/admin/dashboard/search?q=python",
    ]
    for path in endpoints:
        res = client.get(path)
        assert res.status_code == 401, path

    # 3. Student role token is denied with 403
    monkeypatch.setattr(lms_main, "verify_user", lambda token: {"id": student_id, "email": "student@example.com"})
    for path in endpoints:
        res = client.get(path, headers={"Authorization": "Bearer student-token"})
        assert res.status_code == 403, path
        assert res.json()["detail"] == "Admin access required."


def test_dashboard_endpoints_with_mocked_database(monkeypatch):
    admin_id = str(uuid4())
    learner_id = str(uuid4())
    now = datetime(2026, 12, 17, 10, 0, tzinfo=timezone.utc)

    valid_draft = {
        "title": "Ready Course",
        "intro": "A complete draft ready to publish.",
        "access": "free",
        "enrollment": "open",
        "curriculum": [{"id": "mod-1", "title": "Intro", "lessons": [{"id": "les-1", "title": "Hello", "type": "article"}]}],
    }
    incomplete_draft = {"title": "Empty Draft", "intro": "", "curriculum": []}

    class FakeCursor:
        def __init__(self):
            self.mode = None

        def execute(self, query, args=()):
            q = " ".join(query.split()).lower()
            if q.startswith("select 1"):
                self.one = (1, True)
            elif "to_regclass('lms.learner_events')" in q:
                self.one = (True, True, True, True)
            elif "to_regclass" in q:
                self.one = (True,)
            elif "with admin_info as" in q:
                self.one = ("Admin User", "admin@aotms.in", 25, 5, 2, 7, 4, 6, 4, 2, 0, 1, 1, 50000, 10000, 30000, 0, 90000, 1, 10000)
            elif "with reg_stats as" in q:
                self.one = (5, 2, 8, 4, 10, 4, 3, 1, 6, 8, 5, 6, 1, 2, 3, 2, 12)
            elif "with order_counts as" in q:
                self.one = (1, 2, 0, 3)
            elif "from auth.users u left join lms.account_profiles" in q and "where u.id =" in q:
                self.one = ("Admin User", "admin@aotms.in")
            elif "from cur_buckets cb" in q:
                self.many = [(datetime(2026, 12, 17, 0, 0), 2, 1, datetime(2026, 12, 16, 0, 0))]
            elif "with summary(" in q:
                self.one = (
                    [50000, 10000, 30000, 0, 5, 1, 2, 1, 10000, 20000, 40000],
                    [["2026-12-17T00:00:00", 50000, 10000, 40000, 5]],
                    [["python-101", "Python 101", 5, 1, 50000, 10000]],
                )
            elif "count(distinct id) filter (where status = 'failed'" in q:
                # gross_cur, refund_cur, gross_prev, refund_prev, succ, ref, fail, pend, daily, weekly, monthly
                self.one = (50000, 10000, 30000, 0, 5, 1, 2, 1, 10000, 20000, 40000)
            elif "from buckets b left join gross g" in q:
                self.many = [(datetime(2026, 12, 17, 0, 0), 50000, 10000, 40000, 5)]
            elif "from lms.test_orders o left join lms.courses c" in q:
                self.many = [("python-101", "Python 101", 5, 1, 50000, 10000)]
            elif "from lms.courses c left join lesson_counts" in q:
                self.many = [
                    ("python-101", "Python 101", "Published", "paid", 999, 12, 15, 4, 5, 10, 40000, 40000, now)
                ]
            elif "from lms.learner_events e" in q:
                self.many = [
                    (1, learner_id, "Priya", "priya@example.com", "python-101", "Python 101", "Orders", "Purchase paid", "Python 101", now)
                ]
            elif "from lms.admin_events" in q:
                self.many = [(10, "admin@aotms.in", "Course", "Published course", "Python 101", now)]
            elif "select id, draft from lms.courses where published is null and archived_at is null" in q:
                self.many = [("ready-course", valid_draft), ("empty-draft", incomplete_draft)]
            elif "from lms.courses where id = any" in q:
                self.one = (0,)
            elif "from lms.courses where strpos" in q:
                self.many = [("python-101", "Python 101", "Published")]
            elif "from auth.users u left join lms.account_profiles" in q and "strpos" in q:
                self.many = [(learner_id, "Priya", "priya@example.com")]
            elif "from lms.test_orders o" in q and "strpos" in q:
                self.many = []
            elif "from lms.issued_certificates where strpos" in q:
                self.many = []
            elif "from lms.course_categories where strpos" in q:
                self.many = []
            else:
                raise AssertionError(f"Unexpected query: {q}")

        def fetchone(self):
            return self.one

        def fetchall(self):
            return self.many

    @contextmanager
    def fake_cursor():
        yield FakeCursor()

    admin_dashboard.clear_dashboard_cache()
    app = FastAPI()
    admin_dashboard.register_admin_dashboard(
        app,
        lambda: {"id": admin_id, "email": "admin@aotms.in"},
        fake_cursor,
    )
    client = TestClient(app)

    res = client.get("/api/v1/admin/dashboard/bundle?range=7d")
    assert res.status_code == 200
    assert res.headers["cache-control"] == "no-store"
    body = res.json()

    kpis = body["overview"]["kpis"]
    assert kpis["totalLearners"]["value"] == 25
    assert kpis["activeLearnersToday"]["value"] == 7
    assert kpis["totalCourses"]["value"] == 6
    assert kpis["publishedCourses"]["value"] == 4
    assert kpis["draftCourses"]["value"] == 2
    assert kpis["totalRevenue"]["valueMinor"] == 40000  # 50000 gross - 10000 refund
    assert kpis["totalRevenue"]["grossMinor"] == 50000
    assert kpis["totalRevenue"]["refundMinor"] == 10000
    assert kpis["pendingRefunds"]["value"] == 1

    # Revenue excludes failed payments (2 failed orders) from revenue totals
    rev = body["revenue"]["summary"]
    assert rev["netMinor"] == 40000
    assert rev["failedPayments"] == 2
    assert rev["successfulPurchases"] == 5
    assert rev["refundedOrders"] == 1

    # Learning analytics
    lrn = body["learners"]
    assert lrn["courseCompletion"]["ratePercent"] == 40.0
    assert lrn["assessmentPassRate"]["ratePercent"] == 75.0
    assert lrn["certificatesIssued"]["value"] == 3

    # Pending actions accurately detect 1 publish-ready draft, 1 refund, 3 reports, 2 failed payments
    pending = {item["key"]: item for item in body["pendingActions"]["items"]}
    assert pending["ready_to_publish"]["count"] == 1
    assert pending["pending_refunds"]["count"] == 1
    assert pending["reported_content"]["count"] == 3
    assert pending["failed_payments"]["count"] == 2

    # Top courses & activities
    assert body["courses"]["courses"][0]["completionRate"] == 33.3
    assert body["activities"]["activities"][0]["type"] == "Successful purchase"

    # Platform health hides secrets
    monkeypatch.setenv("JUDGE0_URL", "")
    monkeypatch.setenv("COURSE_DATABASE_URL", "postgresql://secret-user:secret-pass@db.example.com:5432/postgres")
    health_res = client.get("/api/v1/admin/dashboard/platform-health")
    assert health_res.status_code == 200
    health_text = health_res.text
    assert "secret-pass" not in health_text
    assert "secret-user" not in health_text
    assert "db.example.com" not in health_text
    assert any(svc["key"] == "database" and svc["status"] == "healthy" for svc in health_res.json()["services"])

    # Search
    search_res = client.get("/api/v1/admin/dashboard/search?q=py")
    assert search_res.status_code == 200
    types = {item["type"] for item in search_res.json()["results"]}
    assert types == {"Course", "Learner"}


def test_dashboard_cache_hit_bypass_and_clear():
    admin_dashboard.clear_dashboard_cache()
    calls = {"count": 0}

    class CountingCursor:
        def execute(self, query, args=()):
            q = " ".join(query.split()).lower()
            if "to_regclass('lms.learner_events')" in q:
                self.one = (True, True, True, True)
            elif "with admin_info as" in q:
                calls["count"] += 1
                self.one = ("Admin", "admin@aotms.in", 10, 2, 1, 3, 1, 4, 3, 1, 0, 0, 0, 1000, 0, 500, 0, 2000, 0, 0)
            else:
                raise AssertionError(f"Unexpected query: {q}")

        def fetchone(self):
            return self.one

    @contextmanager
    def counting_cursor():
        yield CountingCursor()

    admin_id = "00000000-0000-0000-0000-000000000001"
    app = FastAPI()
    admin_dashboard.register_admin_dashboard(
        app,
        lambda: {"id": admin_id, "email": "admin@aotms.in"},
        counting_cursor,
    )
    client = TestClient(app)

    r1 = client.get("/api/v1/admin/dashboard/overview?range=30d")
    assert r1.status_code == 200
    assert r1.headers["cache-control"] == "no-store"
    assert calls["count"] == 1

    # Second hit uses 30s in-memory cache
    r2 = client.get("/api/v1/admin/dashboard/overview?range=30d")
    assert r2.status_code == 200
    assert calls["count"] == 1

    # refresh=true bypasses cache and repopulates it
    r3 = client.get("/api/v1/admin/dashboard/overview?range=30d&refresh=true")
    assert r3.status_code == 200
    assert calls["count"] == 2

    # clear_dashboard_cache clears entries
    admin_dashboard.clear_dashboard_cache()
    r4 = client.get("/api/v1/admin/dashboard/overview?range=30d")
    assert r4.status_code == 200
    assert calls["count"] == 3


def test_dashboard_schema_checks_cache_only_existing_tables():
    admin_dashboard.clear_dashboard_cache()

    class SchemaCursor:
        def __init__(self):
            self.calls = 0
            self.present = True

        def execute(self, query, args=()):
            self.calls += 1

        def fetchone(self):
            return (self.present,)

    cursor = SchemaCursor()
    try:
        assert admin_dashboard._has_table(cursor, "lms.test_orders")
        assert admin_dashboard._has_table(cursor, "lms.test_orders")
        assert cursor.calls == 1
        cursor.present = False
        assert not admin_dashboard._has_table(cursor, "lms.community_reports")
        assert not admin_dashboard._has_table(cursor, "lms.community_reports")
        assert cursor.calls == 3
    finally:
        admin_dashboard.clear_dashboard_cache()
