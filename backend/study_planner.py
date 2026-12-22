# [CHANGED] Study plans are student-scoped, date-bounded and updated transactionally.
import json
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from courses import CourseId, course_cursor

logger = logging.getLogger(__name__)
KINDS = {"video": "learn", "article": "learn", "pdf": "learn", "code": "practice",
         "practice": "practice", "quiz": "quiz", "exam": "quiz"}
REVIEW_OFFSETS = (1, 3, 7)


class StudyPreferences(BaseModel):
    days: Annotated[set[Annotated[int, Field(strict=True, ge=0, le=6)]], Field(min_length=1, max_length=7)]
    minutes: Annotated[int, Field(strict=True, ge=10, le=180)]


class SessionUpdate(BaseModel):
    action: Literal["reschedule", "carry", "review"]
    day: date | None = None


def monday(day):
    return day - timedelta(days=day.weekday())


def validate_dates(today, week=None, utc_today=None):
    utc_today = utc_today or datetime.now(timezone.utc).date()
    if abs((today - utc_today).days) > 1:
        raise HTTPException(422, "Your device date is out of range. Check its date and time zone.")
    current = monday(today)
    first, last = current - timedelta(weeks=4), current + timedelta(weeks=8)
    if week is not None and (week.weekday() != 0 or not first <= week <= last):
        raise HTTPException(422, "Choose a Monday from four weeks ago through eight weeks ahead.")
    return current, first, last


def lesson_catalogue(course_id, version):
    lessons = {}
    skipped = 0
    for module in version.get("curriculum", []):
        for lesson in module.get("lessons", []):
            lesson_id = lesson.get("id")
            if not isinstance(lesson_id, str) or not lesson_id.strip():
                skipped += 1
                continue
            lessons[lesson_id] = lesson
    if skipped:
        logger.warning("Study plan skipped %d lessons without a stable ID in course %s", skipped, course_id)
    return lessons, skipped


def load_course(cursor, user_id, course_id):
    cursor.execute(
        """select e.course_id, c.published, e.expires_at is not null and e.expires_at <= now(),
                  (select jsonb_agg(jsonb_build_array(p.lesson_id,(p.completed_at at time zone 'UTC')::date))
                   from lms.lesson_progress p where p.user_id=e.user_id and p.course_id=e.course_id and p.done)
           from lms.enrollments e join lms.courses c on c.id = e.course_id
           where e.user_id = %s::uuid and e.course_id = %s""", (user_id, course_id),
    )
    enrollment = cursor.fetchone()
    if enrollment is None:
        raise HTTPException(403, "You are not enrolled in this course.")
    _, version, expired, progress = enrollment
    if version is None:
        raise HTTPException(404, "This course is no longer published.")
    if expired:
        raise HTTPException(403, "Your enrollment for this course has expired.")
    lessons, skipped = lesson_catalogue(course_id, version)
    return lessons, {lesson_id: date.fromisoformat(completed) if completed else None
                     for lesson_id, completed in progress or []}, skipped


def study_dates(week, today, days):
    return [week + timedelta(days=day) for day in sorted(days) if week + timedelta(days=day) >= today]


def review_due(completed, history):
    stage = len(history) + 1
    if completed is None or stage > len(REVIEW_OFFSETS):
        return None
    due = completed + timedelta(days=REVIEW_OFFSETS[stage - 1])
    if history:
        due = max(due, max(history.values()) + timedelta(days=1))
    return stage, due


def status_for(item, today, completed, history):
    if item["kind"] == "review":
        done = item.get("reviewDone") or item.get("stage") in history.get(item["lessonId"], {})
    else:
        done = item["lessonId"] in completed
    if item.get("carried"):
        return "missed"
    if done:
        return "completed"
    day = date.fromisoformat(item["day"])
    return "missed" if day < today else "today" if day == today else "scheduled"


def compose_week(week, today, days, minutes, lessons, completed, history, reserved=(), existing=(),
                 earlier=()):
    slots = study_dates(week, today, days)
    sessions = [dict(item) for item in existing if item["lessonId"] in lessons]
    blocked = {item["lessonId"] for item in [*sessions, *reserved]
               if item["kind"] != "review" and not item.get("carried")}
    pending = [lesson_id for lesson_id in lessons if lesson_id not in completed and lesson_id not in blocked]
    reviews = {item["lessonId"] for item in [*sessions, *reserved] if item["kind"] == "review"
               and not item.get("carried") and status_for(item, today, completed, history) != "completed"}
    occupied = {date.fromisoformat(item["day"]) for item in [*sessions, *reserved] if not item.get("carried")}
    slots = [day for day in slots if day not in occupied]

    def add(lesson_id, kind, day, duration, **extra):
        suffix = extra.get("stage", extra.get("part", 1))
        sessions.append({"id": f"{kind}:{lesson_id}:{suffix}", "lessonId": lesson_id,
                         "kind": kind, "day": day.isoformat(), "minutes": duration, **extra})

    # [NEW] Put due reviews on available days and spread long lessons over study days.
    for lesson_id in lessons:
        if lesson_id in reviews:
            continue
        review = review_due(completed.get(lesson_id), history.get(lesson_id, {}))
        if not review:
            continue
        stage, due = review
        slot = next((day for day in reversed(slots) if day >= due), None)
        if slot is not None:
            slots.remove(slot)
            add(lesson_id, "review", slot, min(10, minutes), stage=stage, due=due.isoformat())
            break
    for lesson_id in pending:
        if not slots:
            break
        lesson = lessons[lesson_id]
        previous = [item for item in earlier if item["lessonId"] == lesson_id
                    and not item.get("carried") and item.get("parts", 1) > 1]
        latest = max(previous, key=lambda item: item["part"], default=None)
        total = lesson.get("minutes") or minutes
        part = 1
        block_size = minutes
        if latest and latest["part"] < latest["parts"]:
            part = latest["part"] + 1
            total = latest["lessonMinutes"]
            block_size = latest["minutes"]
        parts = (total + block_size - 1) // block_size
        while slots and part <= parts:
            add(lesson_id, KINDS.get(lesson.get("type"), "learn"), slots.pop(0),
                min(block_size, total - (part - 1) * block_size), part=part, parts=parts, lessonMinutes=total)
            part += 1
    return sessions


def get_settings(cursor, key, lock=False):
    cursor.execute("select days, minutes from lms.study_preferences where user_id = %s::uuid and course_id = %s"
                   + (" for update" if lock else ""), key)
    return cursor.fetchone()


def get_history(cursor, key):
    cursor.execute("""select lesson_id, stage, reviewed_on from lms.study_review_history
                      where user_id = %s::uuid and course_id = %s""", key)
    history = {}
    for lesson_id, stage, reviewed in cursor.fetchall():
        history.setdefault(lesson_id, {})[stage] = reviewed
    return history


def get_weeks(cursor, key, week, today):
    cursor.execute("""select week, sessions from lms.study_weeks where user_id = %s::uuid and course_id = %s
                      and (week = %s or week >= %s)""", (*key, week, monday(today) - timedelta(weeks=4)))
    return dict(cursor.fetchall())


def save_week(cursor, key, week, sessions):
    cursor.execute("""insert into lms.study_weeks (user_id, course_id, week, sessions)
                      values (%s::uuid, %s, %s, %s::jsonb)
                      on conflict (user_id, course_id, week) do update set sessions = excluded.sessions""",
                   (*key, week, json.dumps(sessions)))


def distribute(groups, items):
    for item in items:
        day = date.fromisoformat(item["day"])
        groups.setdefault(monday(day), []).append(item)
    return groups


def build_week(week, today, settings, lessons, completed, history, weeks):
    if not settings or week < monday(today):
        return weeks.get(week, [])
    days, minutes = settings
    existing = weeks.get(week, [])
    reserved = [item for other_week, items in weeks.items() if other_week != week and other_week >= monday(today)
                for item in items if item["lessonId"] in lessons]
    earlier = [item for other_week, items in weeks.items() if other_week < week for item in items]
    continuing = {item["lessonId"] for item in earlier if item.get("part", 1) < item.get("parts", 1)}
    # Allow a lesson to continue across weeks only as its next numbered part.
    reserved = [item for item in reserved if item["lessonId"] not in continuing
                or monday(date.fromisoformat(item["day"])) > week or item["kind"] == "review"]
    # Refill deleted slots, but retain the original plan after ordinary completion.
    if existing and all(item["lessonId"] in lessons for item in existing):
        return existing
    return compose_week(week, today, days, minutes, lessons, completed, history, reserved, existing, earlier)


def serialize(week, today, bounds, settings, lessons, completed, history, sessions, skipped, next_day=None):
    visible = [{**item, "id": str(item["id"]), "title": lessons[item["lessonId"]]["title"],
                "status": status_for(item, today, completed, history)}
               for item in sessions if item["lessonId"] in lessons and monday(date.fromisoformat(item["day"])) == week]
    for item in visible:
        if item["kind"] == "review":
            item["prompt"] = f'Explain {item["title"]} from memory, then open the lesson and check your answer.'
    visible.sort(key=lambda item: (item["day"], item["title"], item.get("part", 1)))
    reason = None
    if not visible:
        if not lessons:
            reason = "no_lessons"
        elif week < bounds[0]:
            reason = "past_week"
        elif all(lesson_id in completed for lesson_id in lessons):
            reason = "course_complete"
        else:
            reason = "no_study_days_left"
    return {"preferences": {"days": settings[0], "minutes": settings[1]} if settings else None,
            "sessions": visible, "reason": reason, "nextDate": next_day, "skippedLessons": skipped,
            "today": today, "currentWeek": bounds[0], "firstWeek": bounds[1], "lastWeek": bounds[2]}


def register_study_planner(app, current_user):
    router = APIRouter(prefix="/api/v1/me/study-plans", tags=["Study planner"])
    student = Depends(current_user)

    def validate(response, today, week=None):
        response.headers["Cache-Control"] = "no-store"
        return validate_dates(today, week)

    # [NEW] Dashboard summary uses saved upcoming study sessions only.
    @router.get("/next")
    def next_task(today: date, response: Response, user=student):
        validate(response, today)
        with course_cursor() as cursor:
            cursor.execute(
                """select task->>'day', task->>'lessonId', c.published, w.course_id
                   from lms.study_weeks w join lms.enrollments e using (user_id, course_id)
                   join lms.courses c on c.id = w.course_id
                   cross join lateral jsonb_array_elements(w.sessions) task
                   left join lms.lesson_progress p on p.user_id=w.user_id and p.course_id=w.course_id
                       and p.lesson_id=task->>'lessonId'
                   left join lms.study_review_history h on h.user_id=w.user_id and h.course_id=w.course_id
                       and h.lesson_id=task->>'lessonId' and h.stage=(task->>'stage')::smallint
                   where w.user_id=%s::uuid and w.week >= %s and task->>'day' >= %s and c.published is not null
                       and (e.expires_at is null or e.expires_at > now())
                       and not coalesce((task->>'carried')::boolean, false)
                       and case when task->>'kind' = 'review' then h.stage is null
                           and not coalesce((task->>'reviewDone')::boolean, false) else not coalesce(p.done,false) end
                   order by task->>'day', w.course_id""", (user["id"], monday(today), today.isoformat()),
            )
            for day, lesson_id, version, course_id in cursor.fetchall():
                lessons, _ = lesson_catalogue(course_id, version)
                if lesson_id in lessons:
                    return {"title": lessons[lesson_id]["title"], "day": day, "courseId": course_id}
        return None

    @router.put("/{course_id}/preferences")
    def preferences(course_id: CourseId, body: StudyPreferences, week: date, today: date,
                    response: Response, user=student):
        bounds = validate(response, today, week)
        key = (user["id"], course_id)
        with course_cursor() as cursor:
            _, completed, _ = load_course(cursor, *key)
            cursor.execute("""insert into lms.study_preferences (user_id, course_id, days, minutes)
                              values (%s::uuid, %s, %s::jsonb, %s)
                              on conflict (user_id, course_id) do update
                              set days = excluded.days, minutes = excluded.minutes""",
                           (*key, json.dumps(sorted(body.days)), body.minutes))
            history = get_history(cursor, key)
            for scheduled_week, items in get_weeks(cursor, key, bounds[0], today).items():
                if scheduled_week < bounds[0]:
                    continue
                available = study_dates(scheduled_week, today, body.days)
                if not available:
                    continue
                usage = {day.isoformat(): 0 for day in available}
                open_items = []
                for item in items:
                    state = status_for(item, today, completed, history)
                    if state in ("today", "scheduled"):
                        open_items.append(item)
                    elif state == "completed" and item["day"] in usage:
                        usage[item["day"]] += item["minutes"]
                changed = False
                for item in sorted(open_items, key=lambda entry: entry["day"]):
                    eligible = [day for day in usage if day >= item.get("due", today.isoformat())
                                and usage[day] + item["minutes"] <= body.minutes]
                    if eligible:
                        day = item["day"] if item["day"] in eligible else eligible[0]
                        changed |= item["day"] != day
                        item["day"] = day
                        usage[day] += item["minutes"]
                    elif item["day"] in usage:
                        usage[item["day"]] += item["minutes"]
                if changed:
                    save_week(cursor, key, scheduled_week, items)
        return {"saved": True}

    def week_result(course_id, week, today, response, user, persist):
        bounds = validate(response, today, week)
        if persist and week != bounds[0]:
            raise HTTPException(422, "Only the current week can be saved without changing a session.")
        key = (user["id"], course_id)
        with course_cursor() as cursor:
            lessons, completed, skipped = load_course(cursor, *key)
            settings = get_settings(cursor, key, lock=persist)
            cursor.execute("""select
                (select jsonb_agg(jsonb_build_array(lesson_id,stage,reviewed_on))
                 from lms.study_review_history where user_id=%s::uuid and course_id=%s),
                (select jsonb_agg(jsonb_build_array(week,sessions))
                 from lms.study_weeks where user_id=%s::uuid and course_id=%s
                   and (week=%s or week >= %s))""",
                (*key, *key, week, monday(today) - timedelta(weeks=4)))
            history_rows, week_rows = cursor.fetchone()
            history = {}
            for lesson_id, stage, reviewed in history_rows or []:
                history.setdefault(lesson_id, {})[stage] = date.fromisoformat(reviewed)
            weeks = {date.fromisoformat(saved_week): items for saved_week, items in week_rows or []}
            sessions = build_week(week, today, settings, lessons, completed, history, weeks)
            if persist and settings and sessions != weeks.get(week, []):
                for destination, items in distribute({week: []}, sessions).items():
                    if destination != week:
                        items = [*weeks.get(destination, []), *items]
                    save_week(cursor, key, destination, items)
            next_day = None
            if settings and not any(item["lessonId"] in lessons for item in sessions):
                upcoming_week = max(week + timedelta(weeks=1), bounds[0])
                while upcoming_week <= bounds[2]:
                    upcoming = build_week(upcoming_week, today, settings, lessons, completed, history, weeks)
                    candidates = [item["day"] for item in upcoming if item["lessonId"] in lessons
                                  and status_for(item, today, completed, history) in ("today", "scheduled")]
                    if candidates:
                        next_day = min(candidates)
                        break
                    upcoming_week += timedelta(weeks=1)
            return serialize(week, today, bounds, settings, lessons, completed, history, sessions, skipped, next_day)

    @router.get("/{course_id}/{week}")
    def open_week(course_id: CourseId, week: date, today: date, response: Response, user=student):
        return week_result(course_id, week, today, response, user, False)

    @router.put("/{course_id}/{week}")
    def ensure_week(course_id: CourseId, week: date, today: date, response: Response, user=student):
        return week_result(course_id, week, today, response, user, True)

    @router.patch("/{course_id}/{week}/{session_id}")
    def update_session(course_id: CourseId, week: date, session_id: str, body: SessionUpdate, today: date,
                       response: Response, user=student):
        bounds = validate(response, today, week)
        key = (user["id"], course_id)
        with course_cursor() as cursor:
            lessons, completed, _ = load_course(cursor, *key)
            settings = get_settings(cursor, key, lock=True)
            if not settings:
                raise HTTPException(409, "Save your study schedule first.")
            history = get_history(cursor, key)
            weeks = get_weeks(cursor, key, week, today)
            sessions = build_week(week, today, settings, lessons, completed, history, weeks)
            item = next((entry for entry in sessions if str(entry["id"]) == session_id
                         and monday(date.fromisoformat(entry["day"])) == week), None)
            if item is None or item["lessonId"] not in lessons:
                raise HTTPException(404, "Study session unavailable.")
            if item.get("carried") or status_for(item, today, completed, history) == "completed":
                raise HTTPException(409, "This session has already been completed or moved.")
            if body.action == "review":
                mark_review(cursor, key, item, completed, history, today)
            else:
                move_session(item, body, week, today, bounds[2], settings, sessions, weeks)
            for destination, items in distribute({week: []}, sessions).items():
                if destination != week:
                    items = [*weeks.get(destination, []), *items]
                save_week(cursor, key, destination, items)
        return {"saved": True, "day": item.get("movedTo", item["day"])}

    app.include_router(router)


def mark_review(cursor, key, item, completed, history, today):
    lesson_id = item["lessonId"]
    due = review_due(completed.get(lesson_id), history.get(lesson_id, {}))
    if item["kind"] != "review" or not due or today < max(due[1], date.fromisoformat(item["day"])):
        raise HTTPException(422, "This review is not due yet.")
    cursor.execute("""insert into lms.study_review_history (user_id, course_id, lesson_id, stage, reviewed_on)
                      values (%s::uuid, %s, %s, %s, %s) on conflict do nothing""", (*key, lesson_id, due[0], today))
    item["reviewDone"] = True


def move_session(item, body, week, today, final_week, settings, sessions, weeks):
    days, budget = settings
    all_items = [*sessions, *(other for other_week, rows in weeks.items() if other_week != week for other in rows)]
    old_day = date.fromisoformat(item["day"])

    def available(day):
        return sum(other["minutes"] for other in all_items if other is not item and not other.get("carried")
                   and other["day"] == day.isoformat()) + item["minutes"] <= budget

    due = date.fromisoformat(item["due"]) if item.get("due") else today
    if body.action == "reschedule":
        day = body.day
        if day is None or not max(today, week, due) <= day <= week + timedelta(days=6):
            raise HTTPException(422, "Choose today or a later eligible day in this week.")
        if not available(day):
            raise HTTPException(422, "This day would exceed your study minutes. Pick another day.")
        item["day"] = day.isoformat()
        return
    if old_day >= today:
        raise HTTPException(422, "Only missed sessions can move to the next study day.")
    existing = next((other for other in all_items if other is not item and not other.get("carried")
                     and other["lessonId"] == item["lessonId"] and other["kind"] == item["kind"]
                     and other.get("part", 1) == item.get("part", 1)
                     and other.get("stage") == item.get("stage")
                     and other["day"] >= today.isoformat()), None)
    if existing:
        item["carried"] = True
        item["movedTo"] = existing["day"]
        return
    day = max(today, due)
    while day <= final_week + timedelta(days=6):
        if day.weekday() in days and available(day):
            item["carried"] = True
            item["movedTo"] = day.isoformat()
            sessions.append({**item, "id": f'{item["id"]}:{day.isoformat()}', "day": day.isoformat(),
                             "carried": False, "movedTo": None})
            return
        day += timedelta(days=1)
    raise HTTPException(422, "No study day has room within the available weeks.")
