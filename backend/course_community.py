from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, StringConstraints

from courses import CourseId, LessonId, course_cursor, learning_version

QuestionText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
AnswerText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class Question(BaseModel):
    category: Literal["content", "support"] = "content"
    supportTopic: Literal["certificates", "media", "downloads", "other"] | None = None
    question: QuestionText
    lessonId: LessonId | None = None
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)] | None = None
    videoSeconds: Annotated[int, Field(strict=True, ge=0, le=86400)] | None = None


class Answer(BaseModel):
    answer: AnswerText


class HelpfulVote(BaseModel):
    helpful: bool


class Announcement(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class AnnouncementComment(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class Review(BaseModel):
    rating: Annotated[int, Field(strict=True, ge=1, le=5)]
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1500)]


class VideoNote(BaseModel):
    lessonId: LessonId
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    seconds: Annotated[int, Field(strict=True, ge=0, le=86400)]


class VideoNoteEdit(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]

class Note(BaseModel):
    body: Annotated[str, Field(max_length=16000)]


def check_access(cursor, course_id, user_id=None):
    if user_id is None:
        cursor.execute("select 1 from lms.courses where id = %s", (course_id,))
    else:
        cursor.execute(
            """select 1 from lms.enrollments e join lms.courses c on c.id = e.course_id
               where e.course_id = %s and e.user_id = %s::uuid and c.published is not null
               and (e.expires_at is null or e.expires_at > now())""", (course_id, user_id),
        )
    if cursor.fetchone() is None:
        if user_id is None:
            raise HTTPException(404, "Course not found.")
        raise HTTPException(403, "An active enrollment is required to use this section.")


def records(cursor, names):
    return [dict(zip(names, row)) for row in cursor.fetchall()]


def register_course_community(app, current_user, require_admin, is_admin, invalidate_public_courses):
    router = APIRouter(prefix="/api/v1", tags=["Course community"])
    student = Depends(current_user)
    admin = Depends(require_admin)

    def note_key(course_id, lesson_id, user):
        version, enrolled, _ = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "Enroll in this course to use lesson notes.")
        if not any(lesson["id"] == lesson_id for module in version["curriculum"] for lesson in module["lessons"]):
            raise HTTPException(404, "Lesson not found.")
        return user["id"], course_id, lesson_id

    def video_note_lessons(course_id, user):
        version, enrolled, _ = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "Enroll in this course to use notes.")
        return {lesson["id"]: lesson["title"] for module in version["curriculum"]
                for lesson in module["lessons"] if lesson["type"] == "video"}

    @router.get("/me/courses/{course_id}/video-notes")
    def video_notes(course_id: CourseId, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        videos = video_note_lessons(course_id, user)
        with course_cursor() as cursor:
            cursor.execute(
                """select id, lesson_id, body, seconds, updated_at from lms.video_notes
                   where user_id=%s::uuid and course_id=%s and lesson_id=any(%s)
                   order by updated_at desc, id desc""",
                (user["id"], course_id, list(videos)),
            )
            notes = [{"id": row[0], "lessonId": row[1], "title": videos[row[1]], "body": row[2],
                      "seconds": row[3], "updatedAt": row[4]} for row in cursor.fetchall()]
        return {"notes": notes}

    @router.post("/me/courses/{course_id}/video-notes", status_code=201)
    def create_video_note(course_id: CourseId, body: VideoNote, user=student):
        if body.lessonId not in video_note_lessons(course_id, user):
            raise HTTPException(403, "Notes can only be saved for video lessons.")
        with course_cursor() as cursor:
            cursor.execute(
                """insert into lms.video_notes(user_id,course_id,lesson_id,body,seconds)
                   values (%s::uuid,%s,%s,%s,%s) returning id""",
                (user["id"], course_id, body.lessonId, body.body, body.seconds),
            )
            note_id = cursor.fetchone()[0]
        return {"id": note_id}

    @router.put("/me/courses/{course_id}/video-notes/{note_id}")
    def edit_video_note(course_id: CourseId, note_id: int, body: VideoNoteEdit, user=student):
        videos = video_note_lessons(course_id, user)
        with course_cursor() as cursor:
            cursor.execute(
                """update lms.video_notes set body=%s, updated_at=now()
                   where id=%s and user_id=%s::uuid and course_id=%s and lesson_id=any(%s) returning id""",
                (body.body, note_id, user["id"], course_id, list(videos)),
            )
            if cursor.fetchone() is None:
                raise HTTPException(404, "Note not found.")
        return {"saved": True}

    @router.delete("/me/courses/{course_id}/video-notes/{note_id}")
    def delete_video_note(course_id: CourseId, note_id: int, user=student):
        video_note_lessons(course_id, user)
        with course_cursor() as cursor:
            cursor.execute(
                """delete from lms.video_notes where id=%s and user_id=%s::uuid and course_id=%s returning id""",
                (note_id, user["id"], course_id),
            )
            if cursor.fetchone() is None:
                raise HTTPException(404, "Note not found.")
        return {"deleted": True}
    @router.get("/me/courses/{course_id}/lessons/{lesson_id}/note")
    def get_note(course_id: CourseId, lesson_id: LessonId, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        key = note_key(course_id, lesson_id, user)
        with course_cursor() as cursor:
            cursor.execute(
                "select body from lms.lesson_notes where user_id = %s::uuid and course_id = %s and lesson_id = %s",
                key,
            )
            row = cursor.fetchone()
        return {"body": row[0] if row else None}

    @router.put("/me/courses/{course_id}/lessons/{lesson_id}/note")
    def save_note(course_id: CourseId, lesson_id: LessonId, body: Note, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        key = note_key(course_id, lesson_id, user)
        version, _, _ = learning_version(course_id, user["id"])
        if not any(lesson["id"] == lesson_id and lesson["type"] == "video"
                   for module in version["curriculum"] for lesson in module["lessons"]):
            raise HTTPException(403, "Notes can only be saved for video lessons.")
        with course_cursor() as cursor:
            cursor.execute(
                """insert into lms.lesson_notes (user_id, course_id, lesson_id, body)
                   values (%s::uuid, %s, %s, %s) on conflict (user_id, course_id, lesson_id)
                   do update set body = excluded.body, updated_at = now()""",
                (*key, body.body),
            )
        return {"saved": True}

    @router.get("/courses/{course_id}/community")
    def community(course_id: CourseId, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            check_access(cursor, course_id, user["id"])
            cursor.execute(
                """select a.title, a.body, a.created_at, a.id,
                   coalesce(nullif(p.name,''),'Course team'),
                   (select count(*) from lms.announcement_comments c where c.announcement_id=a.id)
                   from lms.course_announcements a left join lms.account_profiles p on p.user_id=a.author_id
                   where a.course_id = %s order by a.id desc limit 50""", (course_id,),
            )
            announcements = records(cursor, ("title", "body", "createdAt", "id", "author", "commentCount"))
            cursor.execute(
                """select r.rating,r.body,r.updated_at,r.user_id::text,
                   coalesce(nullif(p.name,''),'Learner'), r.user_id <> %s::uuid,
                   (select v.helpful from lms.course_review_votes v where v.course_id=r.course_id
                    and v.reviewer_id=r.user_id and v.voter_id=%s::uuid)
                   from lms.course_reviews r left join lms.account_profiles p on p.user_id=r.user_id
                   where r.course_id=%s and not exists(select 1 from lms.community_hidden h
                   where h.course_id=r.course_id and h.kind='review' and h.target=r.user_id::text)
                   order by r.updated_at desc limit 50""", (user["id"], user["id"], course_id),
            )
            reviews = records(cursor, ("rating", "body", "updatedAt", "id", "author", "canVote", "myVote"))
            cursor.execute("""select r.rating,count(*) from lms.course_reviews r where r.course_id=%s
                and not exists(select 1 from lms.community_hidden h where h.course_id=r.course_id
                and h.kind='review' and h.target=r.user_id::text) group by r.rating""", (course_id,))
            breakdown = dict(cursor.fetchall())
            count = sum(breakdown.values())
            cursor.execute(
                "select rating, body from lms.course_reviews where course_id = %s and user_id = %s::uuid",
                (course_id, user["id"]),
            )
            own = cursor.fetchone()
        return {"announcements": announcements, "reviews": reviews,
                "ratingSummary": {"count": count, "breakdown": breakdown,
                                  "average": round(sum(stars * total for stars, total in breakdown.items()) / count, 1) if count else None},
                "ownReview": {"rating": own[0], "body": own[1]} if own else None}

    @router.post("/courses/{course_id}/community/questions", status_code=201)
    def ask(course_id: CourseId, body: Question, user=student):
        if body.category == "content" and body.supportTopic is not None:
            raise HTTPException(422, "Support topics are only available for support questions.")
        if body.videoSeconds is not None and not body.lessonId:
            raise HTTPException(422, "Choose a lesson for the video timestamp.")
        if body.lessonId:
            version, enrolled, _ = learning_version(course_id, user["id"])
            if not enrolled:
                raise HTTPException(403, "Enroll in this course to post a question.")
            if not any(lesson["id"] == body.lessonId for module in version["curriculum"] for lesson in module["lessons"]):
                raise HTTPException(404, "Lesson not found.")
        with course_cursor() as cursor:
            check_access(cursor, course_id, user["id"])
            cursor.execute(
                """insert into lms.course_questions
                   (course_id, user_id, question, lesson_id, title, video_seconds, category, support_topic)
                   values (%s, %s::uuid, %s, %s, %s, %s, %s, %s) returning id""",
                (course_id, user["id"], body.question, body.lessonId, body.title, body.videoSeconds, body.category, body.supportTopic),
            )
            question_id = cursor.fetchone()[0]
            cursor.execute("""insert into lms.course_question_follows(question_id,user_id)
                values (%s,%s::uuid) on conflict do nothing""", (question_id, user["id"]))
        return {"saved": True, "id": question_id}

    @router.get("/courses/{course_id}/community/questions")
    def questions(course_id: CourseId, response: Response, user=student,
                  search: Annotated[str, Query(max_length=120)] = "",
                  lesson: Annotated[str, Query(max_length=80)] = "",
                  sort: Literal["recent", "helpful", "recommended"] = "recent",
                  unanswered: bool = False, mine: bool = False, following: bool = False,
                  category: Literal["content", "support"] | None = None,
                  status: Literal["all", "unanswered", "answered", "resolved"] = "all",
                  offset: Annotated[int, Query(ge=0, le=100000)] = 0):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            check_access(cursor, course_id, None if is_admin(user) else user["id"])
            condition = """q.course_id = %s and (%s = '' or q.lesson_id = %s)
               and (q.category = 'content' or q.user_id = %s::uuid or %s)
               and not exists(select 1 from lms.community_hidden h where h.course_id=q.course_id
                   and h.kind='question' and h.target=q.id::text)
               and strpos(lower(coalesce(q.title,'') || ' ' || q.question), lower(%s)) > 0
               and (not %s or q.user_id=%s::uuid)
               and (not %s or exists(select 1 from lms.course_question_follows f
                    where f.question_id=q.id and f.user_id=%s::uuid))
               and (%s::text is null or q.category = %s)
               and (%s = 'all' or (%s = 'resolved' and q.resolved_at is not null)
                    or (%s = 'unanswered' and q.resolved_at is null and q.answer is null and not exists
                       (select 1 from lms.course_question_replies r where r.question_id=q.id))
                    or (%s = 'answered' and q.resolved_at is null and (q.answer is not null or exists
                       (select 1 from lms.course_question_replies r where r.question_id=q.id))))
               and (not %s or (q.answer is null and not exists
                    (select 1 from lms.course_question_replies r where r.question_id = q.id)))"""
            params = (course_id, lesson, lesson, user["id"], is_admin(user), search.strip(), mine, user["id"], following, user["id"], category, category, status, status, status, status, unanswered)
            cursor.execute("select count(*) from lms.course_questions q where " + condition, params)
            total = cursor.fetchone()[0]
            if sort == "recommended":
                order = """case when q.answer is null and not exists
                    (select 1 from lms.course_question_replies r where r.question_id=q.id)
                    then 0 else 1 end, votes desc, q.id desc"""
            else:
                order = "votes desc, q.id desc" if sort == "helpful" else "q.id desc"
            cursor.execute(
                """select q.id, q.question, q.lesson_id, q.created_at,
                    q.title, q.video_seconds, q.category, q.support_topic, q.resolved_at, coalesce((select nullif(p.name,'') from lms.account_profiles p where p.user_id=q.user_id),'Learner') as author,
                    exists(select 1 from lms.course_question_follows f
                        where f.question_id=q.id and f.user_id=%s::uuid),
                    (select count(*) from lms.course_question_votes v where v.question_id = q.id) as votes,
                    (select count(*) from lms.course_question_replies r where r.question_id = q.id)
                        + case when q.answer is null then 0 else 1 end as replies,
                    exists (select 1 from lms.course_question_votes v where v.question_id=q.id and v.user_id=%s::uuid)
                    from lms.course_questions q where """ + condition + " order by " + order + " limit 20 offset %s",
                (user["id"], user["id"], *params, offset),
            )
            return {"total": total, "questions": records(cursor,
                     ("id", "question", "lessonId", "createdAt", "title", "videoSeconds", "category", "supportTopic", "resolvedAt", "author", "following", "votes", "replies", "voted"))}

    def require_question(cursor, course_id, question_id, user):
        check_access(cursor, course_id, None if is_admin(user) else user["id"])
        cursor.execute("""select q.question,q.answer,q.created_at,q.category,q.user_id::text from lms.course_questions q
                          where q.course_id=%s and q.id=%s and not exists(select 1 from lms.community_hidden h
                          where h.course_id=q.course_id and h.kind='question' and h.target=q.id::text)""", (course_id, question_id))
        row = cursor.fetchone()
        if row is None:
            raise HTTPException(404, "Question not found.")
        if row[3] == "support" and not is_admin(user) and row[4] != str(user["id"]):
            raise HTTPException(404, "Question not found.")
        return row

    @router.get("/courses/{course_id}/community/questions/{question_id}")
    def discussion(course_id: CourseId, question_id: int, response: Response, user=student,
                   offset: Annotated[int, Query(ge=0, le=100000)] = 0):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            question, answer, created, category, _ = require_question(cursor, course_id, question_id, user)
            cursor.execute("""select title,video_seconds,support_topic,lesson_id,
                coalesce((select nullif(p.name,'') from lms.account_profiles p where p.user_id=q.user_id),'Learner'),
                (select count(*) from lms.course_question_votes v where v.question_id=q.id),
                exists(select 1 from lms.course_question_votes v where v.question_id=q.id and v.user_id=%s::uuid)
                from lms.course_questions q where course_id=%s and id=%s""",
                           (user["id"], course_id, question_id))
            title, video_seconds, support_topic, lesson_id, author, votes, voted = cursor.fetchone()
            cursor.execute("""select r.body,r.from_admin,r.created_at,r.id,
                coalesce((select nullif(p.name,'') from lms.account_profiles p where p.user_id=r.user_id),'Learner')
                from lms.course_question_replies r
                join lms.course_questions q on q.id=r.question_id where r.question_id=%s
                and not exists(select 1 from lms.community_hidden h where h.course_id=q.course_id
                and h.kind='answer' and h.target=r.id::text) order by r.id asc limit 51 offset %s""", (question_id, offset))
            replies = records(cursor, ("body", "fromAdmin", "createdAt", "id", "author"))
        return {"question": question, "title": title, "author": author, "lessonId": lesson_id, "votes": votes, "voted": voted, "category": category, "supportTopic": support_topic, "canReply": category == "content" or is_admin(user), "videoSeconds": video_seconds, "createdAt": created, "previousAnswer": answer,
                "replies": replies[:50], "hasMore": len(replies) > 50}

    @router.post("/courses/{course_id}/community/questions/{question_id}/replies", status_code=201)
    def reply(course_id: CourseId, question_id: int, body: Answer, user=student):
        with course_cursor() as cursor:
            question = require_question(cursor, course_id, question_id, user)
            if question[3] == "support" and not is_admin(user):
                raise HTTPException(403, "Only administrators can answer support questions.")
            cursor.execute(
                """insert into lms.course_question_replies (question_id,user_id,body,from_admin)
                   values (%s,%s::uuid,%s,%s)""", (question_id, user["id"], body.answer, is_admin(user)),
            )
        return {"saved": True}

    @router.put("/courses/{course_id}/community/questions/{question_id}/follow")
    def follow(course_id: CourseId, question_id: int, body: HelpfulVote, user=student):
        with course_cursor() as cursor:
            require_question(cursor, course_id, question_id, user)
            if body.helpful:
                cursor.execute("""insert into lms.course_question_follows(question_id,user_id)
                    values (%s,%s::uuid) on conflict do nothing""", (question_id,user["id"]))
            else:
                cursor.execute("delete from lms.course_question_follows where question_id=%s and user_id=%s::uuid",
                    (question_id,user["id"]))
        return {"following": body.helpful}

    @router.put("/courses/{course_id}/community/questions/{question_id}/vote")
    def vote(course_id: CourseId, question_id: int, body: HelpfulVote, user=student):
        with course_cursor() as cursor:
            require_question(cursor, course_id, question_id, user)
            if body.helpful:
                cursor.execute(
                    """insert into lms.course_question_votes (question_id,user_id) values (%s,%s::uuid)
                       on conflict do nothing""", (question_id, user["id"]),
                )
            else:
                cursor.execute("delete from lms.course_question_votes where question_id=%s and user_id=%s::uuid",
                               (question_id, user["id"]))
            cursor.execute("select count(*) from lms.course_question_votes where question_id=%s", (question_id,))
            total = cursor.fetchone()[0]
        return {"votes": total, "voted": body.helpful}

    @router.put("/courses/{course_id}/community/review")
    def review(course_id: CourseId, body: Review, user=student):
        with course_cursor() as cursor:
            check_access(cursor, course_id, user["id"])
            min_progress = 0
            try:
                cursor.execute("select coalesce((settings->'learning'->>'minReviewProgressPercent')::int, 0) from lms.platform_settings where singleton")
                pref = cursor.fetchone()
                if pref and pref[0]:
                    min_progress = int(pref[0])
            except Exception:
                min_progress = 0
            if min_progress > 0:
                cursor.execute(
                    """with lessons as (
                         select lesson->>'id' as id
                         from lms.courses c
                         cross join lateral jsonb_array_elements(coalesce(c.published, c.draft)->'curriculum') m
                         cross join lateral jsonb_array_elements(m->'lessons') lesson
                         where c.id = %s
                       )
                       select count(*), count(*) filter (where p.done)
                       from lessons l
                       left join lms.lesson_progress p on p.course_id = %s and p.user_id = %s::uuid and p.lesson_id = l.id""",
                    (course_id, course_id, user["id"]),
                )
                total_lessons, done_lessons = cursor.fetchone() or (0, 0)
                pct = (done_lessons * 100.0 / total_lessons) if total_lessons > 0 else 0.0
                if pct < min_progress:
                    raise HTTPException(403, f"Complete at least {min_progress}% of this course before submitting a review.")
            cursor.execute(
                """insert into lms.course_reviews (course_id, user_id, rating, body) values (%s, %s::uuid, %s, %s)
                   on conflict (course_id, user_id) do update
                   set rating=excluded.rating, body=excluded.body, updated_at=now()""",
                (course_id, user["id"], body.rating, body.body),
            )
        invalidate_public_courses()
        return {"saved": True}

    @router.get("/admin/courses/{course_id}/community/questions", dependencies=[admin])
    def list_questions(course_id: CourseId, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            check_access(cursor, course_id)
            cursor.execute(
                """select id, question, answer, created_at from lms.course_questions
                   where course_id = %s order by id desc limit 50""", (course_id,),
            )
            return records(cursor, ("id", "question", "answer", "createdAt"))

    @router.put("/admin/courses/{course_id}/community/questions/{question_id}/resolution", dependencies=[admin])
    def resolve_question(course_id: CourseId, question_id: int, body: HelpfulVote):
        with course_cursor() as cursor:
            cursor.execute(
                """update lms.course_questions set resolved_at = case when %s then now() else null end
                   where course_id=%s and id=%s returning id""",
                (body.helpful, course_id, question_id),
            )
            if cursor.fetchone() is None:
                raise HTTPException(404, "Question not found.")
        return {"resolved": body.helpful}
    @router.put("/admin/courses/{course_id}/community/questions/{question_id}", dependencies=[admin])
    def answer(course_id: CourseId, question_id: int, body: Answer):
        with course_cursor() as cursor:
            cursor.execute(
                "update lms.course_questions set answer = %s, answered_at=now() where course_id = %s and id = %s returning id",
                (body.answer, course_id, question_id),
            )
            if cursor.fetchone() is None:
                raise HTTPException(404, "Question not found.")
        return {"saved": True}

    @router.get("/admin/courses/{course_id}/community/announcements", dependencies=[admin])
    def admin_announcements(course_id: CourseId, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            check_access(cursor, course_id)
            cursor.execute("""select a.id,a.title,a.body,a.created_at,coalesce(nullif(p.name,''),'Course team'),
                (select count(*) from lms.announcement_comments c where c.announcement_id=a.id),
                (select count(*) from lms.announcement_reports r where r.announcement_id=a.id)
                from lms.course_announcements a left join lms.account_profiles p on p.user_id=a.author_id
                where a.course_id=%s order by a.id desc""", (course_id,))
            items = records(cursor, ("id", "title", "body", "createdAt", "author", "commentCount", "reportCount"))
        return {"announcements": items}

    @router.post("/admin/courses/{course_id}/community/announcements", status_code=201, dependencies=[admin])
    def announce(course_id: CourseId, body: Announcement, user=admin):
        with course_cursor() as cursor:
            check_access(cursor, course_id)
            cursor.execute(
                "insert into lms.course_announcements (course_id, title, body, author_id) values (%s, %s, %s, %s::uuid)",
                (course_id, body.title, body.body, user["id"]),
            )
        return {"saved": True}

    @router.put("/admin/courses/{course_id}/community/announcements/{announcement_id}", dependencies=[admin])
    def edit_announcement(course_id: CourseId, announcement_id: int, body: Announcement, user=admin):
        with course_cursor() as cursor:
            check_announcement(cursor, course_id, announcement_id, user)
            cursor.execute("update lms.course_announcements set title=%s,body=%s where course_id=%s and id=%s",
                           (body.title, body.body, course_id, announcement_id))
        return {"saved": True}

    @router.delete("/admin/courses/{course_id}/community/announcements/{announcement_id}", dependencies=[admin])
    def delete_announcement(course_id: CourseId, announcement_id: int, user=admin):
        with course_cursor() as cursor:
            check_announcement(cursor, course_id, announcement_id, user)
            cursor.execute("delete from lms.course_announcements where course_id=%s and id=%s", (course_id, announcement_id))
        return {"deleted": True}

    @router.delete("/admin/courses/{course_id}/community/announcements/{announcement_id}/comments/{comment_id}", dependencies=[admin])
    def delete_announcement_comment(course_id: CourseId, announcement_id: int, comment_id: int, user=admin):
        with course_cursor() as cursor:
            check_announcement(cursor, course_id, announcement_id, user)
            cursor.execute("delete from lms.announcement_comments where announcement_id=%s and id=%s returning id",
                           (announcement_id, comment_id))
            if cursor.fetchone() is None:
                raise HTTPException(404, "Comment not found.")
        return {"deleted": True}

    @router.delete("/admin/courses/{course_id}/community/announcements/{announcement_id}/reports", dependencies=[admin])
    def clear_announcement_reports(course_id: CourseId, announcement_id: int, user=admin):
        with course_cursor() as cursor:
            check_announcement(cursor, course_id, announcement_id, user)
            cursor.execute("delete from lms.announcement_reports where announcement_id=%s", (announcement_id,))
        return {"cleared": True}

    def check_announcement(cursor, course_id, announcement_id, user):
        check_access(cursor, course_id, None if is_admin(user) else user["id"])
        cursor.execute("select 1 from lms.course_announcements where course_id=%s and id=%s",
                       (course_id, announcement_id))
        if cursor.fetchone() is None:
            raise HTTPException(404, "Announcement not found.")

    @router.get("/courses/{course_id}/community/announcements/{announcement_id}/comments")
    def announcement_comments(course_id: CourseId, announcement_id: int, response: Response, user=student,
                              offset: Annotated[int, Query(ge=0, le=100000)] = 0):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            check_announcement(cursor, course_id, announcement_id, user)
            cursor.execute("""select c.id,c.body,c.created_at,coalesce(nullif(p.name,''),'Learner')
                from lms.announcement_comments c left join lms.account_profiles p on p.user_id=c.user_id
                where c.announcement_id=%s order by c.id asc limit 51 offset %s""", (announcement_id, offset))
            comments = records(cursor, ("id", "body", "createdAt", "author"))
        return {"comments": comments[:50], "hasMore": len(comments) > 50}

    @router.post("/courses/{course_id}/community/announcements/{announcement_id}/comments", status_code=201)
    def add_announcement_comment(course_id: CourseId, announcement_id: int, body: AnnouncementComment, user=student):
        with course_cursor() as cursor:
            check_announcement(cursor, course_id, announcement_id, user)
            cursor.execute("insert into lms.announcement_comments (announcement_id,user_id,body) values (%s,%s::uuid,%s)",
                           (announcement_id, user["id"], body.body))
        return {"saved": True}

    @router.post("/courses/{course_id}/community/announcements/{announcement_id}/report")
    def report_announcement(course_id: CourseId, announcement_id: int, user=student):
        with course_cursor() as cursor:
            check_announcement(cursor, course_id, announcement_id, user)
            cursor.execute("""insert into lms.announcement_reports (announcement_id,user_id)
                values (%s,%s::uuid) on conflict do nothing""", (announcement_id, user["id"]))
        return {"saved": True}

    @router.post("/courses/{course_id}/community/announcements/{announcement_id}/comments/{comment_id}/report")
    def report_announcement_comment(course_id: CourseId, announcement_id: int, comment_id: int, user=student):
        with course_cursor() as cursor:
            check_announcement(cursor, course_id, announcement_id, user)
            cursor.execute("select 1 from lms.announcement_comments where id=%s and announcement_id=%s",
                           (comment_id, announcement_id))
            if cursor.fetchone() is None:
                raise HTTPException(404, "Comment not found.")
            cursor.execute("""insert into lms.announcement_comment_reports (comment_id,user_id)
                values (%s,%s::uuid) on conflict do nothing""", (comment_id, user["id"]))
        return {"saved": True}

    app.include_router(router)
