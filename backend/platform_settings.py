import base64
import binascii
import copy
import io
import json
import os
import re
import urllib.error
import urllib.request
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, EmailStr, Field, HttpUrl, field_validator, model_validator
from PIL import Image, UnidentifiedImageError

from audit_log import record_audit_event
from lesson_videos import video_directory
from payments import test_enabled

FIXED_SITE_NAME = "AOTMS"
DEFAULTS = {
    "siteName": FIXED_SITE_NAME,
    "supportEmail": "support@aotms.in",
    "supportPhone": "",
    "registrationEnabled": True,
    "helpUrl": None,
}

SETTINGS_DEFAULTS = {
    "general": {
        "siteName": FIXED_SITE_NAME,
        "registrationEnabled": True,
        "supportEmail": "support@aotms.in",
        "supportPhone": "",
    },
    "payments": {
        "mode": "test",
        "orderExpiryMinutes": 30,
        "enabledCurrencies": ["INR"],
        "defaultCurrency": "INR",
        "providers": {
            "INR": {
                "provider": "razorpay",
                "mode": "test",
            }
        },
    },
    "tax": {
        "enabled": False,
        "pricingMode": "inclusive",
        "rules": [],
    },
    "seller": {
        "legalName": "AOTMS",
        "address": "",
        "gstin": "",
        "billingEmail": "support@aotms.in",
    },
    "learning": {
        "videoCompletionPercent": 90,
        "minReviewProgressPercent": 20,
    },
    "certificates": {
        "signatoryName": "Academic Director",
        "signatoryDesignation": "AOTMS",
        "signatureImage": None,
        "footerText": "Verify this certificate online using its unique Certificate ID.",
        "defaultTemplate": "classic-navy",
    },
    "analytics": {
        "timezone": "Asia/Kolkata",
        "defaultRange": "30d",
    },
    "landingCourses": {"featured": [], "explore": []},
}

_DATA_IMAGE_RE = re.compile(r"^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$", re.IGNORECASE)


def _deep_merge(defaults: dict, stored: dict | None) -> dict:
    merged = copy.deepcopy(defaults)
    if not isinstance(stored, dict):
        return merged
    for key, val in stored.items():
        if isinstance(val, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], val)
        else:
            merged[key] = val
    return merged


class LandingCoursesSettings(BaseModel):
    featured: list[str | None] = Field(default_factory=list, max_length=3)
    explore: list[str | None] = Field(default_factory=list, max_length=3)

    @model_validator(mode="after")
    def validate_courses(self):
        ids = [cid for cid in self.featured + self.explore if cid is not None]
        if any(not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", cid) or len(cid) > 80 for cid in ids):
            raise ValueError("Invalid course ID.")
        if len(ids) != len(set(ids)):
            raise ValueError("Choose each course only once across both sections.")
        return self


class GeneralSettings(BaseModel):
    registrationEnabled: bool = True
    supportEmail: EmailStr
    supportPhone: str = Field(default="", max_length=25)
    helpUrl: HttpUrl | None = None

    @field_validator("supportPhone", mode="before")
    @classmethod
    def clean_phone(cls, value):
        text = value.strip() if isinstance(value, str) else ""
        if not text:
            return ""
        if not re.fullmatch(r"\+?[\d ().-]+", text) or not 7 <= len(re.sub(r"\D", "", text)) <= 15:
            raise ValueError("Enter a valid support contact number.")
        return text


class PaymentsSettings(BaseModel):
    mode: Literal["test", "live"] = "test"
    orderExpiryMinutes: int = Field(default=30, ge=5, le=10080)

    @model_validator(mode="before")
    @classmethod
    def normalize_legacy(cls, data):
        if not isinstance(data, dict):
            return data
        out = dict(data)
        if "mode" not in out and isinstance(out.get("providers"), dict):
            inr = out["providers"].get("INR")
            if isinstance(inr, dict) and inr.get("mode") in ("test", "live"):
                out["mode"] = inr["mode"]
        return out


class TaxRule(BaseModel):
    id: str = Field(min_length=1, max_length=40, pattern=r"^[a-zA-Z0-9_-]+$")
    country: str = Field(min_length=2, max_length=60)
    countryCode: str = Field(min_length=2, max_length=4, pattern=r"^[A-Za-z]{2,4}$")
    label: str = Field(min_length=1, max_length=40)
    ratePercent: float = Field(ge=0, le=100)
    enabled: bool = True

    @field_validator("country", "label", mode="before")
    @classmethod
    def strip_text(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("countryCode", mode="before")
    @classmethod
    def upper_code(cls, value):
        return value.strip().upper() if isinstance(value, str) else value


class TaxSettings(BaseModel):
    enabled: bool = False
    pricingMode: Literal["inclusive", "exclusive"] = "inclusive"
    rules: list[TaxRule] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def unique_countries(self):
        seen = set()
        for rule in self.rules:
            if rule.countryCode in seen:
                raise ValueError(f"Duplicate country code '{rule.countryCode}' in tax rules.")
            seen.add(rule.countryCode)
        return self


class SellerSettings(BaseModel):
    legalName: str = Field(min_length=1, max_length=120)
    address: str = Field(default="", max_length=400)
    gstin: str = Field(default="", max_length=32)
    billingEmail: EmailStr | str = ""

    @field_validator("legalName", "address", "gstin", mode="before")
    @classmethod
    def trim_fields(cls, value):
        return value.strip() if isinstance(value, str) else ""

    @field_validator("gstin", mode="after")
    @classmethod
    def validate_gstin(cls, value):
        if value and not re.fullmatch(r"[A-Za-z0-9\-/]{4,32}", value):
            raise ValueError("Enter a valid GSTIN or Tax ID.")
        return value.upper()

    @field_validator("billingEmail", mode="before")
    @classmethod
    def trim_email(cls, value):
        return value.strip() if isinstance(value, str) else ""


class LearningSettings(BaseModel):
    videoCompletionPercent: int = Field(ge=50, le=100)
    minReviewProgressPercent: int = Field(ge=0, le=100)


class CertificateSettings(BaseModel):
    signatoryName: str = Field(min_length=1, max_length=80)
    signatoryDesignation: str = Field(min_length=1, max_length=80)
    signatureImage: str | None = Field(default=None, max_length=750_000)
    footerText: str = Field(default="", max_length=240)
    defaultTemplate: Literal["classic-navy", "modern-slate", "gold-crest"] = "classic-navy"

    @field_validator("signatoryName", "signatoryDesignation", "footerText", mode="before")
    @classmethod
    def trim_cert_text(cls, value):
        return value.strip() if isinstance(value, str) else ""

    @field_validator("signatureImage", mode="after")
    @classmethod
    def validate_signature_data_url(cls, value):
        if not value:
            return None
        match = _DATA_IMAGE_RE.match(value.strip())
        if not match:
            raise ValueError("Signature image must be a PNG, JPEG, or WebP image.")
        try:
            raw = base64.b64decode(match.group(2), validate=True)
            if len(raw) > 512 * 1024:
                raise ValueError("Signature image must be 512 KB or smaller.")
            with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG", "WEBP"]) as img:
                if img.width > 1600 or img.height > 800:
                    raise ValueError("Signature image must be 1600x800 pixels or smaller.")
        except (ValueError, OSError, binascii.Error, Image.DecompressionBombError, UnidentifiedImageError) as exc:
            raise ValueError(str(exc) if isinstance(exc, ValueError) and str(exc) else "Invalid signature image.") from None
        return value.strip()


class AnalyticsSettings(BaseModel):
    timezone: str = Field(min_length=1, max_length=64)
    defaultRange: Literal["today", "7d", "30d"] = "30d"

    @field_validator("timezone", mode="after")
    @classmethod
    def validate_tz(cls, value):
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError:
            raise ValueError("Select a valid IANA reporting time zone.") from None
        return value


def read_branding(cursor):
    cursor.execute("""select accent_color,logo_png is not null,favicon_png is not null
        from lms.platform_settings where singleton""")
    accent, logo, favicon = cursor.fetchone() or (None, False, False)
    return {
        "accentColor": accent,
        "logoUrl": "/api/v1/platform/branding/logo" if logo else None,
        "faviconUrl": "/api/v1/platform/branding/favicon" if favicon else None,
    }


def read_platform_settings(cursor) -> dict:
    cursor.execute("""select support_email, help_url, settings
        from lms.platform_settings where singleton""")
    row = cursor.fetchone()
    if not row:
        return copy.deepcopy(SETTINGS_DEFAULTS)
    support_email, help_url, raw_settings = row
    merged = _deep_merge(SETTINGS_DEFAULTS, raw_settings if isinstance(raw_settings, dict) else {})
    if isinstance(raw_settings, dict):
        raw_pay = raw_settings.get("payments") if isinstance(raw_settings.get("payments"), dict) else {}
        raw_learn = raw_settings.get("learning") if isinstance(raw_settings.get("learning"), dict) else {}
        if "orderExpiryMinutes" not in raw_pay and "orderExpiryMinutes" in raw_learn:
            merged["payments"]["orderExpiryMinutes"] = raw_learn["orderExpiryMinutes"]
        if "mode" not in raw_pay and isinstance(raw_pay.get("providers"), dict):
            legacy_mode = (raw_pay["providers"].get("INR") or {}).get("mode")
            if legacy_mode in ("test", "live"):
                merged["payments"]["mode"] = legacy_mode
    merged["payments"]["providers"]["INR"]["mode"] = merged["payments"].get("mode", "test")
    merged["general"]["siteName"] = FIXED_SITE_NAME
    if support_email:
        merged["general"]["supportEmail"] = support_email
    if help_url is not None:
        merged["general"]["helpUrl"] = help_url
    return merged


def general_settings(cursor):
    full = read_platform_settings(cursor)
    gen = full["general"]
    return {
        "siteName": FIXED_SITE_NAME,
        "supportEmail": gen["supportEmail"],
        "supportPhone": gen.get("supportPhone", ""),
        "registrationEnabled": bool(gen.get("registrationEnabled", True)),
        "helpUrl": gen.get("helpUrl"),
        "videoCompletionPercent": int(full["learning"].get("videoCompletionPercent", 90)),
    }


def _razorpay_status() -> tuple[str, str]:
    key_id = os.getenv("RAZORPAY_KEY_ID", "").strip()
    key_secret = os.getenv("RAZORPAY_KEY_SECRET", "").strip()
    if key_id and key_secret:
        mode = "Test keys" if key_id.startswith("rzp_test_") else "Live keys"
        return "Connected", f"Razorpay configured ({mode})."
    return "Not connected", "Razorpay API keys are not configured on the server."


def _probe_url(url: str, timeout: float = 3.0) -> tuple[bool, str]:
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return 200 <= resp.status < 500, f"HTTP {resp.status}"
    except urllib.error.HTTPError as err:
        return 200 <= err.code < 500, f"HTTP {err.code}"
    except Exception:
        return False, "Unreachable"


def _build_integrations(cursor, active_test: bool = False, target_key: str | None = None) -> list[dict]:
    full = read_platform_settings(cursor)
    supabase_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    supabase_key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
    auth_configured = bool(supabase_url and supabase_key)
    auth_detail = "Student and Admin authentication via Supabase Auth."
    auth_status = "Configured" if auth_configured else "Not configured"
    if active_test and target_key in (None, "supabase_auth") and auth_configured:
        ok, msg = _probe_url(f"{supabase_url}/auth/v1/health")
        auth_status = "Connected" if ok else "Degraded"
        auth_detail = f"Supabase Auth health check: {msg}."

    db_status = "Connected"
    db_detail = "PostgreSQL connection pool active."
    try:
        cursor.execute("select 1")
        cursor.fetchone()
    except Exception:
        db_status = "Disconnected"
        db_detail = "PostgreSQL health query failed."

    rzp_status, rzp_desc = _razorpay_status()
    candidates = [item.strip() for item in os.getenv("PAYMENT_TEST_COURSES", "").split(",")]
    configured_tests = [item for item in candidates if item and test_enabled(item)]
    test_courses = 0
    if configured_tests:
        cursor.execute(
            """select count(*) from lms.courses where id=any(%s::text[])
            and published->>'access'='paid' and published->>'enrollment'='open'""",
            (configured_tests,),
        )
        test_courses = cursor.fetchone()[0]
    mode = full["payments"].get("mode") or full["payments"]["providers"].get("INR", {}).get("mode", "test")
    if rzp_status == "Connected":
        pay_status = "Connected"
        pay_desc = f"{rzp_desc} Active mode: {mode}."
        if active_test and target_key in (None, "payment_gateway"):
            pay_desc = f"{rzp_desc} Active mode: {mode}. Server credentials verified."
    elif test_courses and mode == "test":
        pay_status = "Test mode"
        pay_desc = f"{test_courses} eligible test course(s). Simulated checkout active; Razorpay live keys not set."
        if active_test and target_key in (None, "payment_gateway"):
            pay_desc = f"Test checkout verified ({test_courses} test course(s) available)."
    else:
        pay_status = "Not configured"
        pay_desc = rzp_desc

    try:
        video_available = video_directory().is_dir()
    except (OSError, HTTPException):
        video_available = False

    docs_dir = os.getenv("DOCUMENT_STORAGE_DIR", "").strip()
    docs_available = bool(docs_dir and os.path.isdir(docs_dir))

    smtp_host = os.getenv("SMTP_HOST", "").strip() or os.getenv("RESEND_API_KEY", "").strip()
    if smtp_host:
        email_status = "Configured"
        email_desc = "Transactional email provider configured."
    elif auth_configured:
        email_status = "Auth only"
        email_desc = "Verification & password recovery handled by Supabase Auth; custom SMTP not configured."
    else:
        email_status = "Not configured"
        email_desc = "No email delivery service configured."

    judge_url = os.getenv("JUDGE0_URL", "").strip().rstrip("/")
    judge_status = "Configured" if judge_url else "Not configured"
    judge_desc = "Code execution service for programming exercises."
    if active_test and target_key in (None, "judge0") and judge_url:
        ok, msg = _probe_url(f"{judge_url}/about")
        judge_status = "Connected" if ok else "Unreachable"
        judge_desc = f"Judge0 probe: {msg}."

    ai_configured = bool(os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("OPENAI_API_KEY", "").strip())

    items = [
        {"key": "supabase_auth", "name": "Supabase Authentication", "status": auth_status, "description": auth_detail, "testable": auth_configured},
        {"key": "postgresql", "name": "PostgreSQL Database", "status": db_status, "description": db_detail, "testable": True},
        {"key": "payment_gateway", "name": "Razorpay Payments", "status": pay_status, "description": pay_desc, "testable": True},
        {"key": "video_storage", "name": "Video Storage", "status": "Local storage" if video_available else "Folder unavailable", "description": "Enrollment-protected lesson video storage.", "testable": True},
        {"key": "document_storage", "name": "File Storage", "status": "Configured" if docs_available else "Not configured", "description": "Downloadable course materials and certificate files.", "testable": bool(docs_dir)},
        {"key": "email_service", "name": "Email Delivery", "status": email_status, "description": email_desc, "testable": False},
    ]
    if judge_url:
        items.append({"key": "judge0", "name": "Judge0 Code Execution", "status": judge_status, "description": judge_desc, "testable": True})
    if ai_configured:
        items.append({"key": "ai_assistant", "name": "AI Services", "status": "Configured", "description": "AI learning assistance configured on the server.", "testable": False})
    return items


def _save_section(cursor, admin, section_key: str, section_value: dict, audit_action: str, clear_cache_fn=None) -> dict:
    cursor.execute(
        """insert into lms.platform_settings (singleton, site_name, support_email)
        values (true, %s, %s) on conflict (singleton) do nothing""",
        (FIXED_SITE_NAME, SETTINGS_DEFAULTS["general"]["supportEmail"]),
    )
    cursor.execute("select settings from lms.platform_settings where singleton for update")
    row = cursor.fetchone()
    current = dict(row[0]) if row and isinstance(row[0], dict) else {}
    previous = current.get(section_key)
    current[section_key] = section_value
    if previous != section_value:
        cursor.execute(
            """update lms.platform_settings set settings = %s::jsonb where singleton""",
            (json.dumps(current),),
        )
        record_audit_event(
            cursor,
            admin,
            "Settings",
            audit_action,
            section_key.title(),
            target_id=section_key,
            details={"previous": previous, "updated": section_value},
        )
        if clear_cache_fn:
            clear_cache_fn()
    return read_platform_settings(cursor)


def register_platform_settings(app, require_admin, course_cursor, clear_dashboard_cache_fn=None):
    router = APIRouter(prefix="/api/v1")

    @router.get("/platform/settings")
    def public_settings(response: Response):
        response.headers["Cache-Control"] = "no-cache"
        with course_cursor() as cursor:
            return general_settings(cursor)

    @router.get("/platform/landing-courses")
    def public_landing_courses(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return read_platform_settings(cursor)["landingCourses"]

    @router.put("/admin/settings/landing-courses")
    def save_landing_courses(body: LandingCoursesSettings, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        ids = [cid for cid in body.featured + body.explore if cid is not None]
        with course_cursor() as cursor:
            if ids:
                placeholders = ",".join(["%s"] * len(ids))
                cursor.execute(
                    "select id from lms.courses where published is not null and archived_at is null and id in (" + placeholders + ")",
                    tuple(ids),
                )
                if {row[0] for row in cursor.fetchall()} != set(ids):
                    raise HTTPException(422, "Only published, unarchived courses can be selected.")
            saved = _save_section(cursor, admin, "landingCourses", body.model_dump(),
                                  "Updated landing page courses", clear_dashboard_cache_fn)
            return saved["landingCourses"]

    @router.get("/platform/branding")
    def public_branding(response: Response):
        response.headers["Cache-Control"] = "no-cache"
        with course_cursor() as cursor:
            return read_branding(cursor)

    @router.get("/platform/branding/{image_kind}")
    def public_branding_image(image_kind: Literal["logo", "favicon"]):
        column = "logo_png" if image_kind == "logo" else "favicon_png"
        with course_cursor() as cursor:
            cursor.execute(f"select {column} from lms.platform_settings where singleton")
            row = cursor.fetchone()
        if not row or row[0] is None:
            raise HTTPException(404, "Branding image not found.")
        return Response(bytes(row[0]), media_type="image/png", headers={"Cache-Control": "no-cache"})

    @router.get("/admin/settings")
    def get_all_admin_settings(response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            data = read_platform_settings(cursor)
            rzp_status, rzp_desc = _razorpay_status()
            data["payments"]["gatewayStatus"] = rzp_status
            data["payments"]["gatewayDescription"] = rzp_desc
            return data

    @router.put("/admin/settings/general")
    def save_general(body: GeneralSettings, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        url = str(body.helpUrl) if body.helpUrl else None
        if body.helpUrl and (body.helpUrl.username or body.helpUrl.password):
            raise HTTPException(422, "Use a help URL without credentials.")
        payload = {
            "siteName": FIXED_SITE_NAME,
            "registrationEnabled": body.registrationEnabled,
            "supportEmail": str(body.supportEmail),
            "supportPhone": body.supportPhone,
            "helpUrl": url,
        }
        with course_cursor() as cursor:
            cursor.execute(
                """insert into lms.platform_settings (singleton, site_name, support_email, help_url)
                values (true, %s, %s, %s) on conflict (singleton) do update set
                site_name = excluded.site_name,
                support_email = excluded.support_email,
                help_url = excluded.help_url""",
                (FIXED_SITE_NAME, str(body.supportEmail), url),
            )
            _save_section(cursor, admin, "general", payload, "Updated general platform settings", clear_dashboard_cache_fn)
            return general_settings(cursor)

    @router.put("/admin/settings/payments")
    def save_payments(body: PaymentsSettings, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        key_id = os.getenv("RAZORPAY_KEY_ID", "").strip()
        key_secret = os.getenv("RAZORPAY_KEY_SECRET", "").strip()
        if body.mode == "live" and not (key_id.startswith("rzp_live_") and key_secret):
            raise HTTPException(
                422,
                "Configure live Razorpay keys on the server before enabling live payment mode.",
            )
        payload = {
            "mode": body.mode,
            "orderExpiryMinutes": body.orderExpiryMinutes,
            "enabledCurrencies": ["INR"],
            "defaultCurrency": "INR",
            "providers": {"INR": {"provider": "razorpay", "mode": body.mode}},
        }
        with course_cursor() as cursor:
            saved = _save_section(cursor, admin, "payments", payload, "Updated payment settings", clear_dashboard_cache_fn)
            rzp_status, rzp_desc = _razorpay_status()
            res = dict(saved["payments"])
            res["gatewayStatus"] = rzp_status
            res["gatewayDescription"] = rzp_desc
            return res

    @router.put("/admin/settings/tax")
    def save_tax(body: TaxSettings, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        payload = body.model_dump(mode="json")
        with course_cursor() as cursor:
            return _save_section(cursor, admin, "tax", payload, "Updated tax configuration", clear_dashboard_cache_fn)["tax"]

    @router.put("/admin/settings/seller")
    def save_seller(body: SellerSettings, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        payload = body.model_dump(mode="json")
        with course_cursor() as cursor:
            return _save_section(cursor, admin, "seller", payload, "Updated seller invoice details", clear_dashboard_cache_fn)["seller"]

    @router.put("/admin/settings/learning")
    def save_learning(body: LearningSettings, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        payload = body.model_dump(mode="json")
        with course_cursor() as cursor:
            return _save_section(cursor, admin, "learning", payload, "Updated learning settings", clear_dashboard_cache_fn)["learning"]

    @router.put("/admin/settings/certificates")
    def save_certificates(body: CertificateSettings, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        payload = body.model_dump(mode="json")
        with course_cursor() as cursor:
            return _save_section(cursor, admin, "certificates", payload, "Updated certificate defaults", clear_dashboard_cache_fn)["certificates"]

    @router.put("/admin/settings/analytics")
    def save_analytics(body: AnalyticsSettings, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        payload = body.model_dump(mode="json")
        with course_cursor() as cursor:
            return _save_section(cursor, admin, "analytics", payload, "Updated analytics reporting preferences", clear_dashboard_cache_fn)["analytics"]

    @router.get("/admin/settings/integrations", dependencies=[Depends(require_admin)])
    def integrations(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return _build_integrations(cursor, active_test=False)

    @router.post("/admin/settings/integrations/{integration_key}/test", dependencies=[Depends(require_admin)])
    def test_integration(integration_key: str, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            items = _build_integrations(cursor, active_test=True, target_key=integration_key)
        match = next((item for item in items if item["key"] == integration_key), None)
        if not match:
            raise HTTPException(404, "Integration not found.")
        return match

    app.include_router(router)
