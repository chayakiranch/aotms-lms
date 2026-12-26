import base64
import json
import re
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from audit_log import record_audit_event
from course_certificates import background_image

ACCOUNT_NAME = """coalesce(p.name, nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
                           nullif(split_part(coalesce(u.email,''),'@',1),''), 'Student')"""


class LearnerSuspension(BaseModel):
    suspended: bool
    reason: str = Field(min_length=1,max_length=500)
    until: datetime | None = None


class ProfileChange(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    mobile: str | None = Field(default=None, max_length=25)
    photo: str | None = Field(default=None, max_length=1_400_000)


def student_enrollments(cursor, user_id=None):
    where = "where e.user_id=%s::uuid" if user_id is not None else ""
    cursor.execute("""select e.user_id,e.course_id,coalesce(c.published->>'title',c.draft->>'title'),
                  c.published is not null,e.enrolled_at,e.expires_at,
                  e.expires_at is not null and e.expires_at<=now(), progress.done,progress.total,progress.last_lesson
        from lms.enrollments e join lms.courses c on c.id=e.course_id
        cross join lateral (
            select count(*) filter (where p.done) done, count(*) total,
                   (array_agg(lesson->>'title' order by p.viewed_at desc,p.lesson_id)
                       filter (where p.viewed_at is not null))[1] last_lesson
            from jsonb_array_elements(coalesce(c.published,c.draft)->'curriculum') m
            cross join lateral jsonb_array_elements(m->'lessons') lesson
            left join lms.lesson_progress p on p.user_id=e.user_id and p.course_id=e.course_id
                and p.lesson_id=lesson->>'id'
        ) progress """ + where + " order by e.enrolled_at desc,e.course_id",
        (user_id,) if user_id is not None else ())
    enrollments = {}
    for owner, course_id, title, published, enrolled, expires, expired, done, total, last_lesson in cursor.fetchall():
        access = "Course unpublished" if not published else "Expired" if expired else "Active"
        enrollments.setdefault(str(owner), []).append(dict(id=course_id, title=title or course_id,
            active=access == "Active", access=access, enrolledAt=enrolled, expiresAt=expires,
            done=done, total=total, lastLesson=last_lesson))
    return enrollments


def get_profile(cursor, user):
    cursor.execute("select " + ACCOUNT_NAME + """, u.email, p.mobile, p.photo
                   from auth.users u left join lms.account_profiles p on p.user_id=u.id where u.id=%s::uuid""",
                   (user["id"],))
    row = cursor.fetchone()
    if not row:
        raise HTTPException(401, "Account unavailable.")
    name, email, mobile, photo = row
    return {"id": user["id"], "name": name, "email": email or "", "mobile": mobile or "", "photo": photo or ""}


def register_accounts(app, current_user, require_admin, course_cursor):
    router = APIRouter(prefix="/api/v1")

    @router.get("/admin/account", dependencies=[Depends(require_admin)])
    @router.get("/me/account")
    def profile(response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return get_profile(cursor, user)

    @router.patch("/admin/account", dependencies=[Depends(require_admin)])
    @router.patch("/me/account")
    def change_profile(body: ProfileChange, response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        patch = body.model_dump(exclude_unset=True, exclude_none=True)
        if not patch:
            raise HTTPException(422, "Choose a profile field to update.")
        if "name" in patch:
            patch["name"] = patch["name"].strip()
            if not patch["name"]:
                raise HTTPException(422, "Enter your full name.")
        if mobile := patch.get("mobile"):
            if not re.fullmatch(r"\+?[\d ().-]+", mobile) or not 7 <= len(re.sub(r"\D", "", mobile)) <= 15:
                raise HTTPException(422, "Enter a valid mobile number.")
        if photo := patch.get("photo"):
            try:
                background_image(photo, profile=True)
            except ValueError:
                raise HTTPException(422, "Choose a valid JPG, PNG, or WebP image up to 1 MB.") from None
        with course_cursor() as cursor:
            prev = get_profile(cursor, user)
            cursor.execute("""insert into lms.account_profiles (user_id,name,mobile,photo)
                              values (%s::uuid,%s,nullif(%s,''),nullif(%s,'')) on conflict(user_id) do update set
                              name=coalesce(excluded.name, account_profiles.name),
                              mobile=case when %s then nullif(excluded.mobile,'') else account_profiles.mobile end,
                              photo=case when %s then nullif(excluded.photo,'') else account_profiles.photo end""",
                           (user["id"], patch.get("name"), patch.get("mobile"), patch.get("photo"),
                            "mobile" in patch, "photo" in patch))
            updated = get_profile(cursor, user)
            # FIX: USER-ROLES — identify all administrators from verified roles.
            if user.get("role") in ("admin", "owner"):
                prev_diff = {"name": prev.get("name"), "mobile": prev.get("mobile") or "", "hasPhoto": bool(prev.get("photo"))}
                next_diff = {"name": updated.get("name"), "mobile": updated.get("mobile") or "", "hasPhoto": bool(updated.get("photo"))}
                action_label = "Updated profile picture" if ("photo" in patch and prev_diff["name"] == next_diff["name"] and prev_diff["mobile"] == next_diff["mobile"]) else "Updated admin profile"
                record_audit_event(
                    cursor, user, "Security", action_label, updated.get("name") or "My Profile",
                    target_id=user["id"], details={"previous": prev_diff, "updated": next_diff},
                )
            elif any(prev.get(k)!=updated.get(k) for k in patch):
                cursor.execute("insert into lms.learner_events(user_id,category,action,detail) values (%s::uuid,'Account','Profile updated',%s)",(user["id"],", ".join(sorted(patch))))
            return updated

    @router.get("/admin/directory")
    def directory(response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("select u.id, " + ACCOUNT_NAME + """, u.email, u.email_confirmed_at,
                            u.banned_until > now(), u.last_sign_in_at, r.role
                            from auth.users u left join lms.account_profiles p on p.user_id=u.id
                            left join lms.user_roles r on r.user_id=u.id
                            where u.deleted_at is null and u.email is not null order by u.created_at desc""")
            accounts = cursor.fetchall()
            enrollments = student_enrollments(cursor)
        students, admins = [], []
        for owner, name, email, confirmed, blocked, last_active, role in accounts:
            owner = str(owner)
            status = "Suspended" if blocked else "Active" if confirmed else "Unverified"
            record = {"id": owner, "name": name, "email": email, "status": status, "lastActive": last_active,
                      "enrollments": enrollments.get(owner, [])}
            (admins if role in ("admin", "owner") else students).append(record)
        return {"students": students, "admins": admins}

    @router.get("/admin/learners")
    def learner_directory(response: Response, q: str = Query("", max_length=100),
                          status: Literal["all", "active", "unverified", "suspended"] = "all",
                          page: int = Query(1, ge=1, le=100000), admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        conditions = """not exists (select 1 from lms.user_roles r where r.user_id=u.id) and u.deleted_at is null and u.email is not null
            and (%s='' or strpos(lower(concat_ws(' ', """ + ACCOUNT_NAME + """,u.email)),lower(%s))>0)
            and (%s='all' or (case when u.banned_until>now() then 'suspended'
                 when u.email_confirmed_at is null then 'unverified' else 'active' end)=%s)"""
        args = (q.strip(), q.strip(), status, status)
        with course_cursor() as cursor:
            cursor.execute("""select count(*),count(*) filter (where u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())),count(*) filter (where u.email_confirmed_at is null and (u.banned_until is null or u.banned_until<=now())),count(*) filter (where u.banned_until>now()) from auth.users u where not exists (select 1 from lms.user_roles r where r.user_id=u.id) and u.deleted_at is null and u.email is not null""")
            counts=cursor.fetchone()
            cursor.execute("""with filtered as (
                select u.id, """ + ACCOUNT_NAME + """ as name,u.email,
                  case when u.banned_until>now() then 'suspended'
                    when u.email_confirmed_at is null then 'unverified' else 'active' end as status,
                  u.last_sign_in_at,u.created_at
                from auth.users u left join lms.account_profiles p on p.user_id=u.id where """ + conditions + """
              ), totals as (select count(*) total from filtered)
              select totals.total, f.id,f.name,f.email,f.status,greatest(f.last_sign_in_at,(select max(e.happened_at) from lms.learner_events e where e.user_id=f.id)),f.created_at,
                (select count(*) from lms.enrollments e where e.user_id=f.id
                  and (e.expires_at is null or e.expires_at>now())),
                (select coalesce(sum(o.amount_minor),0) from lms.test_orders o
                  where o.user_id=f.id and o.status='paid')
              from totals left join lateral (
                select * from filtered order by created_at desc,id limit 30 offset %s
              ) f on true order by f.created_at desc,f.id""", (*args, (page-1)*30))
            records = cursor.fetchall()
            total = records[0][0]
            rows = [dict(id=str(r[1]), name=r[2], email=r[3], status=r[4], lastActive=r[5],
                         createdAt=r[6], courseCount=r[7], spentMinor=r[8]) for r in records if r[1] is not None]
        return {"learners": rows, "total": total, "page": page, "pageSize": 30, "summary":dict(zip(("total","active","unverified","suspended"),counts))}

    @router.get("/admin/learners/{student_id}/orders")
    def learner_orders(student_id: UUID, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        if str(student_id) == admin["id"]:
            raise HTTPException(404, "Learner not found.")
        with course_cursor() as cursor:
            cursor.execute("""select id,course_id,course_title,amount_minor,status,created_at
                from lms.test_orders where user_id=%s::uuid
                and user_id not in (select user_id from lms.user_roles) order by created_at desc limit 100""", (str(student_id),))
            return [dict(id=str(r[0]), courseId=r[1], title=r[2], amountMinor=r[3], status=r[4], createdAt=r[5])
                    for r in cursor.fetchall()]

    @router.get("/admin/students/{student_id}")
    def student_detail(student_id: UUID, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        user_id = str(student_id)
        if user_id == admin["id"]:
            raise HTTPException(404, "Student not found.")
        with course_cursor() as cursor:
            cursor.execute("select " + ACCOUNT_NAME + """, u.email, u.email_confirmed_at,
                u.banned_until > now(), u.last_sign_in_at, u.created_at, p.photo, p.mobile, u.banned_until
                from auth.users u left join lms.account_profiles p on p.user_id=u.id
                where u.id=%s::uuid and u.deleted_at is null and u.email is not null
                  and not exists (select 1 from lms.user_roles r where r.user_id=u.id)""", (user_id,))
            row = cursor.fetchone()
            if not row:
                raise HTTPException(404, "Student not found.")
            name, email, confirmed, blocked, last_sign_in, created, photo, mobile, banned_until = row
            courses = student_enrollments(cursor, user_id).get(user_id, [])
            cursor.execute("select to_regclass('lms.assessment_attempts') is not null")
            results_available = cursor.fetchone()[0]
            results = []
            if results_available:
                cursor.execute("""select course_title,lesson_title,kind,state,percent,
                                  coalesce(finished_at,deadline) as finished
                    from lms.assessment_attempts where user_id=%s::uuid and
                    (state<>'In progress' or deadline<=now())
                    order by finished desc nulls last,id desc limit 100""", (user_id,))
                results = [dict(course=course, lesson=lesson, kind=kind, state="Timed out" if state == "In progress" else state,
                                score=score, date=date) for course, lesson, kind, state, score, date in cursor.fetchall()]
            cursor.execute("""select code,course_id,course_title,issued_on,revoked_at from lms.issued_certificates
                              where user_id=%s::uuid order by issued_on desc,code""", (user_id,))
            certificates = [dict(code=code, courseId=course_id, course=course, date=date,
                                 status="Revoked" if revoked else "Issued")
                            for code, course_id, course, date, revoked in cursor.fetchall()]
            cursor.execute("""select p.viewed_at, coalesce(c.published->>'title',c.draft->>'title',p.course_id),
                        (select lesson->>'title'
                         from jsonb_array_elements(coalesce(c.published,c.draft)->'curriculum') m
                         cross join lateral jsonb_array_elements(m->'lessons') lesson
                         where lesson->>'id'=p.lesson_id limit 1)
                from lms.lesson_progress p join lms.courses c on c.id=p.course_id
                where p.user_id=%s::uuid and p.viewed_at is not null
                order by p.viewed_at desc,p.course_id,p.lesson_id limit 50""", (user_id,))
            views = [dict(date=date, course=course, lesson=lesson or "Earlier lesson", event="Viewed lesson")
                     for date, course, lesson in cursor.fetchall()]
        recent = views + [dict(date=course["enrolledAt"], course=course["title"], event="Enrolled") for course in courses]
        if last_sign_in:
            recent.append(dict(date=last_sign_in, event="Last sign-in"))
        recent.sort(key=lambda item: item["date"], reverse=True)
        return {"id": user_id, "name": name, "email": email,
                "status": "Suspended" if blocked else "Active" if confirmed else "Unverified",
                "confirmed": bool(confirmed), "createdAt": created, "lastActive": last_sign_in, "photo":photo,"mobile":mobile,"suspendedUntil":banned_until,
                "lastLearningActivity": views[0]["date"] if views else None, "courses": courses,
                "results": results, "resultsAvailable": results_available,
                "certificates": certificates, "activity": recent[:50]}

    @router.patch("/admin/learners/{student_id}/suspension")
    def manage_suspension(student_id: UUID, body: LearnerSuspension, admin=Depends(require_admin)):
        if str(student_id)==admin["id"]: raise HTTPException(403,"The administrator account cannot be restricted here.")
        if not body.reason.strip(): raise HTTPException(422,"Enter a reason.")
        if body.until and (body.until.utcoffset() is None or body.until<=datetime.now(timezone.utc)):
            raise HTTPException(422,"Choose a future suspension end date.")
        until=body.until or datetime(9999,1,1,tzinfo=timezone.utc) if body.suspended else None
        with course_cursor() as cursor:
            cursor.execute("select banned_until from auth.users u where id=%s::uuid and deleted_at is null and email is not null and not exists (select 1 from lms.user_roles r where r.user_id=u.id) for update",(str(student_id),))
            row=cursor.fetchone()
            if not row: raise HTTPException(404,"Learner not found.")
            cursor.execute("update auth.users set banned_until=%s,updated_at=now() where id=%s::uuid",(until,str(student_id)))
            record_audit_event(cursor,admin,"Accounts","Suspended learner" if body.suspended else "Reactivated learner",str(student_id),target_id=str(student_id),entity_type="user",details={"previous":{"suspendedUntil":str(row[0]) if row[0] else None},"updated":{"suspendedUntil":str(until) if until else None},"summary":body.reason.strip()})
            cursor.execute("insert into lms.learner_events(user_id,category,action,detail) values (%s::uuid,'Account',%s,%s)",(str(student_id),"Account suspended" if body.suspended else "Account reactivated","Administrative action"))
        return {"suspended":body.suspended,"until":until}

    @router.get("/admin/activity/filters")
    def activity_filters(response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("select u.id, " + ACCOUNT_NAME + """ as name
                from auth.users u left join lms.account_profiles p on p.user_id=u.id
                where u.id<>%s::uuid and u.id not in (select user_id from lms.user_roles)
                and u.deleted_at is null and u.email is not null
                order by lower(""" + ACCOUNT_NAME + "), u.id", (admin["id"],))
            students = [dict(id=str(owner), name=name) for owner, name in cursor.fetchall()]
            cursor.execute("""select id, coalesce(published->>'title',draft->>'title',id) as name
                from lms.courses order by name,id""")
            courses = [dict(id=course, name=name) for course, name in cursor.fetchall()]
        return {"students": students, "courses": courses}

    @router.get("/admin/activity")
    def activity_report(
        response: Response,
        start: datetime | None = None,
        end: datetime | None = None,
        course: str | None = Query(default=None, max_length=200),
        student: UUID | None = None,
        event: Literal["Enrolled", "Viewed lesson", "Signed in"] | None = None,
        search: str | None = Query(default=None, max_length=200),
        page: int = Query(default=1, ge=1, le=1000000),
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        if any(value is not None and value.utcoffset() is None for value in (start, end)):
            raise HTTPException(422, "Dates must include a time zone.")
        if start and end and start >= end:
            raise HTTPException(422, "Choose a valid date range.")
        page_size = 15
        conditions = ["u.id<>%s::uuid", "u.id not in (select user_id from lms.user_roles)",
                      "u.deleted_at is null", "u.email is not null"]
        args = [admin["id"]]
        for clause, value in (
            ("e.happened >= %s", start), ("e.happened < %s", end),
            ("e.course_id = %s", course), ("u.id = %s::uuid", student), ("e.event = %s", event),
        ):
            if value is not None:
                conditions.append(clause)
                args.append(value)
        if search and search.strip():
            conditions.append("strpos(lower(concat_ws(' ', " + ACCOUNT_NAME +
                              ", coalesce(c.published->>'title',c.draft->>'title'), e.event)), lower(%s)) > 0")
            args.append(search.strip())
        with course_cursor() as cursor:
            cursor.execute("""with events as (
                select user_id,course_id,null::text as lesson_id,'Enrolled' as event,enrolled_at as happened
                from lms.enrollments
                union all
                select user_id,course_id,lesson_id,'Viewed lesson',viewed_at from lms.lesson_progress
                where viewed_at is not null
                union all
                select id,null,null,'Signed in',last_sign_in_at from auth.users where last_sign_in_at is not null
            ), filtered as (
                select e.* from events e join auth.users u on u.id=e.user_id
                left join lms.account_profiles p on p.user_id=e.user_id
                left join lms.courses c on c.id=e.course_id
                where """ + " and ".join(conditions) + """
            ), totals as (
                select count(*) as total from filtered
            )
            select total, """ + ACCOUNT_NAME + """, coalesce(c.published->>'title',c.draft->>'title',e.course_id),
                e.event,e.happened,e.user_id,
                (select lesson->>'title'
                 from jsonb_array_elements(coalesce(c.published,c.draft)->'curriculum') m
                 cross join lateral jsonb_array_elements(m->'lessons') lesson
                 where lesson->>'id'=e.lesson_id limit 1)
            from totals
            left join lateral (
                select * from filtered
                order by happened desc,user_id,event,course_id,lesson_id
                limit %s offset least(%s,greatest(0,(total-1)/%s*%s))
            ) e on true
            left join auth.users u on u.id=e.user_id
            left join lms.account_profiles p on p.user_id=e.user_id
            left join lms.courses c on c.id=e.course_id
            order by e.happened desc,e.user_id,e.event,e.course_id,e.lesson_id""",
                (*args, page_size, (page - 1) * page_size, page_size, page_size))
            rows = cursor.fetchall()
        total = rows[0][0]
        events = [dict(student=name, course=course_name, event=kind, time=when, studentId=str(owner),
                       lesson=(lesson or "Earlier lesson") if kind == "Viewed lesson" else None)
                  for _, name, course_name, kind, when, owner, lesson in rows if owner is not None]
        return {"events": events, "total": total, "page": min(page, max(1, (total + page_size - 1) // page_size)),
                "pageSize": page_size}

    @router.get("/admin/records", dependencies=[Depends(require_admin)])
    def activity(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""with events as (
                                select e.user_id,e.course_id,'Enrolled' as event,e.enrolled_at as happened
                                from lms.enrollments e
                                union all
                                select l.user_id,l.course_id,'Viewed lesson',l.viewed_at from lms.lesson_progress l
                                where l.viewed_at is not null
                                union all
                                select id,null,'Signed in',last_sign_in_at from auth.users where last_sign_in_at is not null
                              )
                              select """ + ACCOUNT_NAME + """,coalesce(c.published->>'title',c.draft->>'title','—'),
                                     events.event,events.happened,u.id
                              from events join auth.users u on u.id=events.user_id
                              left join lms.account_profiles p on p.user_id=u.id
                              left join lms.courses c on c.id=events.course_id
                              where not exists (select 1 from lms.user_roles r where r.user_id=u.id)
                              and u.deleted_at is null order by events.happened desc limit 100""")
            events = [{"student": name, "course": course, "event": event, "time": when, "studentId": str(owner)}
                      for name, course, event, when, owner in cursor.fetchall()]
            cursor.execute("select actor, category, action, target, created_at from lms.admin_events order by id desc limit 100")
            audit = [{"actor": actor, "category": category, "action": action, "target": target, "time": when}
                     for actor, category, action, target, when in cursor.fetchall()]
        return {"activity": events, "audit": audit}

    def _current_session_id(request: Request) -> str | None:
        auth_header = request.headers.get("authorization", "")
        token = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
        parts = token.split(".")
        if len(parts) < 2:
            return None
        try:
            payload_b64 = parts[1] + "=" * (-len(parts[1]) % 4)
            claims = json.loads(base64.urlsafe_b64decode(payload_b64).decode("utf-8"))
            sid = claims.get("session_id")
            return str(sid) if sid else None
        except Exception:
            return None

    def account_sessions(user_id: str, current_sid: str | None):
        with course_cursor() as cursor:
            cursor.execute(
                """select id::text, created_at, coalesce(updated_at, created_at), coalesce(aal::text, 'aal1'),
                          coalesce(user_agent, ''), coalesce(ip::text, '')
                   from auth.sessions
                   where user_id = %s::uuid and (not_after is null or not_after > now())
                   order by (id::text = %s) desc nulls last, coalesce(updated_at, created_at) desc limit 20""",
                (user_id, current_sid),
            )
            sessions = [
                {
                    "id": sid,
                    "createdAt": created_at,
                    "lastActiveAt": updated_at,
                    "aal": aal,
                    "userAgent": ua,
                    "ip": ip,
                    "isCurrent": current_sid is not None and sid == current_sid,
                }
                for sid, created_at, updated_at, aal, ua, ip in cursor.fetchall()
            ]
        return {"sessions": sessions, "currentSessionId": current_sid}

    @router.get("/me/security/sessions")
    def my_sessions(request: Request, response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        return account_sessions(user["id"], _current_session_id(request))

    @router.get("/admin/settings/security/sessions")
    def admin_sessions(request: Request, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        return account_sessions(admin["id"], _current_session_id(request))

    @router.post("/admin/settings/security/sign-out-others")
    def admin_sign_out_others(request: Request, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        current_sid = _current_session_id(request)
        with course_cursor() as cursor:
            if current_sid:
                cursor.execute(
                    "delete from auth.sessions where user_id = %s::uuid and id <> %s::uuid",
                    (admin["id"], current_sid),
                )
            else:
                cursor.execute(
                    """delete from auth.sessions where user_id = %s::uuid and id <> (
                         select id from auth.sessions where user_id = %s::uuid
                         order by coalesce(updated_at, created_at) desc limit 1
                       )""",
                    (admin["id"], admin["id"]),
                )
            removed = cursor.rowcount
            record_audit_event(
                cursor, admin, "Security", "Signed out other admin sessions", "Active Sessions",
                target_id=admin.get("id"), details={"updated": {"signedOutSessions": max(0, removed or 0)}},
            )
        return {"signedOutCount": max(0, removed or 0)}

    app.include_router(router)
