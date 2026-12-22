"""Admin review queues and community reporting."""
from datetime import date, datetime
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from accounts import ACCOUNT_NAME
from audit_log import record_audit_event
from courses import CourseId


class ReportInput(BaseModel):
    kind: Literal["review", "question", "answer"]
    target: str = Field(min_length=1, max_length=100)
    reason: str = Field(min_length=1, max_length=500)
    category: Literal["spam", "harassment", "inappropriate", "misleading", "off_topic", "other"] = "other"


class Resolution(BaseModel):
    action: Literal["dismiss", "hide", "restore"]
    note: str = Field(default="", max_length=500)


def content_metadata(cursor, course, kind, target):
    if kind == "review":
        sql="select r.body,r.updated_at,r.user_id from lms.course_reviews r where r.course_id=%s and r.user_id::text=%s"
    elif kind == "question":
        sql="select r.question,r.created_at,r.user_id from lms.course_questions r where r.course_id=%s and r.id::text=%s"
    else:
        sql="select r.body,r.created_at,r.user_id from lms.course_question_replies r join lms.course_questions q on q.id=r.question_id where q.course_id=%s and r.id::text=%s"
    cursor.execute("select x.*, "+ACCOUNT_NAME+" from ("+sql+") x join auth.users u on u.id=x.user_id left join lms.account_profiles p on p.user_id=u.id",(course,target))
    row=cursor.fetchone()
    return {"content":row[0],"postedAt":row[1],"author":row[3]} if row else None


def content(cursor, course, kind, target):
    if kind == "review":
        cursor.execute("select body from lms.course_reviews where course_id=%s and user_id::text=%s", (course, target))
    elif kind == "question":
        cursor.execute("select question from lms.course_questions where course_id=%s and id::text=%s", (course, target))
    else:
        cursor.execute("""select r.body from lms.course_question_replies r
            join lms.course_questions q on q.id=r.question_id where q.course_id=%s and r.id::text=%s""", (course, target))
    row = cursor.fetchone()
    return row[0] if row else None


def register_admin_review(app, current_user, require_admin, course_cursor, invalidate):
    router = APIRouter(prefix="/api/v1")

    grading_results = """with results as (
        select a.id::text id,a.user_id,a.course_id,a.course_title,a.lesson_title,a.kind,
          case when a.state='In progress' then 'timed-out' else lower(replace(a.state,' ','-')) end state,
          coalesce(a.finished_at,a.deadline,a.started_at) submitted,a.percent score
        from lms.assessment_attempts a
        where a.state<>'In progress' or a.deadline<=now()
        union all
        select 'code-'||s.id,s.user_id,s.course_id,coalesce(c.published->>'title',c.draft->>'title',c.id),
          coalesce(s.lesson_title,s.lesson_id),'coding',case when s.passed=s.total then 'passed' else 'failed' end,s.created_at,
          round(s.passed::numeric/s.total*100)::integer
        from lms.coding_submissions s join lms.courses c on c.id=s.course_id
    ), filtered as (
        select r.*, """ + ACCOUNT_NAME + """ student,u.email from results r
        join auth.users u on u.id=r.user_id left join lms.account_profiles p on p.user_id=u.id
        where (%s='' or r.course_id=%s) and (%s='' or r.kind=%s)
          and (%s='' or strpos(lower(concat_ws(' ', """ + ACCOUNT_NAME + """,u.email,r.course_title,r.lesson_title)), lower(%s))>0)
          and (%s::timestamptz is null or r.submitted>=%s::timestamptz)
          and (%s::timestamptz is null or r.submitted<%s::timestamptz)
    )"""

    @router.get("/admin/grading")
    def grading(response: Response, status: str = Query("all", pattern="^(all|passed|failed|timed-out|canceled)$"),
                course: str = Query("", max_length=80), search: str = Query("", max_length=120),
                kind: str = Query("", pattern="^(|quiz|exam|coding)$"), start: datetime | None = None,
                end: datetime | None = None, page: int = Query(1, ge=1, le=100000), admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        if start and end and start >= end:
            raise HTTPException(422, "Choose a valid date range.")
        q = search.strip()
        params = (course,course,kind,kind,q,q,start,start,end,end)
        with course_cursor() as cursor:
            cursor.execute(grading_results + """, summary as (
                select count(*) total,count(*) filter(where state='passed') passed,
                    count(*) filter(where state='failed') failed,count(*) filter(where state='timed-out') timed_out,
                    count(*) filter(where state='canceled') canceled from filtered
            ), page_rows as (
                select * from filtered where (%s='all' or state=%s)
                order by submitted desc,id desc limit 31 offset %s
            ) select summary.*,coalesce((select jsonb_agg(jsonb_build_object(
                'id',id,'student',student,'email',email,'courseId',course_id,'course',course_title,
                'lesson',lesson_title,'kind',kind,'state',state,'submitted',submitted,'score',score)
                order by submitted desc,id desc) from page_rows),'[]'::jsonb) from summary""",
                (*params,status,status,(page-1)*30))
            total,passed,failed,timed_out,canceled,rows = cursor.fetchone()
        completed = passed+failed+timed_out
        return {"items":rows[:30],"hasMore":len(rows)>30,"summary":{"total":total,"passed":passed,
            "failed":failed,"timedOut":timed_out,"canceled":canceled,
            "passRate":round(passed/completed*100,1) if completed else None}}

    @router.get("/admin/grading/{submission_id}")
    def grading_detail(submission_id: str, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            if submission_id.startswith('code-'):
                code_id = submission_id[5:]
                if not code_id.isdecimal() or len(code_id)>18:
                    raise HTTPException(404,"Submission not found.")
                cursor.execute("""select s.user_id,s.course_id,s.lesson_id,s.passed,s.total,s.created_at,
                    s.source_code,s.language,s.test_results from lms.coding_submissions s where s.id=%s""",(int(code_id),))
                row=cursor.fetchone()
                if not row: raise HTTPException(404,"Submission not found.")
                uid,course,lesson,passed,total,submitted,source,language,tests=row
                cursor.execute("""select id,created_at,passed,total from lms.coding_submissions
                    where user_id=%s and course_id=%s and lesson_id=%s order by created_at desc,id desc limit 50""",(uid,course,lesson))
                history=[{"id":'code-'+str(r[0]),"date":r[1],"score":round(r[2]/r[3]*100),"state":'passed' if r[2]==r[3] else 'failed'} for r in cursor.fetchall()]
                return {"kind":"coding","passed":passed,"total":total,"source":source,"language":language,"tests":tests,"history":history}
            try: attempt_id=str(UUID(submission_id))
            except ValueError: raise HTTPException(404,"Submission not found.") from None
            cursor.execute("""select user_id,course_id,lesson_id,kind,started_at,deadline,finished_at,state,
                questions,answers,correct,percent,pass_mark,remaining from lms.assessment_attempts
                where id=%s::uuid and (state<>'In progress' or deadline<=now())""",(attempt_id,))
            row=cursor.fetchone()
            if not row: raise HTTPException(404,"Submission not found.")
            uid,course,lesson,kind,started,deadline,finished,state,questions,answers,correct,score,pass_mark,remaining=row
            if state=='In progress': state,finished='Timed out',deadline
            cursor.execute("""select id,coalesce(finished_at,deadline,started_at),percent,
                case when state='In progress' then 'Timed out' else state end from lms.assessment_attempts
                where user_id=%s and course_id=%s and lesson_id=%s and kind=%s and (state<>'In progress' or deadline<=now())
                order by started_at desc,id desc limit 50""",(uid,course,lesson,kind))
            history=[{"id":str(r[0]),"date":r[1],"score":r[2],"state":r[3]} for r in cursor.fetchall()]
            snapshot=bool(questions and all(isinstance(q,dict) for q in questions))
            return {"kind":kind,"started":started,"deadline":deadline,"finished":finished,"state":state,
                "correct":correct,"total":len(questions),"score":score,"passMark":pass_mark if snapshot else None,
                "remaining":remaining,"questions":questions if snapshot else None,"answers":answers if snapshot else None,
                "history":history}

    @router.post("/courses/{course_id}/community/reports", status_code=201)
    def report(course_id: CourseId, body: ReportInput, user=Depends(current_user)):
        reason = body.reason.strip()
        if not reason:
            raise HTTPException(422, "Enter a report reason.")
        with course_cursor() as cursor:
            cursor.execute("""select 1 from lms.enrollments e join lms.courses c on c.id=e.course_id
                where e.course_id=%s and e.user_id=%s::uuid and c.published is not null
                and (e.expires_at is null or e.expires_at>now())""", (course_id, user["id"]))
            if not cursor.fetchone():
                raise HTTPException(403, "Active enrollment required.")
            original = content(cursor, course_id, body.kind, body.target)
            if original is None:
                raise HTTPException(404, "Content not found.")
            cursor.execute("""insert into lms.community_reports(id,course_id,kind,target,reporter_id,reason,reason_category,content_snapshot)
                values (%s,%s,%s,%s,%s::uuid,%s,%s,%s) on conflict do nothing returning id""",
                (str(uuid4()), course_id, body.kind, body.target, user["id"], reason, body.category, original))
            if not cursor.fetchone():
                raise HTTPException(409, "You have already reported this content.")
            cursor.execute("insert into lms.learner_events(user_id,course_id,category,action,detail) values (%s::uuid,%s,'Community','Content reported',%s)",(user["id"],course_id,body.kind))
        return {"reported": True}

    @router.get("/admin/moderation")
    def moderation(response: Response, state: Literal["open", "resolved", "hidden"] = "open",
                   kind: Literal["all", "review", "question", "answer"] = "all",
                   course: str = Query("", max_length=80), search: str = Query("", max_length=200),
                   reason: str = Query("", max_length=40), start: date | None = None, end: date | None = None,
                   page: int = Query(1, ge=1, le=100000), admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        if start and end and start > end:
            raise HTTPException(422, "Choose a valid date range.")
        with course_cursor() as cursor:
            cursor.execute("""select count(*) filter(where state='open'), count(*) filter(where state='dismissed'),
                count(*) filter(where resolved_at::date=current_date) from lms.community_reports""")
            opened, dismissed, resolved_today = cursor.fetchone()
            cursor.execute("select count(*) from lms.community_hidden")
            hidden = cursor.fetchone()[0]
            conditions = ["r.state='open'" if state == "open" else "r.state<>'open'" if state == "resolved" else "h.target is not null and r.state='hidden'"]
            args = []
            for clause, value in [("r.kind=%s",kind if kind!='all' else None),("r.course_id=%s",course),("r.reason_category=%s",reason),("r.created_at::date>=%s",start),("r.created_at::date<=%s",end),("strpos(lower(concat_ws(' ', r.reason,r.content_snapshot,c.published->>'title',c.draft->>'title',u.email,"+ACCOUNT_NAME+")),lower(%s))>0",search.strip())]:
                if value:
                    conditions.append(clause);args.append(value)
            cursor.execute("""select r.id,r.course_id,r.kind,r.target,r.reason,r.state,r.created_at,
                coalesce(c.published->>'title',c.draft->>'title',c.id),""" + ACCOUNT_NAME + """,
                r.reason_category,r.resolution_note,r.resolved_at,r.resolved_by,r.content_snapshot,h.target is not null
                from lms.community_reports r join lms.courses c on c.id=r.course_id
                join auth.users u on u.id=r.reporter_id left join lms.account_profiles p on p.user_id=u.id
                left join lms.community_hidden h on h.course_id=r.course_id and h.kind=r.kind and h.target=r.target
                where """ + " and ".join(conditions) + " order by r.created_at desc,r.id desc limit 31 offset %s", (*args,(page-1)*30))
            rows=cursor.fetchall()
            items=[]
            for r in rows[:30]:
                metadata=content_metadata(cursor,r[1],r[2],r[3]);current=metadata["content"] if metadata else None;items.append(dict(id=str(r[0]),courseId=r[1],kind=r[2],target=r[3],reason=r[4],state=r[5],created=r[6],course=r[7],reporter=r[8],reasonCategory=r[9],note=r[10],resolvedAt=r[11],resolvedBy=r[12],content=current if current is not None else r[13],contentAvailable=current is not None,hidden=r[14],author=metadata["author"] if metadata else None,postedAt=metadata["postedAt"] if metadata else None))
        return {"items":items,"hasMore":len(rows)>30,"summary":{"open":opened,"hidden":hidden,"dismissed":dismissed,"resolvedToday":resolved_today}}

    @router.post("/admin/moderation/{report_id}")
    def resolve(report_id: UUID, body: Resolution, admin=Depends(require_admin)):
        with course_cursor() as cursor:
            cursor.execute("select course_id,kind,target,state from lms.community_reports where id=%s",(str(report_id),))
            row=cursor.fetchone()
            if not row: raise HTTPException(404,"Report not found.")
            course,kind,target,_=row
            cursor.execute("select pg_advisory_xact_lock(hashtextextended(%s,0))",(f"moderation:{course}:{kind}:{target}",))
            cursor.execute("select state from lms.community_reports where id=%s for update",(str(report_id),))
            state=cursor.fetchone()[0]
            if body.action == "restore":
                cursor.execute("delete from lms.community_hidden where course_id=%s and kind=%s and target=%s returning target",(course,kind,target))
                if not cursor.fetchone(): raise HTTPException(409,"Content is already visible.")
                next_state="restored"
                cursor.execute("update lms.community_reports set state='restored',resolved_at=now(),resolved_by=%s,resolution_note=%s where course_id=%s and kind=%s and target=%s and state='hidden'",(admin.get("email") or admin['id'],body.note.strip(),course,kind,target))
            else:
                if state != "open": raise HTTPException(409,"Report already resolved.")
                if body.action == "hide":
                    if content(cursor,course,kind,target) is None: raise HTTPException(409,"Content no longer exists.")
                    cursor.execute("insert into lms.community_hidden(course_id,kind,target) values (%s,%s,%s) on conflict do nothing",(course,kind,target))
                    next_state="hidden"
                    cursor.execute("update lms.community_reports set state='hidden',resolved_at=now(),resolved_by=%s,resolution_note=%s where course_id=%s and kind=%s and target=%s and state='open'",(admin.get("email") or admin['id'],body.note.strip(),course,kind,target))
                else:
                    next_state="dismissed"
                    cursor.execute("update lms.community_reports set state='dismissed',resolved_at=now(),resolved_by=%s,resolution_note=%s where id=%s",(admin.get("email") or admin['id'],body.note.strip(),str(report_id)))
            record_audit_event(cursor,admin,"Moderation",{"hide":"Hid reported content","restore":"Restored reported content","dismiss":"Dismissed report"}[body.action],f"{course} / {kind} / {target}",target_id=str(report_id),details={"previous":{"state":state},"updated":{"state":next_state},"summary":body.note.strip()})
        invalidate()
        return {"resolved":True}

    app.include_router(router)
