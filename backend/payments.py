import os
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from accounts import ACCOUNT_NAME
from audit_log import record_audit_event
from courses import CourseId

ORDER_FIELDS = """o.id,o.user_id,o.course_id,o.course_title,o.amount_minor,o.status,
    o.created_at,o.paid_at,o.closed_at,o.refund_reason,o.refunded_by,
    e.test_order_id=o.id and (e.expires_at is null or e.expires_at>clock_timestamp()),
    c.published is not null and c.archived_at is null and c.published->>'enrollment'='open', e.user_id is not null,
    o.refund_request_status,o.refund_request_reason,o.refund_requested_at,o.refund_review_note,o.refund_reviewed_at
"""
ORDER_SOURCE = """from lms.test_orders o
    left join lms.enrollments e on e.user_id=o.user_id and e.course_id=o.course_id
    left join lms.courses c on c.id=o.course_id
"""
ADMIN_SOURCE = ORDER_SOURCE + """join auth.users u on u.id=o.user_id
    left join lms.account_profiles p on p.user_id=u.id
"""


class CheckoutInput(BaseModel):
    coupon: str | None = Field(default=None, max_length=60)


def coupon_discount(cursor, code, owner, course_id, amount):
    if not code or not code.strip():
        return None, None, 0
    code = code.strip().lower()
    cursor.execute("select id,data from lms.commerce_definitions where kind='coupon' and code=%s for update", (code,))
    row = cursor.fetchone()
    if not row:
        raise HTTPException(422, "Coupon code not found.")
    cid, coupon = row
    today = date.today().isoformat()
    if not coupon.get("active") or (coupon.get("startsAt") and coupon["startsAt"] > today) or (coupon.get("expiresAt") and coupon["expiresAt"] < today):
        raise HTTPException(422, "This coupon is not currently available.")
    if coupon.get("courseIds") and course_id not in coupon["courseIds"]:
        raise HTTPException(422, "This coupon does not apply to this course.")
    cursor.execute("""select count(*), count(*) filter (where user_id=%s::uuid) from lms.test_orders
        where coupon_id=%s::uuid and (status in ('paid','refunded') or (status='pending' and created_at > now() - (coalesce((select coalesce((settings->'payments'->>'orderExpiryMinutes')::int, (settings->'learning'->>'orderExpiryMinutes')::int) from lms.platform_settings where singleton),30) || ' minutes')::interval))""", (owner, str(cid)))
    total, used = cursor.fetchone()
    if (coupon.get("maxUses") is not None and total >= coupon["maxUses"]) or used >= coupon.get("perUserLimit", 1):
        raise HTTPException(422, "This coupon's usage limit has been reached.")
    value = Decimal(str(coupon["discount"]))
    reduction = int((value * (100 if coupon.get("discountType") == "fixed" else Decimal(amount)/100)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return str(cid), code, min(amount, max(0, reduction))


def checkout_tax(cursor, amount):
    try:
        cursor.execute("select settings->'tax' from lms.platform_settings where singleton")
        tax_row = cursor.fetchone()
        tax_cfg = tax_row[0] if tax_row and isinstance(tax_row[0], dict) else {}
        if tax_cfg.get("enabled") and tax_cfg.get("pricingMode") == "exclusive":
            rules = [r for r in (tax_cfg.get("rules") or []) if r.get("enabled")]
            active_rule = next((r for r in rules if r.get("countryCode") == "IN"), rules[0] if rules else None)
            if active_rule and float(active_rule.get("ratePercent") or 0) > 0:
                rate = Decimal(str(active_rule["ratePercent"]))
                amount = int((Decimal(amount) * (Decimal("1") + rate / Decimal("100"))).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except Exception:
        pass
    return amount


class TestOutcome(BaseModel):
    outcome: Literal["paid", "failed", "expired"]


class Refund(BaseModel):
    reason: str = Field(min_length=1, max_length=300)


def test_enabled(course_id):
    """Allow simulated checkout only for configured development courses."""
    course_ids = os.getenv("PAYMENT_TEST_COURSES", "").split(",")
    return os.getenv("APP_ENV", "development") == "development" and course_id in {
        item.strip() for item in course_ids if item.strip()
    }


def require_test_checkout(course_id):
    if not test_enabled(course_id):
        raise HTTPException(403, "Test checkout is available only for configured test courses.")


def order_record(row):
    (order, student, course, title, amount, status, created, paid, closed, reason,
     refunded_by, active, open_for_sale, has_enrollment, request_status, request_reason,
     requested_at, review_note, reviewed_at, *name) = row
    if status == "refunded":
        access = "Ended"
    elif active:
        access = "Active"
    elif status == "paid":
        access = "Expired" if has_enrollment else "Needs attention"
    else:
        access = "Not granted"
    return dict(id=str(order), studentId=str(student), student=name[0] if name else None,
        email=name[1] if len(name) > 1 else None,
        courseId=course, course=title, amount=amount, currency="INR", status=status,
        createdAt=created, paidAt=paid, closedAt=closed, refundReason=reason, refundedBy=refunded_by,
        access=access, testMode=True, checkoutAvailable=bool(open_for_sale and test_enabled(course)),
        refundAvailable=status == "paid" and test_enabled(course),
        refundRequest=dict(status=request_status, reason=request_reason, requestedAt=requested_at,
                           reviewNote=review_note, reviewedAt=reviewed_at) if request_status else None)


def course_lock(cursor, owner, course_id):
    cursor.execute("select pg_advisory_xact_lock(hashtextextended(%s,0))", (str(owner) + ":" + course_id,))


def read_order(cursor, order_id, owner=None):
    sql = "select " + ORDER_FIELDS + ORDER_SOURCE + "where o.id=%s::uuid"
    args = [str(order_id)]
    if owner is not None:
        sql += " and o.user_id=%s::uuid"
        args.append(owner)
    cursor.execute(sql, args)
    row = cursor.fetchone()
    if row is None:
        raise HTTPException(404, "Purchase not found.")
    result = order_record(row)
    cursor.execute("""select o.coupon_code,o.discount_minor,""" + ACCOUNT_NAME + """,u.email
        from lms.test_orders o join auth.users u on u.id=o.user_id
        left join lms.account_profiles p on p.user_id=u.id where o.id=%s::uuid""", (str(order_id),))
    extra = cursor.fetchone()
    if extra:
        result.update(couponCode=extra[0], discountMinor=extra[1], student=extra[2], email=extra[3])
    return result


def register_payments(app, current_user, require_admin, course_cursor):
    router = APIRouter(prefix="/api/v1")

    @router.get("/courses/{course_id}/checkout")
    def checkout_config(course_id: CourseId, response: Response):
        response.headers["Cache-Control"] = "no-store"
        return {"testMode": test_enabled(course_id)}

    @router.post("/courses/{course_id}/coupon-quote")
    def quote_coupon(course_id: CourseId, body: CheckoutInput, user=Depends(current_user)):
        require_test_checkout(course_id)
        with course_cursor() as cursor:
            cursor.execute("select published from lms.courses where id=%s and archived_at is null", (course_id,))
            row = cursor.fetchone()
            version = row[0] if row else None
            if not version or version["access"] != "paid" or version["enrollment"] != "open":
                raise HTTPException(409, "This course is not available for purchase.")
            original = int((Decimal(str(version["price"])) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            _, code, discount = coupon_discount(cursor, body.coupon, user["id"], course_id, original)
            if original - discount <= 0:
                raise HTTPException(422, "This coupon would make the payment zero. Choose a smaller discount.")
            return {"code": code, "original": original, "discount": discount, "total": checkout_tax(cursor, original - discount)}

    @router.post("/courses/{course_id}/checkout")
    def start_checkout(course_id: CourseId, response: Response, body: CheckoutInput | None = None, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        require_test_checkout(course_id)
        owner = user["id"]
        with course_cursor() as cursor:
            course_lock(cursor, owner, course_id)
            cursor.execute("select published from lms.courses where id=%s and archived_at is null for share", (course_id,))
            result = cursor.fetchone()
            version = result[0] if result else None
            if not version or version["access"] != "paid" or version["enrollment"] != "open":
                raise HTTPException(409, "This course is not available for purchase.")
            cursor.execute("""select 1 from lms.enrollments where user_id=%s::uuid and course_id=%s
                and (expires_at is null or expires_at>clock_timestamp())""", (owner, course_id))
            if cursor.fetchone():
                raise HTTPException(409, "You already have access to this course.")
            cursor.execute("""select id, created_at, coupon_code from lms.test_orders
                where user_id=%s::uuid and course_id=%s and status='pending'""", (owner, course_id))
            pending = cursor.fetchone()
            if pending:
                order_id, created_at, pending_coupon = pending
                expiry_minutes = 30
                try:
                    cursor.execute(
                        "select coalesce((settings->'payments'->>'orderExpiryMinutes')::int, (settings->'learning'->>'orderExpiryMinutes')::int, 30) from lms.platform_settings where singleton"
                    )
                    exp_row = cursor.fetchone()
                    if exp_row and exp_row[0]:
                        expiry_minutes = int(exp_row[0])
                except Exception:
                    expiry_minutes = 30
                cursor.execute("select %s::timestamptz + (%s || ' minutes')::interval <= clock_timestamp()", (created_at, expiry_minutes))
                if cursor.fetchone()[0]:
                    cursor.execute("update lms.test_orders set status='expired', closed_at=clock_timestamp() where id=%s::uuid and status='pending'", (str(order_id),))
                else:
                    requested_code = (body.coupon or "").strip().lower() if body else ""
                    if requested_code != (pending_coupon or ""):
                        raise HTTPException(409, "An unpaid order already exists with a different coupon. Resume it or wait for it to expire.")
                    return read_order(cursor, order_id, owner)
            amount = int((Decimal(str(version["price"])) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            if amount <= 0:
                raise HTTPException(409, "This course needs a valid price before checkout.")
            coupon_id, coupon_code, discount = coupon_discount(cursor, body.coupon if body else None, owner, course_id, amount)
            amount -= discount
            if amount <= 0:
                raise HTTPException(422, "This coupon would make the payment zero. Choose a smaller discount.")
            amount = checkout_tax(cursor, amount)
            order = uuid4()
            cursor.execute("""insert into lms.test_orders(id,user_id,course_id,course_title,amount_minor,access_days,coupon_id,coupon_code,discount_minor)
                values (%s::uuid,%s::uuid,%s,%s,%s,%s,%s::uuid,%s,%s)""",
                (str(order), owner, course_id, version["title"], amount, version.get("accessDays"), coupon_id, coupon_code, discount))
            record_audit_event(
                cursor, user, "Orders", "Created order", version["title"],
                target_id=str(order), entity_type="order", action_key="order.create",
                actor_role="student", details={"updated": {"courseId": course_id, "amountMinor": amount, "couponCode": coupon_code, "discountMinor": discount}},
            )
            return read_order(cursor, order, owner)

    @router.get("/me/purchases")
    def purchases(response: Response, page: int = Query(default=1, ge=1, le=10000),
                  view: Literal["all", "attention", "paid", "refunded"] = "all", user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        active = "(e.test_order_id=o.id and (e.expires_at is null or e.expires_at>now())) is true"
        attention = f"o.status<>'refunded' and not ({active})"
        selection = {"all": "true", "attention": attention, "paid": "o.status='paid'",
                     "refunded": "o.status='refunded'"}[view]
        with course_cursor() as cursor:
            cursor.execute(f"""select count(*), count(*) filter (where {attention}),
                count(*) filter (where o.status='paid'), count(*) filter (where o.status='refunded'),
                coalesce(sum(o.amount_minor) filter (where o.status='paid'),0),
                count(distinct o.course_id) filter (where {active})
                {ORDER_SOURCE} where o.user_id=%s::uuid""", (user["id"],))
            total, needs_action, paid, refunded, total_paid, active_courses = cursor.fetchone()
            cursor.execute("select " + ORDER_FIELDS + ORDER_SOURCE + """
                where o.user_id=%s::uuid and (""" + selection + """)
                order by o.created_at desc,o.id desc limit 16 offset %s""",
                (user["id"], (page-1)*15))
            rows = cursor.fetchall()
        return {"items": [order_record(row) for row in rows[:15]], "hasNext": len(rows) > 15,
                "summary": {"all": total, "attention": needs_action, "paid": paid, "refunded": refunded,
                            "totalPaid": total_paid, "activeCourses": active_courses}}

    @router.get("/me/purchases/{order_id}")
    def purchase(order_id: UUID, response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return read_order(cursor, order_id, user["id"])

    @router.post("/me/purchases/{order_id}/simulate")
    def simulate(order_id: UUID, body: TestOutcome, response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        owner = user["id"]
        with course_cursor() as cursor:
            order = read_order(cursor, order_id, owner)
            course = order["courseId"]
            require_test_checkout(course)
            course_lock(cursor, owner, course)
            order = read_order(cursor, order_id, owner)
            if order["status"] != "pending":
                return order
            if body.outcome == "paid":
                cursor.execute("""select 1 from lms.courses where id=%s and archived_at is null and published->>'access'='paid'
                    and published->>'enrollment'='open' for share""", (course,))
                if not cursor.fetchone():
                    raise HTTPException(409, "This course is no longer available for purchase.")
                cursor.execute("""insert into lms.enrollments(user_id,course_id,enrolled_at,expires_at,test_order_id)
                    select user_id,course_id,now(),now()+make_interval(days=>access_days),id
                    from lms.test_orders where id=%s::uuid
                    on conflict (user_id,course_id) do update set enrolled_at=excluded.enrolled_at,
                    expires_at=excluded.expires_at,test_order_id=excluded.test_order_id
                    where lms.enrollments.expires_at<=clock_timestamp()
                    returning course_id""", (str(order_id),))
                if not cursor.fetchone():
                    raise HTTPException(409, "You already have access to this course.")
                cursor.execute("update lms.test_orders set status='paid',paid_at=clock_timestamp() where id=%s::uuid",
                               (str(order_id),))
                record_audit_event(
                    cursor, None, "Orders", "Order paid", order.get("courseTitle") or str(order_id),
                    target_id=str(order_id), entity_type="order", action_key="order.paid",
                    actor_role="system", details={"updated": {"status": "paid", "courseId": course}},
                )
            else:
                cursor.execute("update lms.test_orders set status=%s,closed_at=clock_timestamp() where id=%s::uuid",
                               (body.outcome, str(order_id)))
                record_audit_event(
                    cursor, None, "Orders", "Payment failed" if body.outcome == "failed" else "Order expired",
                    order.get("courseTitle") or str(order_id),
                    target_id=str(order_id), entity_type="order", action_key=f"order.{body.outcome}",
                    actor_role="system", outcome="failure" if body.outcome == "failed" else "success",
                    details={"updated": {"status": body.outcome}},
                )
            return read_order(cursor, order_id, owner)

    @router.post("/me/purchases/{order_id}/refund-request")
    def request_refund(order_id: UUID, body: Refund, response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        reason = body.reason.strip()
        if not reason:
            raise HTTPException(422, "Enter a refund request reason.")
        owner = user["id"]
        with course_cursor() as cursor:
            order = read_order(cursor, order_id, owner)
            course_lock(cursor, owner, order["courseId"])
            order = read_order(cursor, order_id, owner)
            if not order["refundAvailable"] or order["refundRequest"]:
                raise HTTPException(409, "This order cannot accept a new refund request.")
            cursor.execute("""update lms.test_orders set refund_request_status='pending',
                refund_request_reason=%s,refund_requested_at=clock_timestamp()
                where id=%s::uuid and user_id=%s::uuid""", (reason, str(order_id), owner))
            record_audit_event(
                cursor, user, "Refunds", "Requested refund", order.get("courseTitle") or str(order_id),
                target_id=str(order_id), entity_type="refund", action_key="refund.request",
                actor_role="student", details={"updated": {"reason": reason}},
            )
            return read_order(cursor, order_id, owner)

    @router.get("/admin/payments", dependencies=[Depends(require_admin)])
    def payments(response: Response, search: str = Query(default="", max_length=200),
                 status: Literal["pending","paid","failed","expired","refunded"] | None = None,
                 access: Literal["Active","Expired","Not granted","Ended","Needs attention"] | None = None,
                 course: str | None = Query(default=None, max_length=80),
                 refund_request: Literal["pending", "approved", "rejected"] | None = None,
                 start: date | None = None,
                 end: date | None = None,
                 sort: Literal["default", "total"] = "default",
                 direction: Literal["asc", "desc"] = "desc",
                 page: int = Query(default=1, ge=1, le=10000)):
        response.headers["Cache-Control"] = "no-store"
        if start and end and start > end:
            raise HTTPException(422, "Choose a valid date range.")
        conditions, args = [], []
        for clause, value in [
            ("strpos(lower(concat_ws(' ',o.id,o.course_title,u.email," + ACCOUNT_NAME + ")),lower(%s))>0",search.strip()),
            ("o.status=%s",status),("o.course_id=%s",course),("o.refund_request_status=%s",refund_request),
            ("(o.created_at at time zone 'UTC')::date>=%s::date",start),
            ("(o.created_at at time zone 'UTC')::date<=%s::date",end),
            ("""(case when o.status='refunded' then 'Ended'
                 when e.test_order_id=o.id and (e.expires_at is null or e.expires_at>clock_timestamp()) then 'Active'
                 when o.status='paid' and e.user_id is null then 'Needs attention'
                 when o.status='paid' then 'Expired' else 'Not granted' end)=%s""",access),
        ]:
            if value:
                conditions.append(clause)
                args.append(value)
        where = " where " + " and ".join(conditions) if conditions else ""
        with course_cursor() as cursor:
            cursor.execute("""select count(*), count(*) filter (where o.status='pending'),
                count(*) filter (where o.status='paid' and e.user_id is null),
                coalesce(sum(o.amount_minor) filter (where o.status='paid'
                    and o.paid_at >= date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'),0)
                """ + ORDER_SOURCE)
            orders, pending, attention, collected = cursor.fetchone()
            cursor.execute("select count(*) " + ADMIN_SOURCE + where, args)
            total = cursor.fetchone()[0]
            order = ("o.amount_minor " + direction + ",o.id desc" if sort == "total" else
                     "(o.refund_request_status='pending') desc nulls last,o.created_at desc,o.id desc")
            cursor.execute("select " + ORDER_FIELDS + "," + ACCOUNT_NAME + ",u.email " + ADMIN_SOURCE + where +
                           " order by " + order + " limit 16 offset %s", (*args,(page-1)*15))
            rows = cursor.fetchall()
        return {"items":[order_record(row) for row in rows[:15]],"hasNext":len(rows)>15,"total":total,
                "summary":{"orders":orders,"pending":pending,"attention":attention,"collected":collected}}

    @router.get("/admin/payments/courses", dependencies=[Depends(require_admin)])
    def payment_courses(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select id,coalesce(published->>'title',draft->>'title',id) from lms.courses
                where published->>'access'='paid' or exists(select 1 from lms.test_orders o where o.course_id=courses.id)
                order by 2,1""")
            return [dict(id=course,name=name) for course,name in cursor.fetchall()]

    @router.post("/admin/payments/{order_id}/refund")
    def refund(order_id: UUID, body: Refund, response: Response, approve_request: bool = False, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        reason = body.reason.strip()
        if not reason:
            raise HTTPException(422, "Enter a refund reason.")
        with course_cursor() as cursor:
            order = read_order(cursor, order_id)
            require_test_checkout(order["courseId"])
            course_lock(cursor, order["studentId"], order["courseId"])
            order = read_order(cursor, order_id)
            pending = (order["refundRequest"] or {}).get("status") == "pending"
            if approve_request and not pending:
                raise HTTPException(409, "This refund request has already been reviewed.")
            if order["status"] == "refunded":
                return order
            if order["status"] != "paid":
                raise HTTPException(409, "Only paid test orders can be refunded.")
            cursor.execute("""update lms.enrollments set expires_at=greatest(enrolled_at+interval '1 microsecond',clock_timestamp())
                where test_order_id=%s::uuid and (expires_at is null or expires_at>clock_timestamp())""", (str(order_id),))
            cursor.execute("""update lms.test_orders set status='refunded',closed_at=clock_timestamp(),
                refund_reason=%s,refunded_by=%s where id=%s::uuid""",
                (reason, admin.get("email") or admin["id"], str(order_id)))
            if pending:
                cursor.execute("""update lms.test_orders set refund_request_status='approved',
                    refund_review_note=%s,refund_reviewed_at=clock_timestamp(),refund_reviewed_by=%s
                    where id=%s::uuid""", (reason, admin.get("email") or admin["id"], str(order_id)))
            record_audit_event(
                cursor, admin, "Refunds", "Approved refund", order.get("courseTitle") or str(order_id),
                target_id=str(order_id), entity_type="refund", action_key="refund.approve",
                details={"previous": {"status": order["status"]}, "updated": {"status": "refunded", "reason": reason}},
            )
            return read_order(cursor, order_id)

    @router.post("/admin/payments/{order_id}/reject-refund-request")
    def reject_refund_request(order_id: UUID, body: Refund, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        reason = body.reason.strip()
        if not reason:
            raise HTTPException(422, "Enter a rejection reason.")
        with course_cursor() as cursor:
            order = read_order(cursor, order_id)
            require_test_checkout(order["courseId"])
            course_lock(cursor, order["studentId"], order["courseId"])
            cursor.execute("""update lms.test_orders set refund_request_status='rejected',
                refund_review_note=%s,refund_reviewed_at=clock_timestamp(),refund_reviewed_by=%s
                where id=%s::uuid and status='paid' and refund_request_status='pending' returning id""",
                (reason, admin.get("email") or admin["id"], str(order_id)))
            if not cursor.fetchone():
                raise HTTPException(409, "This refund request is no longer pending.")
            record_audit_event(
                cursor, admin, "Refunds", "Rejected refund request", order.get("courseTitle") or str(order_id),
                target_id=str(order_id), entity_type="refund", action_key="refund.reject",
                details={"previous": {"refundRequestStatus": "pending"}, "updated": {"refundRequestStatus": "rejected", "reason": reason}},
            )
            return read_order(cursor, order_id)

    @router.get("/admin/payments/{order_id}", dependencies=[Depends(require_admin)])
    def payment(order_id: UUID, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return read_order(cursor, order_id)

    @router.get("/admin/payments/{order_id}/invoice", dependencies=[Depends(require_admin)])
    def payment_invoice(order_id: UUID, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            order = read_order(cursor, order_id)
            if order["status"] not in ("paid", "refunded"):
                raise HTTPException(409, "A receipt is available only for paid or refunded orders.")
            cursor.execute("select settings from lms.platform_settings where singleton")
            row = cursor.fetchone()
            settings_data = row[0] if row and isinstance(row[0], dict) else {}
            seller = settings_data.get("seller") or {"legalName": "AOTMS", "address": "", "gstin": "", "billingEmail": "support@aotms.in"}
            tax_cfg = settings_data.get("tax") or {"enabled": False, "pricingMode": "inclusive", "rules": []}
            amount_minor = int(order.get("amount") or 0)
            tax_rate = 0.0
            tax_label = None
            if tax_cfg.get("enabled"):
                active_rule = next((r for r in (tax_cfg.get("rules") or []) if r.get("enabled")), None)
                if active_rule:
                    tax_rate = float(active_rule.get("ratePercent") or 0)
                    tax_label = active_rule.get("label") or "Tax"
            if tax_rate > 0:
                subtotal_minor = int(round(amount_minor / (1 + tax_rate / 100.0)))
                tax_minor = amount_minor - subtotal_minor
            else:
                subtotal_minor = amount_minor
                tax_minor = 0
            return {
                "documentType": "Credit Note" if order.get("status") == "refunded" else "Tax Invoice",
                "order": order,
                "seller": seller,
                "tax": {
                    "enabled": bool(tax_cfg.get("enabled")),
                    "pricingMode": tax_cfg.get("pricingMode", "inclusive"),
                    "label": tax_label,
                    "ratePercent": tax_rate,
                    "subtotalMinor": subtotal_minor,
                    "taxMinor": tax_minor,
                    "totalMinor": amount_minor,
                },
            }

    app.include_router(router)
