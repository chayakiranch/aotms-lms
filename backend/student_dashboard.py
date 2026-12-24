from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from accounts import ACCOUNT_NAME


def _monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _lesson_map(published: dict) -> list[dict]:
    items = []
    for module in (published or {}).get("curriculum") or []:
        for lesson in module.get("lessons") or []:
            lid = lesson.get("id")
            if isinstance(lid, str) and lid:
                items.append({"id": lid, "title": lesson.get("title") or "Untitled lesson"})
    return items


def _cover_url(published: dict) -> str:
    if not isinstance(published, dict):
        return ""
    for key in ("catalogueImage", "featuredImage", "image"):
        val = published.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return ""


def dashboard_summary(cursor, user):
    cursor.execute(
        "select "
        + ACCOUNT_NAME
        + """, u.email, coalesce(p.mobile,''), coalesce(p.photo,''),
        cert.total, cert.types, cert.latest
        from auth.users u left join lms.account_profiles p on p.user_id=u.id
        cross join lateral (
          select count(*) total, count(distinct course_type) types,
                 (array_agg(course_title order by issued_on desc,code))[1] latest
          from lms.issued_certificates where user_id=u.id and revoked_at is null
        ) cert where u.id=%s::uuid and u.deleted_at is null""",
        (user["id"],),
    )
    row = cursor.fetchone()
    if not row:
        raise HTTPException(401, "Account unavailable.")
    name, email, mobile, photo, cert_count, cert_types, latest = row
    courses = dashboard_courses(cursor, user)
    return {
        "account": dict(id=user["id"], name=name, email=email or "", mobile=mobile, photo=photo),
        "courses": courses,
        "certificates": dict(count=cert_count, typeCount=cert_types, latest=latest),
    }


def dashboard_courses(cursor, user):
    cursor.execute(
        """select c.id, c.published,
        e.expires_at is null or e.expires_at > now(),
        e.enrolled_at,
        (select jsonb_agg(jsonb_build_array(p.lesson_id, p.done, p.viewed_at, p.completed_at))
         from lms.lesson_progress p where p.user_id=e.user_id and p.course_id=e.course_id),
        (select greatest(max(p.completed_at), max(p.viewed_at), e.enrolled_at)
         from lms.lesson_progress p where p.user_id=e.user_id and p.course_id=e.course_id) as last_activity
        from lms.enrollments e join lms.courses c on c.id=e.course_id
        where e.user_id=%s::uuid and c.published is not null
        order by last_activity desc nulls last, e.enrolled_at desc, c.id""",
        (user["id"],),
    )
    courses = []
    for cid, published, active, _enrolled_at, progress_rows, last_activity in cursor.fetchall():
        lessons = _lesson_map(published)
        done_ids = {lid for lid, done, _viewed, _completed in (progress_rows or []) if done}
        total = len(lessons)
        done_count = sum(1 for item in lessons if item["id"] in done_ids)
        viewed = [(lid, when) for lid, _done, when, _completed in (progress_rows or [])
                  if when and any(item["id"] == lid for item in lessons)]
        last_viewed_id = max(viewed, key=lambda row: str(row[1]))[0] if viewed else None
        next_lesson = next((item for item in lessons if item["id"] == last_viewed_id
                            and item["id"] not in done_ids), None)
        if next_lesson is None:
            next_lesson = next((item for item in lessons if item["id"] not in done_ids), None)
        courses.append(
            {
                "id": cid,
                "title": (published or {}).get("title") or cid,
                "facts": (published or {}).get("facts") or [],
                "cover": _cover_url(published),
                "certificateAvailable": (published.get("completion") or {}).get("certificate") is True,
                "active": bool(active),
                "lessonCount": total,
                "completedCount": done_count,
                "lastViewedLessonId": last_viewed_id,
                "nextLessonId": next_lesson["id"] if next_lesson else None,
                "nextLessonTitle": next_lesson["title"] if next_lesson else None,
                "lastActivityAt": last_activity.isoformat() if last_activity else None,
            }
        )
    return courses


def dashboard_activity(cursor, user, period: str, today: date):
    current_monday = _monday(today)
    if period == "week":
        start = current_monday
        end = start + timedelta(days=6)
        buckets = [
            {"date": (start + timedelta(days=i)).isoformat(),
             "label": (start + timedelta(days=i)).strftime("%a"),
             "minutes": 0}
            for i in range(7)
        ]
        by_day = {b["date"]: b for b in buckets}
    elif period == "last_week":
        start = current_monday - timedelta(days=7)
        end = start + timedelta(days=6)
        buckets = [
            {"date": (start + timedelta(days=i)).isoformat(),
             "label": (start + timedelta(days=i)).strftime("%a"),
             "minutes": 0}
            for i in range(7)
        ]
        by_day = {b["date"]: b for b in buckets}
    else:
        start = today.replace(day=1)
        if today.month == 12:
            end = date(today.year + 1, 1, 1) - timedelta(days=1)
        else:
            end = date(today.year, today.month + 1, 1) - timedelta(days=1)
        buckets = []
        cur = start
        week_idx = 1
        while cur <= end:
            b_end = min(end, cur + timedelta(days=6))
            buckets.append({"date": cur.isoformat(), "end": b_end.isoformat(), "label": f"W{week_idx}", "minutes": 0})
            cur = b_end + timedelta(days=1)
            week_idx += 1
        by_day = None

    cursor.execute(
        """select task->>'day', coalesce((task->>'minutes')::integer, 0)
           from lms.study_weeks w
           join lms.enrollments e using (user_id, course_id)
           join lms.courses c on c.id = w.course_id
           cross join lateral jsonb_array_elements(w.sessions) task
           left join lms.lesson_progress p on p.user_id=w.user_id and p.course_id=w.course_id
               and p.lesson_id=task->>'lessonId'
           left join lms.study_review_history h on h.user_id=w.user_id and h.course_id=w.course_id
               and h.lesson_id=task->>'lessonId' and h.stage=(task->>'stage')::smallint
           where w.user_id=%s::uuid and c.published is not null
             and (task->>'day') >= %s and (task->>'day') <= %s
             and not coalesce((task->>'carried')::boolean, false)
             and case when task->>'kind' = 'review'
                 then (h.stage is not null or coalesce((task->>'reviewDone')::boolean, false))
                 else coalesce(p.done, false) end""",
        (user["id"], start.isoformat(), end.isoformat()),
    )
    total_minutes = 0
    for day_str, minutes in cursor.fetchall():
        mins = max(0, int(minutes or 0))
        total_minutes += mins
        if by_day is not None:
            if day_str in by_day:
                by_day[day_str]["minutes"] += mins
        else:
            for b in buckets:
                if b["date"] <= day_str <= b["end"]:
                    b["minutes"] += mins
                    break

    return {
        "period": period,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "totalMinutes": total_minutes,
        "days": [{"label": b["label"], "date": b["date"], "minutes": b["minutes"]} for b in buckets],
    }


def dashboard_goals(cursor, user, today: date):
    week_start = _monday(today)
    cursor.execute(
        """select task->>'id', w.course_id, c.published, task->>'lessonId', task->>'day',
                  coalesce((task->>'minutes')::integer, 0), coalesce(task->>'kind', 'learn'),
                  case when task->>'kind' = 'review'
                      then (h.stage is not null or coalesce((task->>'reviewDone')::boolean, false))
                      else coalesce(p.done, false) end as completed
           from lms.study_weeks w
           join lms.enrollments e using (user_id, course_id)
           join lms.courses c on c.id = w.course_id
           cross join lateral jsonb_array_elements(w.sessions) task
           left join lms.lesson_progress p on p.user_id=w.user_id and p.course_id=w.course_id
               and p.lesson_id=task->>'lessonId'
           left join lms.study_review_history h on h.user_id=w.user_id and h.course_id=w.course_id
               and h.lesson_id=task->>'lessonId' and h.stage=(task->>'stage')::smallint
           where w.user_id=%s::uuid and w.week = %s and c.published is not null
             and (e.expires_at is null or e.expires_at > now())
             and not coalesce((task->>'carried')::boolean, false)
           order by task->>'day', w.course_id""",
        (user["id"], week_start),
    )
    lesson_cache = {}
    goals = []
    for tid, cid, published, lid, day_str, mins, kind, completed in cursor.fetchall():
        if cid not in lesson_cache:
            lesson_cache[cid] = {item["id"]: item["title"] for item in _lesson_map(published)}
        title = lesson_cache[cid].get(lid)
        if not title:
            continue
        goals.append(
            {
                "id": tid,
                "courseId": cid,
                "courseTitle": (published or {}).get("title") or cid,
                "lessonId": lid,
                "title": title,
                "day": day_str,
                "minutes": int(mins or 0),
                "kind": kind,
                "completed": bool(completed),
            }
        )
    completed_count = sum(1 for g in goals if g["completed"])
    return {"goals": goals, "completedCount": completed_count, "totalCount": len(goals)}


def dashboard_achievements(cursor, user):
    cursor.execute(
        """select code, course_id, course_title, course_type, issued_on
           from lms.issued_certificates
           where user_id=%s::uuid and revoked_at is null
           order by issued_on desc, code limit 5""",
        (user["id"],),
    )
    certs = cursor.fetchall()
    items = [
        {
            "kind": "certificate",
            "title": course_title,
            "subtitle": f"Certificate earned · {course_type or 'Course'}",
            "date": issued_on.isoformat() if issued_on else None,
            "href": f"verify.html?code={code}",
        }
        for code, _cid, course_title, course_type, issued_on in certs
    ]

    if len(items) < 3:
        cursor.execute(
            """select a.course_id, a.course_title, a.lesson_title, a.kind, a.percent, a.finished_at
               from lms.assessment_attempts a
               where a.user_id=%s::uuid and a.state='Passed'
               order by a.finished_at desc nulls last limit 3""",
            (user["id"],),
        )
        for cid, ctitle, ltitle, kind, pct, finished_at in cursor.fetchall():
            if len(items) >= 3:
                break
            items.append(
                {
                    "kind": "milestone",
                    "title": f"Passed {ltitle}",
                    "subtitle": f"{ctitle} · {kind.title()} ({pct}%)",
                    "date": finished_at.date().isoformat() if finished_at else None,
                    "href": f"learning.html?course={cid}",
                }
            )

    if len(items) < 3:
        cursor.execute(
            """select count(*) filter (where done) from lms.lesson_progress where user_id=%s::uuid""",
            (user["id"],),
        )
        done_total = cursor.fetchone()[0] or 0
        if done_total > 0:
            items.append(
                {
                    "kind": "milestone",
                    "title": f"Completed {done_total} lesson{'s' if done_total != 1 else ''}",
                    "subtitle": "Learning milestone",
                    "date": None,
                    "href": "my-courses.html",
                }
            )

    return items[:3]


def register_student_dashboard(app, current_user, course_cursor):
    router = APIRouter(prefix="/api/v1")

    @router.get("/me/dashboard")
    def dashboard(response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return dashboard_summary(cursor, user)

    @router.get("/me/dashboard/courses")
    def courses(response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return dashboard_courses(cursor, user)

    @router.get("/me/dashboard/activity")
    def activity(
        response: Response,
        period: Literal["week", "last_week", "month"] = "week",
        today: date = Query(default_factory=lambda: datetime.now(timezone.utc).date()),
        user=Depends(current_user),
    ):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return dashboard_activity(cursor, user, period, today)

    @router.get("/me/dashboard/streak")
    def streak(response: Response, tz: str = Query("UTC", max_length=100), user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("select (now() at time zone name)::date from pg_timezone_names where name=%s", (tz,))
            row = cursor.fetchone()
            if not row:
                raise HTTPException(422, "Invalid time zone.")
            today = row[0]
            cursor.execute(
                """select distinct (happened_at at time zone %s)::date
                   from lms.learner_events where user_id=%s::uuid and
                   ((category='Learning' and action in ('Viewed lesson','Lesson completed',
                     'Note saved','Study review completed')) or category='Assessments')""",
                (tz, user["id"]),
            )
            days = {row[0] for row in cursor.fetchall()}
        day = today if today in days else today - timedelta(days=1)
        count = 0
        while day in days:
            count += 1
            day -= timedelta(days=1)
        return {"days": count, "activeToday": today in days}

    @router.get("/me/dashboard/goals")
    def goals(
        response: Response,
        today: date = Query(default_factory=lambda: datetime.now(timezone.utc).date()),
        user=Depends(current_user),
    ):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            return dashboard_goals(cursor, user, today)

    @router.get("/me/dashboard/certificates")
    def certificates(response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(
                """select count(*), count(distinct course_type),
                (array_agg(course_title order by issued_on desc,code))[1]
                from lms.issued_certificates where user_id=%s::uuid and revoked_at is null""",
                (user["id"],),
            )
            count, types, latest = cursor.fetchone()
            achievements = dashboard_achievements(cursor, user)
            return dict(count=count, typeCount=types, latest=latest, achievements=achievements)


    @router.get("/navigation/courses")
    def navigation_courses(q: str = Query(min_length=1, max_length=100)):
        with course_cursor() as cursor:
            cursor.execute("""select id, published->>'title' from lms.courses
                where published is not null and archived_at is null
                and strpos(lower(coalesce(published->>'title','')), lower(%s)) > 0
                order by published_at desc nulls last, id limit 10""", (q.strip(),))
            return [dict(id=cid, title=title or "Untitled course") for cid, title in cursor.fetchall()]

    @router.get("/me/notifications")
    def notifications(response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        uid = user["id"]
        with course_cursor() as cursor:
            cursor.execute("""select * from (
                select 'certificate:' || code as id, 'Certificate issued' as title,
                    course_title as detail, issued_on::timestamptz as happened,
                    'certificates.html' as href
                from lms.issued_certificates where user_id=%s::uuid and revoked_at is null
                union all
                select 'enrollment:' || course_id, 'Course enrollment',
                    coalesce(c.published->>'title', e.course_id), enrolled_at,
                    'my-courses.html'
                from lms.enrollments e left join lms.courses c on c.id=e.course_id
                where e.user_id=%s::uuid
                union all
                select 'assessment:' || course_id || ':' || lesson_title || ':' || finished_at::text,
                    'Assessment ' || lower(state), lesson_title, finished_at,
                    'learning.html?course=' || course_id
                from lms.assessment_attempts where user_id=%s::uuid
                    and state in ('Passed','Failed') and finished_at is not null
                union all
                select 'question-reply:' || r.id, 'New question reply',
                    coalesce(q.title, left(q.question,100)), r.created_at,
                    'course-discussion.html?course=' || q.course_id || '&question=' || q.id
                from lms.course_question_replies r join lms.course_questions q on q.id=r.question_id
                join lms.course_question_follows f on f.question_id=q.id
                where f.user_id=%s::uuid and r.user_id<>f.user_id
                  and exists(select 1 from lms.enrollments e where e.course_id=q.course_id
                    and e.user_id=f.user_id and (e.expires_at is null or e.expires_at>now()))
                  and not exists(select 1 from lms.community_hidden h where h.course_id=q.course_id
                    and h.kind='question' and h.target=q.id::text)
                union all
                select 'question-answer:' || q.id, 'Question answered',
                    coalesce(q.title, left(q.question,100)), q.answered_at,
                    'course-discussion.html?course=' || q.course_id || '&question=' || q.id
                from lms.course_questions q join lms.course_question_follows f on f.question_id=q.id
                where f.user_id=%s::uuid and q.answered_at is not null
                  and exists(select 1 from lms.enrollments e where e.course_id=q.course_id
                    and e.user_id=f.user_id and (e.expires_at is null or e.expires_at>now()))
                  and not exists(select 1 from lms.community_hidden h where h.course_id=q.course_id
                    and h.kind='question' and h.target=q.id::text)
                ) n order by happened desc nulls last limit 20""", (uid, uid, uid, uid, uid))
            return [dict(id=i,title=t,detail=d,time=h,href=p) for i,t,d,h,p in cursor.fetchall()]

    app.include_router(router)
