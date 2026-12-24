import json
from contextlib import contextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import accounts
import platform_settings


def test_admin_settings_endpoints_persistence_validation_and_audit(monkeypatch):
    admin_id = "00000000-0000-0000-0000-000000000001"
    store = {
        "site_name": "AOTMS",
        "support_email": "support@aotms.in",
        "help_url": None,
        "settings": {},
        "audit": [],
        "sessions": [
            ("sess-1", datetime.now(timezone.utc), datetime.now(timezone.utc), "aal1", "Edge/120", "127.0.0.1"),
            ("sess-2", datetime.now(timezone.utc), datetime.now(timezone.utc), "aal1", "Chrome/120", "10.0.0.2"),
        ],
        "profile": ["Admin", "admin@aotms.in", "", ""],
    }

    class FakeCursor:
        def __init__(self):
            self.one = None
            self.many = []
            self.rowcount = 0

        def execute(self, query, args=()):
            q = " ".join(query.split()).lower()
            if q.startswith("select 1"):
                self.one = (1,)
            elif "select support_email, help_url, settings from lms.platform_settings" in q:
                self.one = (store["support_email"], store["help_url"], json.loads(json.dumps(store["settings"])))
            elif "insert into lms.platform_settings" in q and "on conflict (singleton) do update" in q:
                store["site_name"], store["support_email"], store["help_url"] = args
            elif "insert into lms.platform_settings" in q and "on conflict (singleton) do nothing" in q:
                pass
            elif "select settings from lms.platform_settings" in q:
                self.one = (json.loads(json.dumps(store["settings"])),)
            elif "update lms.platform_settings set settings" in q:
                store["settings"] = json.loads(args[0])
            elif "insert into lms.admin_events" in q:
                store["audit"].append(args)
            elif "from auth.sessions" in q and q.startswith("select"):
                self.many = list(store["sessions"])
            elif q.startswith("delete from auth.sessions"):
                before = len(store["sessions"])
                store["sessions"] = [store["sessions"][0]]
                self.rowcount = before - len(store["sessions"])
            elif "from auth.users u left join lms.account_profiles" in q:
                self.one = tuple(store["profile"])
            elif "insert into lms.account_profiles" in q:
                _, name, mobile, photo, has_m, has_p = args
                if name is not None:
                    store["profile"][0] = name
                if has_m:
                    store["profile"][2] = mobile or ""
                if has_p:
                    store["profile"][3] = photo or ""

        def fetchone(self):
            return self.one

        def fetchall(self):
            return self.many

    @contextmanager
    def fake_cursor():
        yield FakeCursor()

    monkeypatch.setenv("ADMIN_USER_ID", admin_id)
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "super-secret-do-not-expose")
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_pub_test")

    app = FastAPI()
    cleared = {"count": 0}
    admin_dep = lambda: {"id": admin_id, "email": "admin@aotms.in"}
    platform_settings.register_platform_settings(app, admin_dep, fake_cursor, lambda: cleared.__setitem__("count", cleared["count"] + 1))
    accounts.register_accounts(app, admin_dep, admin_dep, fake_cursor)
    client = TestClient(app)

    # 1. General
    r_gen = client.put("/api/v1/admin/settings/general", json={
        "registrationEnabled": False,
        "supportEmail": "help@aotms.in",
        "supportPhone": "+91 9876543210",
    })
    assert r_gen.status_code == 200
    assert r_gen.json()["siteName"] == "AOTMS"
    assert r_gen.json()["registrationEnabled"] is False

    # 2. Tax + duplicate validation
    bad_tax = client.put("/api/v1/admin/settings/tax", json={
        "enabled": True, "pricingMode": "inclusive",
        "rules": [
            {"id": "r1", "country": "India", "countryCode": "IN", "label": "GST", "ratePercent": 18, "enabled": True},
            {"id": "r2", "country": "India", "countryCode": "in", "label": "IGST", "ratePercent": 18, "enabled": True},
        ],
    })
    assert bad_tax.status_code == 422

    r_tax = client.put("/api/v1/admin/settings/tax", json={
        "enabled": True, "pricingMode": "exclusive",
        "rules": [{"id": "r1", "country": "India", "countryCode": "IN", "label": "GST", "ratePercent": 18, "enabled": True}],
    })
    assert r_tax.status_code == 200
    assert r_tax.json()["rules"][0]["ratePercent"] == 18.0

    # 3. Payments, Billing Details, Learning, Certificates, Analytics
    bad_live = client.put("/api/v1/admin/settings/payments", json={
        "mode": "live", "orderExpiryMinutes": 45
    })
    assert bad_live.status_code == 422

    r_pay = client.put("/api/v1/admin/settings/payments", json={
        "mode": "test", "orderExpiryMinutes": 45
    })
    assert r_pay.status_code == 200
    assert r_pay.json()["orderExpiryMinutes"] == 45

    assert client.put("/api/v1/admin/settings/seller", json={
        "legalName": "AOTMS Global Pvt Ltd", "gstin": "29ABCDE1234F1Z5", "billingEmail": "billing@aotms.in", "address": "Bengaluru"
    }).status_code == 200

    assert client.put("/api/v1/admin/settings/learning", json={
        "videoCompletionPercent": 85, "minReviewProgressPercent": 25
    }).status_code == 200

    pub = client.get("/api/v1/platform/settings")
    assert pub.status_code == 200
    assert pub.json()["videoCompletionPercent"] == 85

    assert client.put("/api/v1/admin/settings/certificates", json={
        "signatoryName": "Dr. Rao", "signatoryDesignation": "Dean", "footerText": "Verified", "defaultTemplate": "gold-crest"
    }).status_code == 200

    assert client.put("/api/v1/admin/settings/analytics", json={
        "timezone": "Asia/Kolkata", "defaultRange": "7d"
    }).status_code == 200
    assert client.put("/api/v1/admin/settings/analytics", json={
        "timezone": "Invalid/Zone", "defaultRange": "7d"
    }).status_code == 422

    # 4. Snapshot persists & cache cleared
    snap = client.get("/api/v1/admin/settings").json()
    assert snap["general"]["registrationEnabled"] is False
    assert snap["payments"]["orderExpiryMinutes"] == 45
    assert snap["learning"]["videoCompletionPercent"] == 85
    assert snap["analytics"]["defaultRange"] == "7d"
    assert snap["certificates"]["defaultTemplate"] == "gold-crest"
    assert cleared["count"] >= 6
    assert len(store["audit"]) >= 7

    # 5. Integrations never expose secret keys or unconfigured AI/Judge0 placeholders
    ints = client.get("/api/v1/admin/settings/integrations")
    assert ints.status_code == 200
    assert "super-secret-do-not-expose" not in ints.text
    keys = {item["key"] for item in ints.json()}
    assert {"supabase_auth", "postgresql", "payment_gateway", "video_storage", "document_storage", "email_service"}.issubset(keys)
    assert "ai_assistant" not in keys
    assert client.post("/api/v1/admin/settings/integrations/payment_gateway/test").status_code == 200

    # 6. Security sessions & sign out others
    sess = client.get("/api/v1/admin/settings/security/sessions")
    assert sess.status_code == 200 and len(sess.json()["sessions"]) == 2
    so = client.post("/api/v1/admin/settings/security/sign-out-others")
    assert so.status_code == 200 and so.json()["signedOutCount"] == 1

    # 7. Admin profile photo removal
    prof = client.patch("/api/v1/me/account", json={"name": "Chaya Admin", "photo": ""})
    assert prof.status_code == 200 and prof.json()["name"] == "Chaya Admin" and prof.json()["photo"] == ""


def test_admin_settings_requires_admin_authorization():
    app = FastAPI()

    def deny():
        raise HTTPException(403, "Admin only.")

    @contextmanager
    def unused_cursor():
        raise AssertionError("Should not touch DB when unauthorized")
        yield

    platform_settings.register_platform_settings(app, deny, unused_cursor)
    client = TestClient(app)
    assert client.get("/api/v1/admin/settings").status_code == 403
    assert client.put("/api/v1/admin/settings/general", json={"supportEmail": "a@b.com"}).status_code == 403
    assert client.get("/api/v1/admin/settings/integrations").status_code == 403


def test_certificate_defaults_applied_to_new_issue():
    import course_certificates

    captured = {}

    class CertCursor:
        def __init__(self):
            self.one = None
            self.many = []

        def execute(self, query, args=()):
            q = " ".join(query.split()).lower()
            if "from lms.enrollments e join lms.courses c" in q:
                self.one = (
                    {
                        "title": "Python 101",
                        "facts": [],
                        "completion": {"certificate": True, "mode": "all"},
                        "curriculum": [{"title": "M1", "lessons": [{"id": "l1", "title": "Intro", "type": "video"}]}],
                    },
                    "Priya Sharma",
                    "priya",
                )
            elif "from lms.lesson_progress" in q:
                self.many = [("l1", True, False)]
            elif "select settings->'certificates'" in q:
                self.one = ({
                    "signatoryName": "Dr. Kavita",
                    "signatoryDesignation": "Director",
                    "footerText": "Official AOTMS Credential",
                    "defaultTemplate": "gold-crest",
                },)
            elif "insert into lms.issued_certificates" in q:
                for a in args:
                    if isinstance(a, str) and a.startswith("{") and "signatoryName" in a:
                        captured["template"] = json.loads(a)
                self.one = (1,)

        def fetchone(self):
            return self.one

        def fetchall(self):
            return self.many

    course_certificates.issue_certificate(CertCursor(), "00000000-0000-0000-0000-000000000002", "c1", lambda v, l: False)
    assert captured["template"]["signatoryName"] == "Dr. Kavita"
    assert captured["template"]["signatoryDesignation"] == "Director"
    assert captured["template"]["footerText"] == "Official AOTMS Credential"
    assert captured["template"]["defaultTemplate"] == "gold-crest"
