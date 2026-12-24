from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from accounts import ACCOUNT_NAME

CATEGORIES = {"Account", "Courses", "Learning", "Assessments", "Certificates", "Orders", "Community"}


def register_learner_activity(app, current_user, require_admin, course_cursor):
    router = APIRouter(prefix="/api/v1")

    @router.get("/admin/learner-events")
    def history(response: Response, student: UUID | None = None, category: str | None = None,
                course: str | None = Query(None, max_length=200),
                search: str | None = Query(None, max_length=200),
                start: datetime | None = None, end: datetime | None = None,
                page: int = Query(1, ge=1, le=1000000), after: str | None = Query(None,max_length=100), admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        if category and category not in CATEGORIES:
            raise HTTPException(422, "Invalid activity category.")
        if any(d is not None and d.utcoffset() is None for d in (start, end)):
            raise HTTPException(422, "Dates must include a time zone.")
        if start and end and start >= end:
            raise HTTPException(422, "Choose a valid date range.")
        clauses = ["u.deleted_at is null", "u.email is not null", "u.id<>%s::uuid"]
        args = [admin["id"]]
        for clause, value in (
            ("e.user_id=%s::uuid", student), ("e.category=%s", category),
            ("e.course_id=%s", course), ("e.happened_at >= %s", start), ("e.happened_at < %s", end),
        ):
            if value is not None:
                clauses.append(clause)
                args.append(str(value) if isinstance(value, UUID) else value)
        if search and search.strip():
            clauses.append("strpos(lower(concat_ws(' ', " + ACCOUNT_NAME +
                           ",u.email,e.action,e.detail,coalesce(c.published->>'title',c.draft->>'title',e.course_id))),lower(%s))>0")
            args.append(search.strip())
        joins = """ from lms.learner_events e join auth.users u on u.id=e.user_id
            left join lms.account_profiles p on p.user_id=u.id
            left join lms.courses c on c.id=e.course_id where """ + " and ".join(clauses)
        size = 20
        cursor_filter=""
        cursor_args=[]
        if after:
            try:
                stamp,key=after.rsplit("|",1);dt=datetime.fromisoformat(stamp);key=int(key)
                if dt.utcoffset() is None or key<1: raise ValueError()
            except (ValueError,TypeError): raise HTTPException(422,"Invalid activity cursor.") from None
            cursor_filter=" and (e.happened_at,e.id)<(%s::timestamptz,%s::bigint)"
            cursor_args=[dt,key]

        with course_cursor() as cursor:
            cursor.execute("select count(*)" + joins, tuple(args))
            total = cursor.fetchone()[0]
            page = min(page, max(1, (total + size - 1) // size))
            cursor.execute("select e.id, " + ACCOUNT_NAME + """, u.email, e.user_id,
                e.category,e.action,e.detail,e.happened_at,e.lesson_id,
                coalesce(c.published->>'title',c.draft->>'title',e.course_id),
                (select lesson->>'title' from jsonb_array_elements(coalesce(c.published,c.draft)->'curriculum') m
                 cross join lateral jsonb_array_elements(m->'lessons') lesson
                 where lesson->>'id'=e.lesson_id limit 1)
                """ + joins + cursor_filter + " order by e.happened_at desc,e.id desc limit %s offset %s",
                (*args,*cursor_args,size+1,0 if after else (page-1)*size))
            events = [dict(id=i, student=name, email=email, studentId=str(uid), category=cat,
                           event=action, detail=detail, time=when, lesson=lesson_title or lesson, course=course_name)
                      for i, name, email, uid, cat, action, detail, when, lesson, course_name, lesson_title in cursor.fetchall()]
            has_more=len(events)>size;events=events[:size]
            next_cursor=f"{events[-1]['time'].isoformat()}|{events[-1]['id']}" if has_more and events else None
        return {"events": events, "total": total, "page": page, "pageSize": size,"hasMore":has_more,"nextCursor":next_cursor}

    @router.post("/me/activity/sign-out", status_code=204)
    def sign_out_requested(user=Depends(current_user)):
        with course_cursor() as cursor:
            cursor.execute("""insert into lms.learner_events(user_id,category,action)
                              values (%s::uuid,'Account','Sign-out requested')""", (user["id"],))
        return Response(status_code=204)

    app.include_router(router)
