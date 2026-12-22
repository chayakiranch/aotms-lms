import json
import re
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from audit_log import record_audit_event

Kind = Literal["plan", "bundle", "coupon"]


class Definition(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    code: str = Field(pattern=r"^[A-Za-z0-9_-]{1,60}$")
    active: bool = True
    price: float = Field(default=0, ge=0, le=10000000, allow_inf_nan=False)
    interval: Literal["month", "year"] = "month"
    trialDays: int = Field(default=0, ge=0, le=365)
    discount: float = Field(default=0, ge=0, le=10000000, allow_inf_nan=False)
    discountType: Literal["percent", "fixed"] = "percent"
    startsAt: str | None = None
    maxUses: int | None = Field(default=None, ge=1)
    perUserLimit: int = Field(default=1, ge=1)
    description: str = Field(default="", max_length=200)
    courseIds: list[str] = Field(default_factory=list, max_length=100)
    expiresAt: str | None = None

    @model_validator(mode="after")
    def normalize(self):
        self.name = self.name.strip()
        self.code = self.code.lower()
        if not self.name or any(not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", c) for c in self.courseIds):
            raise ValueError("Enter a name and valid course IDs.")
        from datetime import date
        if self.startsAt:
            date.fromisoformat(self.startsAt)
        if self.expiresAt:
            date.fromisoformat(self.expiresAt)
        if self.startsAt and self.expiresAt and self.startsAt > self.expiresAt:
            raise ValueError("Start date must be on or before expiry.")
        return self


def register_admin_commerce(app, require_admin, course_cursor):
    router = APIRouter(prefix="/api/v1/admin/commerce", dependencies=[Depends(require_admin)])

    @router.get("/{kind}")
    def listing(kind: Kind):
        with course_cursor() as cur:
            cur.execute("select id,data,updated_at from lms.commerce_definitions where kind=%s order by updated_at desc", (kind,))
            items = [dict(id=str(i), **d, updatedAt=t) for i, d, t in cur.fetchall()]
            if kind == "coupon":
                cur.execute("select coupon_id, count(*) from lms.test_orders where coupon_id is not null and status in ('paid','refunded') group by coupon_id")
                uses = {str(i): n for i, n in cur.fetchall()}
                for item in items:
                    item["redemptionCount"] = uses.get(item["id"], 0)
            return items

    def save(kind, body, admin, item_id=None):
        if kind == "coupon" and (body.discount <= 0 or (body.discountType == "percent" and body.discount > 100)):
            raise HTTPException(422, "Enter a positive discount, at most 100% for percentage coupons.")
        if kind == "plan" and body.price <= 0:
            raise HTTPException(422, "Enter a positive plan price.")
        if kind == "bundle" and len(set(body.courseIds)) < 2:
            raise HTTPException(422, "Choose at least two courses.")
        with course_cursor() as cur:
            if body.courseIds:
                cur.execute("select id from lms.courses where id=any(%s::text[])", (body.courseIds,))
                if len(cur.fetchall()) != len(set(body.courseIds)):
                    raise HTTPException(422, "A selected course no longer exists.")
            cur.execute("select id from lms.commerce_definitions where kind=%s and code=%s", (kind, body.code))
            existing = cur.fetchone()
            if existing and str(existing[0]) != str(item_id):
                raise HTTPException(409, "This code already exists.")
            payload = body.model_dump()
            if item_id:
                cur.execute("select data from lms.commerce_definitions where id=%s::uuid and kind=%s for update", (str(item_id), kind))
                prev_row = cur.fetchone()
                if not prev_row:
                    raise HTTPException(404, "Definition not found.")
                cur.execute("update lms.commerce_definitions set code=%s,data=%s::jsonb,updated_at=now() where id=%s::uuid and kind=%s returning id",
                            (body.code, json.dumps(payload), str(item_id), kind))
                record_audit_event(
                    cur, admin, "Commerce", f"Updated {kind}", f"{body.name} ({body.code})",
                    target_id=str(item_id), details={"previous": prev_row[0], "updated": payload},
                )
            else:
                item_id = uuid4()
                cur.execute("insert into lms.commerce_definitions(id,kind,code,data) values (%s::uuid,%s,%s,%s::jsonb)",
                            (str(item_id), kind, body.code, json.dumps(payload)))
                record_audit_event(
                    cur, admin, "Commerce", f"Created {kind}", f"{body.name} ({body.code})",
                    target_id=str(item_id), details={"updated": payload},
                )
        return {"id": str(item_id)}

    @router.post("/{kind}")
    def create(kind: Kind, body: Definition, admin=Depends(require_admin)):
        return save(kind, body, admin)

    @router.put("/{kind}/{item_id}")
    def update(kind: Kind, item_id: UUID, body: Definition, admin=Depends(require_admin)):
        return save(kind, body, admin, item_id)

    app.include_router(router)
