"""Private, platform-wide support conversations."""
import base64
import binascii
import logging
import re
from contextlib import contextmanager
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.routing import APIRoute
from pydantic import BaseModel, Field, field_validator

Category = Literal["account", "payments", "courses", "certificates", "technical", "other"]
Status = Literal["open", "in_progress", "waiting", "resolved", "closed"]
Priority = Literal["low", "normal", "high"]
Queue = Literal["new", "needs-reply", "high", "unresolved"]
# FIX: SUPPORT-DASHBOARD — use the same queue definitions for counts and inbox filters.
ACTIVE_TICKETS = "t.status in ('open','in_progress','waiting')"
NEW_TICKETS = "not exists (select 1 from lms.support_messages m where m.ticket_id=t.id and m.from_admin)"
NEEDS_REPLY = "coalesce((select m.from_admin from lms.support_messages m where m.ticket_id=t.id order by m.id desc limit 1), false) = false"
QUEUE_FILTERS = {"new": NEW_TICKETS, "needs-reply": NEEDS_REPLY,
                 "high": "t.priority='high'", "unresolved": "true"}
MAX_IMAGE = 2 * 1024 * 1024
MAX_REQUEST = 9 * 1024 * 1024
logger = logging.getLogger("lms.support")


class LimitedSupportRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def limited(request):
            if request.method == "POST" and (
                request.url.path.endswith("/tickets") or request.url.path.endswith("/messages")
            ):
                size = 0
                chunks = []
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_REQUEST:
                        raise HTTPException(413, "Support request is too large.")
                    chunks.append(chunk)
                request._body = b"".join(chunks)
            return await handler(request)

        return limited


class Attachment(BaseModel):
    filename: str = Field(min_length=1, max_length=120)
    contentType: Literal["image/png", "image/jpeg", "image/webp"]
    data: str = Field(max_length=2796204)

    def decode(self):
        try:
            content = base64.b64decode(self.data, validate=True)
        except (ValueError, binascii.Error):
            raise HTTPException(422, "Invalid screenshot encoding.") from None
        signatures = {
            "image/png": content.startswith(b"\x89PNG\r\n\x1a\n"),
            "image/jpeg": content.startswith(b"\xff\xd8\xff"),
            "image/webp": content.startswith(b"RIFF") and content[8:12] == b"WEBP",
        }
        if not content or len(content) > MAX_IMAGE or not signatures[self.contentType]:
            raise HTTPException(422, "Screenshots must be PNG, JPEG or WebP files up to 2 MB.")
        return content


class Message(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    attachments: list[Attachment] = Field(default_factory=list, max_length=3)

    @field_validator("body")
    @classmethod
    def strip_body(cls, value):
        if not value.strip():
            raise ValueError("Enter a message.")
        return value.strip()


class NewTicket(Message):
    subject: str = Field(min_length=1, max_length=160)
    category: Category
    priority: Priority = "normal"

    @field_validator("subject")
    @classmethod
    def strip_subject(cls, value):
        if not value.strip():
            raise ValueError("Enter a subject.")
        return value.strip()


class TicketUpdate(BaseModel):
    status: Status | None = None
    priority: Priority | None = None
    assignment: Literal["me", "unassigned"] | None = None


def register_support_center(app, current_user, is_admin, course_cursor):
    router = APIRouter(prefix="/api/v1/support", route_class=LimitedSupportRoute)
    user_dep = Depends(current_user)

    @contextmanager
    def support_cursor():
        try:
            with course_cursor() as cursor:
                yield cursor
        except HTTPException as error:
            if error.status_code != 503:
                raise
            # Record only PostgreSQL's error code, never its message or connection URL.
            cause = error.__context__
            details = cause.args[0] if cause and cause.args and isinstance(cause.args[0], dict) else {}
            state = details.get("C", "")
            state = state if isinstance(state, str) and re.fullmatch(r"[A-Z0-9]{5}", state) else "unknown"
            logger.warning("support_storage_unavailable sqlstate=%s", state)
            message = (
                "Support storage is not initialized. Ask the database operator to check the support migration."
                if state == "42P01" else "Support storage is temporarily unavailable. Please try again later."
            )
            raise HTTPException(503, message) from None

    def ticket_row(cursor, ticket_id, user, lock=False):
        cursor.execute("""select id,user_id::text,subject,category,priority,status,
            assigned_to::text,created_at,updated_at from lms.support_tickets
            where id=%s and (%s or user_id=%s::uuid)""" + (" for update" if lock else ""),
            (ticket_id, is_admin(user), user["id"]))
        row = cursor.fetchone()
        if not row:
            raise HTTPException(404, "Ticket not found.")
        return dict(zip(("id","studentId","subject","category","priority","status","assignedTo","createdAt","updatedAt"), row))

    def notify(cursor, ticket_id, recipient, admin, label):
        cursor.execute("""insert into lms.support_notifications(ticket_id,recipient_id,for_admin,label)
            values (%s,%s::uuid,%s,%s)""", (ticket_id, recipient, admin, label))

    def add_message(cursor, ticket_id, user, message, images):
        cursor.execute("""insert into lms.support_messages(ticket_id,author_id,from_admin,body)
            values (%s,%s::uuid,%s,%s) returning id""",
            (ticket_id, user["id"], is_admin(user), message.body))
        mid = cursor.fetchone()[0]
        for image, content in images:
            name = re.sub(r"[^\w .()-]", "_", image.filename).strip(". ") or "screenshot"
            cursor.execute("""insert into lms.support_attachments(message_id,filename,content_type,content)
                values (%s,%s,%s,%s)""", (mid, name, image.contentType, content))

    @router.get("/notifications")
    def notifications(response: Response, user=user_dep):
        response.headers["Cache-Control"] = "no-store"
        with support_cursor() as cursor:
            # FIX: USER-ROLES — reading an alert must not clear it for other admins.
            if is_admin(user):
                cursor.execute("""select n.id,n.ticket_id,n.label,n.created_at from lms.support_notifications n
                    where n.for_admin and n.read_at is null and not exists (
                      select 1 from lms.support_admin_notification_reads r
                      where r.notification_id=n.id and r.user_id=%s::uuid)
                    order by n.id desc limit 20""", (user["id"],))
            else:
                cursor.execute("""select id,ticket_id,label,created_at from lms.support_notifications
                    where not for_admin and recipient_id=%s::uuid and read_at is null
                    order by id desc limit 20""", (user["id"],))
            return [dict(id=n, ticketId=i, label=l, time=t) for n,i,l,t in cursor.fetchall()]

    @router.get("/summary")
    def queue_summary(response: Response, user=user_dep):
        if not is_admin(user):
            raise HTTPException(403, "Administrator access required.")
        response.headers["Cache-Control"] = "no-store"
        with support_cursor() as cursor:
            cursor.execute(f"""select count(*) filter (where {NEW_TICKETS}),
                count(*) filter (where {NEEDS_REPLY}), count(*) filter (where t.priority='high'),
                count(*) from lms.support_tickets t where {ACTIVE_TICKETS}""")
            new, needs_reply, high, unresolved = cursor.fetchone()
        return {"new": new, "needsReply": needs_reply, "high": high, "unresolved": unresolved}

    @router.get("/tickets")
    def tickets(response: Response, user=user_dep, status: Status | None = None,
                category: Category | None = None, priority: Priority | None = None,
                search: str = Query("", max_length=160), assigned: bool = False,
                queue: Queue | None = None,
                offset: int = Query(0, ge=0, le=100000)):
        response.headers["Cache-Control"] = "no-store"
        admin = is_admin(user)
        if queue and not admin:
            raise HTTPException(403, "Administrator access required.")
        queue_clause = f" and {ACTIVE_TICKETS} and ({QUEUE_FILTERS[queue]})" if queue else ""
        with support_cursor() as cursor:
            cursor.execute("""select t.id,t.user_id::text,t.subject,t.category,t.priority,t.status,
                t.assigned_to::text,t.created_at,t.updated_at,u.email
                from lms.support_tickets t join auth.users u on u.id=t.user_id
                where (%s or t.user_id=%s::uuid)
                and (%s::text is null or t.status=%s) and (%s::text is null or t.category=%s)
                and (%s::text is null or t.priority=%s)
                and (%s=false or t.assigned_to=%s::uuid)
                and (strpos(lower(t.subject),lower(%s))>0 or cast(t.id as text)=%s
                     or (%s and strpos(lower(u.email),lower(%s))>0))""" + queue_clause + """
                order by t.updated_at desc,t.id desc limit 31 offset %s""",
                (admin,user["id"],status,status,category,category,priority,priority,
                 assigned and admin,user["id"],search.strip(),search.strip(),admin,search.strip(),offset))
            rows = cursor.fetchall()
        keys = ("id","studentId","subject","category","priority","status","assignedTo","createdAt","updatedAt","studentEmail")
        return {"tickets": [dict(zip(keys, row)) for row in rows[:30]], "hasMore": len(rows)>30}

    @router.post("/tickets", status_code=201)
    def create_ticket(body: NewTicket, user=user_dep):
        if is_admin(user):
            raise HTTPException(403, "Only students can create support tickets.")
        images = [(a, a.decode()) for a in body.attachments]
        with support_cursor() as cursor:
            cursor.execute("""insert into lms.support_tickets(user_id,subject,category,priority)
                values (%s::uuid,%s,%s,%s) returning id""", (user["id"],body.subject,body.category,body.priority))
            tid = cursor.fetchone()[0]
            add_message(cursor, tid, user, body, images)
            notify(cursor, tid, None, True, "New support ticket")
        return {"id": tid}

    @router.get("/tickets/{ticket_id}")
    def detail(ticket_id: int, response: Response, user=user_dep):
        response.headers["Cache-Control"] = "no-store"
        with support_cursor() as cursor:
            ticket = ticket_row(cursor, ticket_id, user)
            cursor.execute("select email from auth.users where id=%s::uuid", (ticket["studentId"],))
            ticket["studentEmail"] = cursor.fetchone()[0]
            cursor.execute("""select id,from_admin,body,created_at from lms.support_messages
                where ticket_id=%s order by id""", (ticket_id,))
            messages = [dict(id=i, fromAdmin=a, body=b, createdAt=t, attachments=[])
                        for i,a,b,t in cursor.fetchall()]
            by_id = {m["id"]: m for m in messages}
            cursor.execute("""select a.id,a.message_id,a.filename,a.content_type
                from lms.support_attachments a join lms.support_messages m on m.id=a.message_id
                where m.ticket_id=%s order by a.id""", (ticket_id,))
            for i, mid, name, mime in cursor.fetchall():
                by_id[mid]["attachments"].append(dict(id=i, filename=name, contentType=mime))
        return {"ticket": ticket, "messages": messages}

    @router.post("/tickets/{ticket_id}/read", status_code=204)
    def read_ticket(ticket_id: int, user=user_dep):
        with support_cursor() as cursor:
            ticket_row(cursor, ticket_id, user)
            if is_admin(user):
                cursor.execute("""insert into lms.support_admin_notification_reads(notification_id,user_id)
                    select id,%s::uuid from lms.support_notifications where ticket_id=%s and for_admin
                    and read_at is null on conflict do nothing""", (user["id"], ticket_id))
            else:
                cursor.execute("""update lms.support_notifications set read_at=now()
                    where ticket_id=%s and not for_admin and recipient_id=%s::uuid and read_at is null""",
                    (ticket_id,user["id"]))
        return Response(status_code=204)

    @router.post("/tickets/{ticket_id}/messages", status_code=201)
    def reply(ticket_id: int, body: Message, user=user_dep):
        images = [(a, a.decode()) for a in body.attachments]
        with support_cursor() as cursor:
            ticket = ticket_row(cursor, ticket_id, user, lock=True)
            if ticket["status"] == "closed":
                raise HTTPException(409, "This ticket is closed. Create a new ticket for further help.")
            add_message(cursor, ticket_id, user, body, images)
            status = "waiting" if is_admin(user) else ("open" if ticket["status"] == "resolved" else
                      "in_progress" if ticket["status"] == "waiting" else ticket["status"])
            cursor.execute("update lms.support_tickets set status=%s,updated_at=now() where id=%s", (status,ticket_id))
            notify(cursor, ticket_id, ticket["studentId"] if is_admin(user) else None,
                   not is_admin(user), "New support reply")
        return {"saved": True}

    @router.patch("/tickets/{ticket_id}")
    def update(ticket_id: int, body: TicketUpdate, user=user_dep):
        if not is_admin(user):
            raise HTTPException(403, "Administrator access required.")
        with support_cursor() as cursor:
            ticket = ticket_row(cursor, ticket_id, user, lock=True)
            status = body.status or ticket["status"]
            priority = body.priority or ticket["priority"]
            assigned = user["id"] if body.assignment == "me" else None if body.assignment == "unassigned" else ticket["assignedTo"]
            cursor.execute("""update lms.support_tickets set status=%s,priority=%s,assigned_to=%s::uuid,
                updated_at=now() where id=%s""", (status,priority,assigned,ticket_id))
            if status != ticket["status"]:
                notify(cursor, ticket_id, ticket["studentId"], False, "Support ticket status updated")
        return {"saved": True}

    @router.post("/tickets/{ticket_id}/reopen")
    def reopen(ticket_id: int, user=user_dep):
        with support_cursor() as cursor:
            ticket = ticket_row(cursor, ticket_id, user, lock=True)
            if ticket["status"] != "resolved":
                raise HTTPException(409, "Only resolved tickets can be reopened.")
            cursor.execute("update lms.support_tickets set status='open',updated_at=now() where id=%s", (ticket_id,))
            notify(cursor, ticket_id, ticket["studentId"] if is_admin(user) else None,
                   not is_admin(user), "Support ticket reopened")
        return {"saved": True}

    @router.get("/tickets/{ticket_id}/attachments/{attachment_id}")
    def attachment(ticket_id: int, attachment_id: int, user=user_dep):
        with support_cursor() as cursor:
            ticket_row(cursor, ticket_id, user)
            cursor.execute("""select a.filename,a.content_type,a.content from lms.support_attachments a
                join lms.support_messages m on m.id=a.message_id where m.ticket_id=%s and a.id=%s""",
                (ticket_id,attachment_id))
            row = cursor.fetchone()
            if not row:
                raise HTTPException(404, "Screenshot not found.")
        name, mime, content = row
        return Response(bytes(content), media_type=mime, headers={"Cache-Control":"no-store",
            "X-Content-Type-Options":"nosniff", "Content-Disposition":'attachment; filename="screenshot.' +
            {"image/png":"png","image/jpeg":"jpg","image/webp":"webp"}[mime] + '"'})

    app.include_router(router)
