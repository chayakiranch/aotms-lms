import base64
import json
import os
import re
import time
from datetime import datetime
from threading import Lock
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

SENSITIVE_KEYS = {
    "password",
    "currentpassword",
    "newpassword",
    "token",
    "access_token",
    "refresh_token",
    "secret",
    "api_key",
    "apikey",
    "razorpay_key_secret",
    "signature",
    "authorization",
    "cookie",
    "credential",
    "otp",
    "totp",
    "qr_code",
}

CATEGORY_ALIASES = {
    "Course": "Courses",
    "Category": "Categories",
    "Enrollment": "Enrollments",
    "Order": "Orders",
    "Refund": "Refunds",
    "Certificate": "Certificates",
    "Coupon": "Coupons",
    "Account": "Accounts",
    "Commerce": "Coupons",
}

ENTITY_TYPE_BY_CATEGORY = {
    "Accounts": "user",
    "Security": "security",
    "Enrollments": "enrollment",
    "Courses": "course",
    "Categories": "category",
    "Grading": "grading",
    "Orders": "order",
    "Refunds": "refund",
    "Certificates": "certificate",
    "Coupons": "coupon",
    "Moderation": "moderation",
    "Settings": "settings",
}

_FAILED_LOGIN_RATE: dict[str, list[float]] = {}
_FAILED_LOGIN_LOCK = Lock()


def _allow_failed_login_log(ip: str) -> bool:
    now = time.monotonic()
    with _FAILED_LOGIN_LOCK:
        stamps = [t for t in _FAILED_LOGIN_RATE.get(ip, []) if now - t < 60.0]
        if len(stamps) >= 10:
            _FAILED_LOGIN_RATE[ip] = stamps
            return False
        stamps.append(now)
        _FAILED_LOGIN_RATE[ip] = stamps
        return True


def sanitize_audit_data(value):
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        if value.startswith("data:image/"):
            return "[image data]"
        return value[:500]
    if isinstance(value, list):
        return [sanitize_audit_data(item) for item in value[:30]]
    if isinstance(value, dict):
        cleaned = {}
        for k, v in value.items():
            key_str = str(k)
            if isinstance(v, str) and v.startswith("data:image/"):
                cleaned[key_str] = "[image data]"
                continue
            lowered = key_str.lower().replace("-", "_")
            if any(tok in lowered for tok in SENSITIVE_KEYS):
                continue
            cleaned[key_str] = sanitize_audit_data(v)
        return cleaned
    return str(value)[:300]


def normalize_category(category: str | None) -> str:
    raw = (category or "System").strip()
    return CATEGORY_ALIASES.get(raw, raw)


def _derive_action_key(category: str, action: str) -> str:
    prefix = ENTITY_TYPE_BY_CATEGORY.get(category, category.lower())
    slug = re.sub(r"[^a-z0-9]+", "_", action.lower()).strip("_")
    return f"{prefix}.{slug[:48]}" if slug else f"{prefix}.event"


def _actor_fields(admin, explicit_role: str | None = None) -> tuple[str, str | None, str | None, str]:
    if admin is None:
        return ("System", None, "System", explicit_role or "system")
    if not isinstance(admin, dict):
        return ("System", None, "System", explicit_role or "system")
    role = explicit_role or str(admin.get("role") or ("system" if admin.get("system") else "admin"))
    # FIX: USER-ROLES — owner actions appear in the admin audit log.
    if role == "owner":
        role = "admin"
    if role == "system":
        return ("System", None, "System", "system")
    actor = str(admin.get("email") or admin.get("id") or "Admin")
    actor_id = str(admin["id"]) if admin.get("id") else None
    account = admin.get("account") if isinstance(admin.get("account"), dict) else {}
    actor_name = admin.get("name") or account.get("name") or None
    return (actor, actor_id, str(actor_name) if actor_name else None, role)


def record_audit_event(
    cursor,
    admin,
    category: str,
    action: str,
    target: str,
    *,
    target_id: str | None = None,
    entity_type: str | None = None,
    entity_name: str | None = None,
    action_key: str | None = None,
    actor_role: str | None = None,
    details: dict | None = None,
    outcome: str = "success",
    dedup_seconds: int = 0,
) -> None:
    norm_cat = normalize_category(category)
    actor, actor_id, actor_name, role = _actor_fields(admin, actor_role)
    clean_target = (str(target or "—"))[:300]
    clean_target_id = str(target_id)[:160] if target_id is not None else None
    clean_entity_type = (entity_type or ENTITY_TYPE_BY_CATEGORY.get(norm_cat, norm_cat.lower()))[:60]
    clean_entity_name = (str(entity_name or clean_target))[:200]
    clean_action_key = (action_key or _derive_action_key(norm_cat, action))[:100]
    clean_outcome = "failure" if outcome == "failure" else "success"
    clean_details = json.dumps(sanitize_audit_data(details)) if details else None

    if dedup_seconds > 0:
        cursor.execute(
            """select 1 from lms.admin_events
               where actor = %s and category = %s and action = %s
                 and created_at >= now() - (%s || ' seconds')::interval
               limit 1""",
            (actor, norm_cat, action, dedup_seconds),
        )
        if cursor.fetchone():
            return

    cursor.execute(
        """insert into lms.admin_events
           (actor, actor_id, actor_name, actor_role, category, action, action_key,
            target, target_id, entity_type, entity_name, details, outcome)
           values (%s, %s::uuid, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s)""",
        (
            actor,
            actor_id,
            actor_name,
            role,
            norm_cat,
            action,
            clean_action_key,
            clean_target,
            clean_target_id,
            clean_entity_type,
            clean_entity_name,
            clean_details,
            clean_outcome,
        ),
    )


def _mask_email(raw: str) -> str:
    text = raw.strip()
    if "@" not in text:
        return "Unknown account"
    local, domain = text.split("@", 1)
    prefix = local[:2] if len(local) > 2 else local[:1]
    return f"{prefix}***@{domain}"[:120]


def _read_reporting_timezone(cursor) -> str:
    try:
        cursor.execute("select settings->'analytics'->>'timezone' from lms.platform_settings where singleton")
        row = cursor.fetchone()
        if row and row[0]:
            return str(row[0])
    except Exception:
        pass
    return "Asia/Kolkata"


def _parse_cursor(cursor_str: str | None) -> tuple[datetime, int] | None:
    if not cursor_str or "|" not in cursor_str:
        return None
    ts_part, id_part = cursor_str.split("|", 1)
    try:
        ts = datetime.fromisoformat(ts_part.replace("Z", "+00:00"))
        ev_id = int(id_part)
        return (ts, ev_id)
    except Exception:
        raise HTTPException(422, "Invalid pagination cursor.") from None


def _friendly_actor_name(display_name: str | None, actor_val: str | None, role: str | None) -> str:
    if role == "system" or actor_val == "System":
        return "System"
    cand = (display_name or "").strip()
    if cand and "@" not in cand and not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f-]{27}", cand, re.IGNORECASE):
        return cand
    raw = (actor_val or "").strip()
    if "@" in raw:
        return raw.split("@", 1)[0]
    if re.fullmatch(r"[0-9a-f]{8}-[0-9a-f-]{27}", raw, re.IGNORECASE):
        return "Administrator"
    return raw or "Administrator"


def _actor_role_scope(role: str | None, admin: dict) -> tuple[str, tuple]:
    if not role:
        return "", ()
    # Older rows defaulted to admin before actor roles were recorded. Verify the
    # configured administrator's identity when showing the admin-only view.
    identity = "(e.actor_id::text = %s or lower(e.actor) = lower(%s))"
    if role == "admin":
        return "e.actor_role = %s and " + identity, (role, str(admin["id"]), admin.get("email") or "")
    return ("e.actor_role = %s and not coalesce(" + identity + ", false)",
            (role, str(admin["id"]), admin.get("email") or ""))


class SecurityEventInput(BaseModel):
    eventType: Literal[
        "password_changed",
        "email_change_requested",
        "mfa_enabled",
        "mfa_disabled",
    ]
    detail: str | None = Field(default=None, max_length=200)


class FailedLoginInput(BaseModel):
    email: str = Field(default="", max_length=200)
    reason: str = Field(default="Invalid credentials", max_length=160)


_SECURITY_EVENT_MAP = {
    "password_changed": ("Updated account password", "Account Security", "security.password_change"),
    "email_change_requested": ("Requested email change verification", "Account Email", "security.email_change"),
    "mfa_enabled": ("Enabled two-factor authentication", "Two-Factor Authentication", "security.mfa_enable"),
    "mfa_disabled": ("Disabled two-factor authentication", "Two-Factor Authentication", "security.mfa_disable"),
}


def register_audit_routes(app, require_admin, course_cursor):
    router = APIRouter(prefix="/api/v1")

    @router.get("/admin/audit/filters")
    def audit_filters(response: Response, actorRole: Literal["admin", "student"] | None = None,
                      admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        role_clause, role_args = _actor_role_scope(actorRole, admin)
        role_where = " where " + role_clause if role_clause else ""
        with course_cursor() as cursor:
            tz = _read_reporting_timezone(cursor)
            cursor.execute(
                """select distinct on (coalesce(e.actor_id::text, e.actor))
                       coalesce(e.actor_id::text, e.actor) as actor_key,
                       e.actor,
                       e.actor_role,
                       coalesce(nullif(p.name, ''), nullif(e.actor_name, ''),
                           nullif(u.raw_user_meta_data->>'full_name', ''),
                           nullif(u.raw_user_meta_data->>'name', ''),
                           e.actor) as display_name
                   from lms.admin_events e
                   left join auth.users u on (e.actor_id = u.id or lower(e.actor) = lower(u.email))
                   left join lms.account_profiles p on p.user_id = u.id"""
                + role_where + " order by coalesce(e.actor_id::text, e.actor), e.created_at desc",
                role_args,
            )
            actors = [
                {
                    "value": actor_key,
                    "label": _friendly_actor_name(display_name, actor_val, role),
                    "role": role or "admin",
                }
                for actor_key, actor_val, role, display_name in cursor.fetchall()
            ]
            cursor.execute("select distinct category, action, action_key from lms.admin_events e"
                           + role_where + " order by category, action", role_args)
            actions = [
                {
                    "category": normalize_category(category),
                    "action": action,
                    "actionKey": action_key or _derive_action_key(normalize_category(category), action),
                }
                for category, action, action_key in cursor.fetchall()
            ]
            cursor.execute("select distinct entity_type from lms.admin_events e"
                           + (role_where + " and" if actorRole else " where")
                           + " entity_type is not null order by entity_type", role_args)
            entity_types = [row[0] for row in cursor.fetchall() if row[0]]
        return {"actors": actors, "actions": actions, "entityTypes": entity_types, "timezone": tz}

    @router.get("/admin/audit/actors/{user_id}/avatar", dependencies=[Depends(require_admin)])
    def actor_avatar(user_id: UUID):
        with course_cursor() as cursor:
            cursor.execute("select photo from lms.account_profiles where user_id = %s::uuid", (str(user_id),))
            row = cursor.fetchone()
        if not row or not row[0]:
            raise HTTPException(404, "Avatar not found.")
        raw = str(row[0])
        match = re.match(r"^data:image/(png|jpeg|webp);base64,(.+)$", raw, re.IGNORECASE | re.DOTALL)
        if not match:
            raise HTTPException(404, "Avatar not found.")
        fmt = match.group(1).lower()
        data = base64.b64decode(match.group(2))
        return Response(data, media_type=f"image/{fmt}", headers={"Cache-Control": "private, max-age=300"})

    @router.get("/admin/audit")
    def audit_report(
        response: Response,
        start: datetime | None = None,
        end: datetime | None = None,
        actor: str | None = Query(default=None, max_length=400),
        actorRole: Literal["admin", "student"] | None = None,
        category: str | None = Query(default=None, max_length=100),
        action: str | None = Query(default=None, max_length=200),
        entityType: str | None = Query(default=None, max_length=80),
        entityId: str | None = Query(default=None, max_length=160),
        target: str | None = Query(default=None, max_length=200),
        outcome: Literal["success", "failure"] | None = None,
        search: str | None = Query(default=None, max_length=200),
        cursor: str | None = Query(default=None, max_length=100),
        limit: int = Query(default=30, ge=1, le=100),
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        if any(value is not None and value.utcoffset() is None for value in (start, end)):
            raise HTTPException(422, "Dates must include a time zone.")
        if start and end and start >= end:
            raise HTTPException(422, "Choose a valid date range.")
        parsed_cursor = _parse_cursor(cursor)

        conditions, args = [], []
        role_clause, role_args = _actor_role_scope(actorRole, admin)
        if role_clause:
            conditions.append("(" + role_clause + ")")
            args.extend(role_args)
        if start:
            conditions.append("e.created_at >= %s")
            args.append(start)
        if end:
            conditions.append("e.created_at < %s")
            args.append(end)
        if actor:
            conditions.append("(e.actor_id::text = %s or e.actor = %s)")
            args.extend([actor, actor])
        if category and category != "all":
            aliases = [k for k, v in CATEGORY_ALIASES.items() if v == category] + [category]
            conditions.append("e.category = any(%s::text[])")
            args.append(aliases)
        if action:
            conditions.append("(e.action = %s or e.action_key = %s)")
            args.extend([action, action])
        if entityType:
            conditions.append("lower(coalesce(e.entity_type, '')) = lower(%s)")
            args.append(entityType.strip())
        if entityId:
            conditions.append("(strpos(lower(coalesce(e.target_id, '')), lower(%s)) > 0 or strpos(lower(coalesce(e.target, '')), lower(%s)) > 0)")
            args.extend([entityId.strip(), entityId.strip()])
        if target:
            conditions.append("(strpos(lower(e.target), lower(%s)) > 0 or strpos(lower(coalesce(e.target_id, '')), lower(%s)) > 0 or strpos(lower(coalesce(e.entity_name, '')), lower(%s)) > 0)")
            args.extend([target.strip(), target.strip(), target.strip()])
        if outcome:
            conditions.append("e.outcome = %s")
            args.append(outcome)
        if search and search.strip():
            s = search.strip()
            conditions.append("strpos(lower(concat_ws(' ', e.actor, coalesce(e.actor_name, ''), e.category, e.action, coalesce(e.action_key, ''), e.target, coalesce(e.target_id, ''), coalesce(e.entity_type, ''), coalesce(e.entity_name, ''))), lower(%s)) > 0")
            args.append(s)

        base_where = " where " + " and ".join(conditions) if conditions else ""
        cursor_clause = ""
        page_args = list(args)
        if parsed_cursor:
            cursor_clause = (" and " if conditions else " where ") + "(e.created_at, e.id) < (%s::timestamptz, %s::bigint)"
            page_args.extend([parsed_cursor[0], parsed_cursor[1]])

        with course_cursor() as db_cur:
            tz = _read_reporting_timezone(db_cur)
            db_cur.execute("select count(*) from lms.admin_events e" + base_where, tuple(args))
            total = db_cur.fetchone()[0]

            db_cur.execute(
                """select e.id, e.actor, e.actor_id, e.actor_role,
                          coalesce(nullif(p.name, ''), nullif(e.actor_name, ''),
                              nullif(u.raw_user_meta_data->>'full_name', ''),
                              nullif(u.raw_user_meta_data->>'name', ''),
                              e.actor) as display_name,
                          (p.photo is not null and p.photo <> '') as has_photo,
                          u.id as resolved_uid,
                          e.category, e.action, e.action_key, e.target, e.target_id,
                          e.entity_type, e.entity_name, e.details, e.outcome, e.created_at
                   from lms.admin_events e
                   left join auth.users u on (e.actor_id = u.id or lower(e.actor) = lower(u.email))
                   left join lms.account_profiles p on p.user_id = u.id"""
                + base_where
                + cursor_clause
                + """ order by e.created_at desc, e.id desc limit %s""",
                (*page_args, limit + 1),
            )
            rows = db_cur.fetchall()

        has_more = len(rows) > limit
        sliced = rows[:limit]
        events = []
        for row in sliced:
            (
                event_id, actor_val, actor_id, actor_role, display_name,
                has_photo, resolved_uid, group, operation, action_key,
                target_val, target_id, entity_type, entity_name, details,
                ev_outcome, when,
            ) = row
            norm_cat = normalize_category(group)
            uid_for_avatar = str(actor_id or resolved_uid) if (actor_id or resolved_uid) else None
            events.append({
                "id": str(event_id),
                "actor": actor_val,
                "actorId": str(actor_id or resolved_uid) if (actor_id or resolved_uid) else None,
                "actorName": _friendly_actor_name(display_name, actor_val, actor_role),
                "actorRole": actor_role or "admin",
                "actorAvatarUrl": f"/api/v1/admin/audit/actors/{uid_for_avatar}/avatar" if (has_photo and uid_for_avatar) else None,
                "category": norm_cat,
                "action": operation,
                "actionKey": action_key or _derive_action_key(norm_cat, operation),
                "target": target_val,
                "targetId": target_id,
                "entityType": entity_type or ENTITY_TYPE_BY_CATEGORY.get(norm_cat, norm_cat.lower()),
                "entityName": entity_name or target_val,
                "details": details if isinstance(details, dict) else None,
                "outcome": ev_outcome or "success",
                "time": when,
            })

        next_cursor = None
        if has_more and sliced:
            last = sliced[-1]
            next_cursor = f"{last[16].isoformat()}|{last[0]}"

        return {
            "events": events,
            "total": total,
            "nextCursor": next_cursor,
            "hasMore": has_more,
            "timezone": tz,
        }

    @router.post("/admin/security-events", status_code=204)
    def record_security_event(
        body: SecurityEventInput,
        response: Response,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        action_label, default_target, action_key = _SECURITY_EVENT_MAP[body.eventType]
        with course_cursor() as cursor:
            if body.eventType == "password_changed":
                # A client report cannot prove a password change occurred.
                return
            elif body.eventType == "email_change_requested":
                cursor.execute("select email_change from auth.users where id = %s::uuid", (admin["id"],))
                row = cursor.fetchone()
                if not row or not row[0]:
                    raise HTTPException(409, "No pending verified email change found.")
            elif body.eventType == "mfa_enabled":
                cursor.execute("select 1 from auth.mfa_factors where user_id = %s::uuid and status = 'verified' limit 1", (admin["id"],))
                if not cursor.fetchone():
                    raise HTTPException(409, "No verified MFA factor found.")
            elif body.eventType == "mfa_disabled":
                cursor.execute("select 1 from auth.mfa_factors where user_id = %s::uuid and status = 'verified' limit 1", (admin["id"],))
                if cursor.fetchone():
                    raise HTTPException(409, "Verified MFA factor is still active.")

            record_audit_event(
                cursor,
                admin,
                "Security",
                action_label,
                default_target,
                target_id=admin.get("id"),
                entity_type="security",
                action_key=action_key,
                details={"summary": body.detail or action_label},
                dedup_seconds=30 if body.eventType == "password_changed" else 10,
            )

    @router.post("/auth/admin-failed-login", status_code=204)
    def record_failed_admin_login(
        body: FailedLoginInput,
        request: Request,
        response: Response,
    ):
        response.headers["Cache-Control"] = "no-store"
        client_ip = request.client.host if request.client else "unknown"
        if not _allow_failed_login_log(client_ip):
            return
        masked = _mask_email(body.email)
        with course_cursor() as cursor:
            cursor.execute("""select u.id from auth.users u join lms.user_roles r on r.user_id=u.id
                where lower(u.email)=lower(%s) and u.deleted_at is null""", (body.email.strip(),))
            row = cursor.fetchone()
            if not row:
                return
            admin_id = str(row[0])
            record_audit_event(
                cursor,
                {"email": masked, "id": admin_id, "role": "admin"},
                "Security",
                "Unverified sign-in failure report",
                "Admin Portal Sign-In",
                target_id=admin_id,
                entity_type="security",
                action_key="security.login_failed",
                details={"summary": "Client-reported sign-in failure; authentication outcome not independently verified.", "sourceIp": client_ip},
                outcome="failure",
                dedup_seconds=10,
            )

    app.include_router(router)
