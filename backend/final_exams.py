import json
from datetime import datetime, timedelta, timezone
from random import SystemRandom
from typing import Literal
from uuid import UUID, uuid4

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, Field, StrictInt

FIELDS = """id, course_id, course_title, lesson_title, kind, started_at, deadline,
            state, correct, percent, remaining, questions, answers, pass_mark"""


class ExamUpdate(BaseModel):
    id: UUID
    action: Literal["save", "submit", "cancel"]
    answers: list[StrictInt | None] = Field(default_factory=list, max_length=500)


def exam_rules(lesson, valid_questions):
    assessment = lesson.get("assessment") or {}
    if not isinstance(assessment, dict):
        return None
    questions = valid_questions(lesson)
    bank = assessment.get("questions")
    if not questions or len(questions) != len(bank):
        return None
    rules = {}
    for name, default, maximum in (("count", 0, len(questions)), ("minutes", 0, 300),
                                    ("attempts", 0, 100), ("pass", 70, 100)):
        value = assessment.get(name, default)
        if type(value) is not int or not 0 <= value <= maximum:
            return None
        rules[name] = value
    rules["count"] = rules["count"] or len(questions)
    rules["fullscreen"] = assessment.get("fullscreen") is not False
    rules["instructions"] = assessment.get("instructions") if isinstance(assessment.get("instructions"), str) else ""
    return rules


def attempt_view(row, *, active_details=False):
    attempt, course, course_title, lesson, kind, date, deadline, state, correct, percent, remaining, questions, answers, _ = row
    view = {"id": str(attempt), "course": course, "courseTitle": course_title, "lesson": lesson,
            "type": kind, "date": date, "deadline": deadline, "state": state, "correct": correct,
            "percent": percent, "remaining": remaining, "total": len(questions), "passed": state == "Passed"}
    if active_details and state == "In progress":
        view.update(questions=[{"text": q["text"], "choices": q["choices"]} for q in questions],
                    answers=[answers[index] if index < len(answers) else None for index in range(len(questions))],
                    serverTime=datetime.now(timezone.utc))
    return view


def register_exam_routes(router, student, cursor_factory, valid_questions, record_pass):
    def lock_exam(cursor, user_id, course_id, lesson_id):
        cursor.execute("""select c.published from lms.enrollments e join lms.courses c on c.id=e.course_id
                          where e.user_id=%s::uuid and e.course_id=%s and c.published is not null
                            and (e.expires_at is null or e.expires_at > clock_timestamp())
                          for share of c for update of e""", (user_id, course_id))
        row = cursor.fetchone()
        if not row:
            raise HTTPException(403, "An active enrollment is required for this exam.")
        version = row[0]
        lesson = next((item for module in version["curriculum"] for item in module["lessons"]
                       if item["id"] == lesson_id and item["type"] == "exam"), None)
        if lesson is None:
            raise HTTPException(404, "Exam not found.")
        return version, lesson

    def expire(cursor, user_id):
        cursor.execute("""update lms.assessment_attempts set state='Timed out', finished_at=deadline
                          where user_id=%s::uuid and state='In progress' and deadline <= clock_timestamp()""",
                       (user_id,))

    @router.get("/me/results")
    def results(response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        with cursor_factory() as cursor:
            expire(cursor, user["id"])
            cursor.execute(f"""select {FIELDS} from lms.assessment_attempts where user_id=%s::uuid
                               order by started_at desc, id desc""", (user["id"],))
            return [attempt_view(row) for row in cursor.fetchall()]

    @router.get("/courses/{course_id}/lessons/{lesson_id}/exam")
    @router.post("/courses/{course_id}/lessons/{lesson_id}/exam")
    def open_exam(course_id: str, lesson_id: str, response: Response, request: Request, user=student):
        response.headers["Cache-Control"] = "no-store"
        user_id = user["id"]
        with cursor_factory() as cursor:
            version, lesson = lock_exam(cursor, user_id, course_id, lesson_id)
            expire(cursor, user_id)
            cursor.execute(f"""select {FIELDS} from lms.assessment_attempts
                               where user_id=%s::uuid and course_id=%s and lesson_id=%s and kind='exam'
                               order by started_at desc, id desc""", (user_id, course_id, lesson_id))
            rows = cursor.fetchall()
            latest = rows[0] if rows else None
            rules = exam_rules(lesson, valid_questions)
            if rules is None:
                raise HTTPException(422, "This exam is unavailable.")
            limit = rules["attempts"]
            remaining = max(0, limit - len(rows)) if limit else None
            active = latest and latest[7] == "In progress"
            if request.method == "POST" and not active and remaining != 0:
                questions = SystemRandom().sample(valid_questions(lesson), rules["count"])
                minutes = rules["minutes"]
                deadline = datetime.now(timezone.utc) + timedelta(minutes=minutes) if minutes else None
                remaining = remaining - 1 if remaining is not None else None
                cursor.execute(f"""insert into lms.assessment_attempts
                    (id,user_id,course_id,lesson_id,course_title,lesson_title,kind,deadline,questions,pass_mark,
                     attempt_limit,remaining)
                    values (%s::uuid,%s::uuid,%s,%s,%s,%s,'exam',%s,%s::jsonb,%s,%s,%s) returning {FIELDS}""",
                    (str(uuid4()), user_id, course_id, lesson_id, version["title"], lesson["title"],
                     deadline, json.dumps(questions), rules["pass"], limit, remaining))
                latest = cursor.fetchone()
            return {"attempt": attempt_view(latest, active_details=True) if latest else None, "remaining": remaining}

    @router.put("/courses/{course_id}/lessons/{lesson_id}/exam")
    def update_exam(course_id: str, lesson_id: str, body: ExamUpdate, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        user_id = user["id"]
        with cursor_factory() as cursor:
            version, _ = lock_exam(cursor, user_id, course_id, lesson_id)
            expire(cursor, user_id)
            params = (str(body.id), user_id, course_id, lesson_id)
            cursor.execute(f"""select {FIELDS} from lms.assessment_attempts
                               where id=%s::uuid and user_id=%s::uuid and course_id=%s and lesson_id=%s
                                 and kind='exam' for update""", params)
            row = cursor.fetchone()
            if not row:
                raise HTTPException(404, "Attempt not found.")
            if row[7] != "In progress":
                return attempt_view(row)
            questions, _, pass_mark = row[-3:]
            answers = body.answers
            state, correct, percent = "In progress", None, None
            if body.action != "cancel":
                if len(answers) != len(questions) or any(
                    answer is not None and not 0 <= answer < len(question["choices"])
                    for answer, question in zip(answers, questions)
                ):
                    raise HTTPException(422, "The answers do not match this attempt.")
            if body.action == "submit":
                correct = sum(answer == question["correct"] for answer, question in zip(answers, questions))
                percent = int(correct * 100 / len(questions) + .5)
                state = "Passed" if correct * 100 >= pass_mark * len(questions) else "Failed"
            elif body.action == "cancel":
                state = "Canceled"
            cursor.execute(f"""update lms.assessment_attempts set
                    state=case when deadline <= stamp.at then 'Timed out' else %s end,
                    finished_at=case when deadline <= stamp.at then deadline
                                     when %s::text <> 'In progress' then stamp.at end,
                    answers=case when deadline <= stamp.at or %s::text = 'Canceled' then answers else %s::jsonb end,
                    correct=case when deadline is null or deadline > stamp.at then %s::integer end,
                    percent=case when deadline is null or deadline > stamp.at then %s::integer end
                    from (select clock_timestamp() as at) stamp
                    where id=%s::uuid and user_id=%s::uuid and course_id=%s and lesson_id=%s returning {FIELDS}""",
                (state, state, state, json.dumps(answers), correct, percent, *params))
            result = attempt_view(cursor.fetchone(), active_details=True)
            if result["passed"]:
                record_pass(cursor, version, user_id, course_id, lesson_id)
            return result

