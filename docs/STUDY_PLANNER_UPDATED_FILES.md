# Study Plan updated files

Each section contains the complete file. The retired study-planner.js and study-planner.css were removed. The weekly planner stylesheet and migration 004 were kept as written.

## D:\Atoms projects\lms-html\backend\study_planner.py

````python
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
        """select e.course_id, c.published, e.expires_at is not null and e.expires_at <= now()
           from lms.enrollments e join lms.courses c on c.id = e.course_id
           where e.user_id = %s::uuid and e.course_id = %s""", (user_id, course_id),
    )
    enrollment = cursor.fetchone()
    if enrollment is None:
        raise HTTPException(403, "You are not enrolled in this course.")
    _, version, expired = enrollment
    if version is None:
        raise HTTPException(404, "This course is no longer published.")
    if expired:
        raise HTTPException(403, "Your enrollment for this course has expired.")
    lessons, skipped = lesson_catalogue(course_id, version)
    cursor.execute(
        """select lesson_id, (completed_at at time zone 'UTC')::date from lms.lesson_progress
           where user_id = %s::uuid and course_id = %s and done""", (user_id, course_id),
    )
    return lessons, dict(cursor.fetchall()), skipped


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
            history = get_history(cursor, key)
            weeks = get_weeks(cursor, key, week, today)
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
````

## D:\Atoms projects\lms-html\backend\migrations\005_study_planner_integrity.sql

````sql
-- [NEW] Record completion transitions for every existing lesson-progress writer.
begin;
alter table lms.lesson_progress add column if not exists completed_at timestamptz;
update lms.lesson_progress set completed_at = now() where done and completed_at is null;

create or replace function lms.stamp_lesson_completion() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
    if not new.done then
        new.completed_at := null;
    elsif tg_op = 'INSERT' then
        new.completed_at := now();
    elsif not old.done then
        new.completed_at := now();
    else
        new.completed_at := old.completed_at;
    end if;
    return new;
end;
$$;
revoke all on function lms.stamp_lesson_completion() from public, anon, authenticated, service_role;
drop trigger if exists stamp_lesson_completion on lms.lesson_progress;
create trigger stamp_lesson_completion before insert or update of done on lms.lesson_progress
for each row execute function lms.stamp_lesson_completion();

-- [NEW] Migration 004 already provides the unique week key and the minutes check.
alter table lms.study_preferences add constraint study_preferences_valid_days check (
    jsonb_typeof(days) = 'array'
    and jsonb_array_length(days) between 1 and 7
    and days <@ '[0,1,2,3,4,5,6]'::jsonb
);

create table lms.study_review_history (
    user_id uuid not null,
    course_id text not null,
    lesson_id text not null,
    stage smallint not null check (stage between 1 and 3),
    reviewed_on date not null,
    primary key (user_id, course_id, lesson_id, stage),
    foreign key (user_id, course_id) references lms.study_preferences on delete cascade
);
-- [NEW] Carry forward completed reviews from the original planner.
insert into lms.study_review_history (user_id, course_id, lesson_id, stage, reviewed_on)
select w.user_id, w.course_id, session->>'lessonId', 1, min((session->>'day')::date)
from lms.study_weeks w
cross join lateral jsonb_array_elements(w.sessions) session
where session->>'kind' = 'review' and session->'reviewDone' = 'true'::jsonb
group by w.user_id, w.course_id, session->>'lessonId'
on conflict do nothing;
alter table lms.study_review_history enable row level security;
revoke all on lms.study_review_history from public, anon, authenticated, service_role;
commit;
````

## D:\Atoms projects\lms-html\backend\tests\test_study_planner.py

````python
# [NEW] Study planner rules and route contracts.
from contextlib import contextmanager
from datetime import date, timedelta

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

import study_planner as planner

TODAY = date(2026, 3, 2)
WEEK = TODAY
COURSE = "/api/v1/me/study-plans/python"
QUERY = "?today=2026-03-02"
WEEK_PATH = COURSE + "/2026-03-02"
PREFS = COURSE + "/preferences" + QUERY + "&week=2026-03-02"


def lesson(kind="article", minutes=20, lesson_id="loops"):
    return {"id": lesson_id, "type": kind, "minutes": minutes, "title": "Python Loops"}


def part(lesson_id="loops", day="2026-03-02"):
    return {"id": "learn:" + lesson_id + ":1", "lessonId": lesson_id,
            "kind": "learn", "day": day, "minutes": 20}


@pytest.mark.parametrize("kind,expected", list(planner.KINDS.items()))
def test_lesson_kinds_one_study_day(kind, expected):
    items = planner.compose_week(WEEK, TODAY, [2], 30, {"loops": lesson(kind)}, {}, {})
    assert [(item["kind"], item["day"]) for item in items] == [(expected, "2026-03-04")]


def test_missing_id_is_reported(caplog):
    lessons, count = planner.lesson_catalogue("python", {"curriculum": [{"lessons": [lesson(), {"title": "Old lesson"}]}]})
    assert list(lessons) == ["loops"] and count == 1 and "without a stable ID" in caplog.text


def test_review_spacing_and_no_lessons_left():
    assert not planner.compose_week(WEEK, TODAY, [0], 30, {"loops": lesson()}, {"loops": TODAY}, {})
    for history, offset in (({}, 1), ({1: TODAY + timedelta(days=1)}, 3),
                            ({1: TODAY + timedelta(days=1), 2: TODAY + timedelta(days=3)}, 7)):
        assert planner.review_due(TODAY, history) == (len(history) + 1, TODAY + timedelta(days=offset))
    assert planner.review_due(TODAY, {1: TODAY, 2: TODAY, 3: TODAY}) is None
    assert planner.compose_week(WEEK, TODAY, [0], 30, {}, {}, {}) == []


def test_long_lesson_uses_real_duration_across_weeks():
    lessons = {"loops": lesson(minutes=60)}
    first = planner.compose_week(WEEK, TODAY, [0, 2], 25, lessons, {}, {})
    following = planner.compose_week(WEEK + timedelta(days=7), TODAY, [0, 2], 25, lessons, {}, {}, earlier=first)
    assert [(p["part"], p["parts"], p["minutes"], p["lessonMinutes"]) for p in first+following] == [
        (1, 3, 25, 60), (2, 3, 25, 60), (3, 3, 10, 60)]
    assert [p["day"] for p in first+following] == ["2026-03-02","2026-03-04","2026-03-09"]


def test_deleted_lesson_refilled_and_renamed_title_refreshed():
    lessons = {"loops": {**lesson(), "title": "Loops revised"}}
    items = planner.build_week(WEEK, TODAY, ([0], 30), lessons, {}, {}, {WEEK: [part("removed")]})
    result = planner.serialize(WEEK, TODAY, (WEEK,WEEK,WEEK), ([0],30), lessons, {}, {}, items, 0)
    assert [(item["lessonId"], item["title"]) for item in result["sessions"]] == [("loops","Loops revised")]


def test_out_of_order_weeks_reserve_future_lessons():
    lessons = {"loops": lesson(), "next": lesson(lesson_id="next")}
    future = {WEEK + timedelta(days=7): [part(day="2026-03-09")]}
    result = planner.build_week(WEEK, TODAY, ([0], 30), lessons, {}, {}, future)
    assert [item["lessonId"] for item in result] == ["next"]


def test_date_window_across_timezone_and_dst_week():
    utc = date(2026, 3, 8)
    local = date(2026, 3, 9)
    current, first, last = planner.validate_dates(local, local, utc)
    assert current == local and (first,last) == (date(2026,2,9),date(2026,5,4))
    for invalid in (local - timedelta(weeks=5), local + timedelta(weeks=9), local + timedelta(days=1)):
        with pytest.raises(HTTPException):
            planner.validate_dates(local, invalid, utc)
    with pytest.raises(HTTPException):
        planner.validate_dates(local + timedelta(days=1), local, utc)


@pytest.fixture
def api(monkeypatch):
    version = {"curriculum": [{"lessons": [lesson(), lesson(lesson_id="next")]}]}
    data = {"settings": ([0,2,4],25), "weeks": {}, "history": [], "done": [], "writes": 0,
            "enrollment": ("python",version,False), "next": []}

    class Cursor:
        def execute(self, sql, args):
            import json
            self.result = []
            if "select e.course_id" in sql:
                self.result = [data["enrollment"]] if args[0] == "owner" and data["enrollment"] else []
            elif "select lesson_id, (completed_at" in sql:
                self.result = data["done"]
            elif "select days, minutes" in sql:
                self.result = [data["settings"]] if data["settings"] else []
            elif "select lesson_id, stage" in sql:
                self.result = data["history"]
            elif "select week, sessions" in sql:
                self.result = list(data["weeks"].items())
            elif "select task->>" in sql:
                self.result = data["next"]
            elif "insert into lms.study_weeks" in sql:
                data["writes"] += 1
                data["weeks"][args[2]] = json.loads(args[3])
            elif "insert into lms.study_preferences" in sql:
                data["settings"] = (json.loads(args[2]),args[3])
            elif "insert into lms.study_review_history" in sql:
                data["history"].append(args[2:])
            else:
                pytest.fail(sql)

        def fetchone(self):
            return self.result[0] if self.result else None

        def fetchall(self):
            return self.result

    @contextmanager
    def cursor():
        yield Cursor()

    def actor(x_actor: str = Header(default="")):
        if not x_actor:
            raise HTTPException(401)
        return {"id": x_actor}

    validate = planner.validate_dates
    monkeypatch.setattr(planner, "validate_dates", lambda today, week=None: validate(today, week, TODAY))
    monkeypatch.setattr(planner, "course_cursor", cursor)
    app = FastAPI()
    planner.register_study_planner(app, actor)
    return TestClient(app, headers={"X-Actor":"owner"}), data


def test_get_current_and_future_are_read_only_put_is_idempotent(api):
    client,data = api
    assert client.get(WEEK_PATH+QUERY).status_code == 200
    assert client.get(COURSE+"/2026-03-09"+QUERY).status_code == 200
    assert data["writes"] == 0
    for _ in range(2):
        assert client.put(WEEK_PATH+QUERY).status_code == 200
    assert data["writes"] == 1
    assert client.put(COURSE+"/2026-03-09"+QUERY).status_code == 422


def test_preferences_validation_and_next_task(api):
    client,data = api
    assert client.put(PREFS,json={"days":[1,4],"minutes":30}).status_code == 200
    assert data["settings"] == ([1,4],30)
    assert client.put(PREFS,json={"days":[7],"minutes":30}).status_code == 422
    assert client.put(PREFS.replace("today=2026-03-02","today=2020-03-02"),
                      json={"days":[1],"minutes":30}).status_code == 422
    data["next"] = [("2026-03-02","loops",data["enrollment"][1],"python")]
    assert client.get("/api/v1/me/study-plans/next"+QUERY).json()["title"] == "Python Loops"


def test_expired_unpublished_other_account_and_signed_out(api):
    client,data = api
    enrollment = data["enrollment"]
    for row, status, message in ((("python",enrollment[1],True),403,"expired"),
                                 (("python",None,False),404,"published"), (None,403,"not enrolled")):
        data["enrollment"] = row
        result = client.get(WEEK_PATH+QUERY)
        assert result.status_code == status and message in result.json()["detail"]
    data["enrollment"] = enrollment
    assert client.get(WEEK_PATH+QUERY,headers={"X-Actor":"other"}).status_code == 403
    assert client.patch(WEEK_PATH+"/private"+QUERY,headers={"X-Actor":"other"},
                        json={"action":"carry"}).status_code == 403
    assert client.get(WEEK_PATH+QUERY,headers={"X-Actor":""}).status_code == 401
    assert client.patch(WEEK_PATH+"/private"+QUERY,headers={"X-Actor":""},
                        json={"action":"carry"}).status_code == 401


def test_carry_missed_reschedule_limits_and_server_status(api):
    client,data = api
    previous = WEEK - timedelta(days=7)
    data["weeks"][previous] = [part(day="2026-02-27")]
    data["weeks"][WEEK] = [part("next",day="2026-03-02")]
    old_path = COURSE + "/2026-02-23/learn:loops:1" + QUERY
    assert client.patch(old_path,json={"action":"reschedule","day":"2026-02-28"}).status_code == 422
    response = client.patch(old_path,json={"action":"carry"})
    assert response.status_code == 200 and response.json()["day"] == "2026-03-04"
    assert client.patch(old_path,json={"action":"carry"}).status_code == 409
    view = client.get(WEEK_PATH+QUERY).json()["sessions"]
    assert [item["status"] for item in view] == ["today","scheduled"]
    path = WEEK_PATH + "/" + view[1]["id"] + QUERY
    assert client.patch(path,json={"action":"reschedule","day":"2026-03-02"}).status_code == 422
    assert client.patch(path,json={"action":"reschedule","day":"2026-03-06"}).status_code == 200


def test_review_completion_persists_history(api):
    client,data = api
    data["done"] = [("loops", TODAY - timedelta(days=3))]
    data["weeks"][WEEK] = [{**part(), "kind":"review", "stage":1, "due":"2026-02-28"}]
    assert client.patch(WEEK_PATH+"/learn:loops:1"+QUERY,json={"action":"review"}).status_code == 200
    assert data["history"] == [("loops",1,TODAY)]
    result = client.get(WEEK_PATH+QUERY).json()["sessions"][0]
    assert result["status"] == "completed" and "Explain Python Loops" in result["prompt"]


@pytest.mark.parametrize("selected,lessons,done,expected", [
    (WEEK,{},{},"no_lessons"),
    (WEEK-timedelta(days=7),{"loops":lesson()},{},"past_week"),
    (WEEK,{"loops":lesson()},{"loops":TODAY},"course_complete"),
    (WEEK,{"loops":lesson()},{},"no_study_days_left"),
])
def test_empty_week_reasons(selected,lessons,done,expected):
    result = planner.serialize(selected, TODAY, (WEEK,WEEK,WEEK), ([0],25), lessons, done, {}, [], 0)
    assert result["reason"] == expected
````

## D:\Atoms projects\lms-html\frontend\student\html\study-planner.html

````html
<!doctype html>
<html lang="en" data-session-pending data-requires-student>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Study Plan | AOTMS</title>
  <link rel="icon" href="../../shared/assets/logo-icon.png">
  <link rel="stylesheet" href="../css/session-loading.css?v=1">
  <script src="../../shared/js/theme-init.js"></script>
  <link rel="stylesheet" href="../../shared/css/common.css">
  <link rel="stylesheet" href="../../shared/css/dashboard.css?v=restored-layout-1">
  <link rel="stylesheet" href="../css/weekly-study-plan.css?v=1">
  <script src="../../shared/js/theme-toggle.js" defer></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=study-plan-2" defer></script>
  <script src="../js/dashboard.js?v=restored-layout-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../js/dashboard-search.js?v=study-plan-2" defer></script>
  <script src="../js/navigation.js" defer></script>
  <script src="../js/weekly-study-plan.js?v=integrity-1" defer></script>
</head>
<body class="dashboard-body">
  <section class="student-session-loading" aria-labelledby="sessionLoadingTitle">
    <h1 id="sessionLoadingTitle">Opening your learning space</h1>
    <p role="status">Checking your session…</p>
    <div class="student-session-skeleton" aria-hidden="true"></div>
  </section>
  <a class="skip-link" href="#view">Skip to study plan</a>
  <div class="student-shell" id="studentShell">
    <div data-student-navigation="sidebar" data-current="study-planner.html"></div>
    <div class="student-main">
      <div data-student-navigation="topbar" data-current="study-planner.html" data-title="Study Plan"></div>
      <main class="dashboard-content weekly-plan" id="view">
        <header class="plan-header">
          <div><h1>Study Plan</h1><p>Make time for your next lesson, practice, and review.</p></div>
          <label id="planCourseField" hidden>Course <select id="planCourse"></select></label>
        </header>
        <p id="planStatus" role="status">Loading your study plan…</p>
        <a id="planBrowse" href="courses.html" class="text-link" hidden>Browse courses →</a>
        <button id="planRetry" class="btn btn-outline" type="button" hidden>Try again</button>
        <form id="planSettings" class="panel plan-settings" hidden>
          <h2>Set your study schedule</h2>
          <fieldset><legend>Which days can you study?</legend><div id="planDays"></div></fieldset>
          <label for="planMinutes">Minutes per study day</label>
          <input id="planMinutes" type="number" min="10" max="180" value="25" required>
          <div class="plan-actions"><button class="btn btn-primary" type="submit">Save schedule</button>
          <button class="btn btn-outline" id="planCancel" type="button">Cancel</button></div>
        </form>
        <div id="planContent" hidden>
          <section class="plan-today panel" aria-labelledby="planNextHeading">
            <div><p class="plan-kicker">UP NEXT</p><h2 id="planNextHeading">Today’s next task</h2><div id="planNext"></div></div>
            <button id="planEdit" class="btn btn-outline" type="button">Edit study schedule</button>
          </section>
          <div class="plan-columns">
            <section class="panel plan-week" aria-labelledby="planWeekHeading">
              <header class="plan-week-heading"><div><!-- [CHANGED] Focus target for week navigation. --><h2 id="planWeekHeading" tabindex="-1">This week</h2><p id="planWeekDates"></p></div>
                <div class="plan-actions"><button id="planPrevious" type="button" aria-label="Previous week">←</button><!-- [NEW] Return to the current week. --><button id="planCurrent" type="button">This week</button><button id="planFollowing" type="button" aria-label="Next week">→</button></div>
              </header>
              <p id="planProgress"></p>
              <ul id="planSessions" class="plan-sessions"></ul>
            </section>
            <section class="panel plan-review" aria-labelledby="planReviewHeading">
              <p class="plan-kicker">RETRIEVAL PRACTICE</p><h2 id="planReviewHeading">Review next</h2>
              <div id="planReview"></div>
            </section>
          </div>
        </div>
        <dialog id="planMove" class="plan-dialog">
          <form id="planMoveForm"><h2>Reschedule session</h2><label for="planMoveDate">New day</label><input type="date" id="planMoveDate" required>
            <div class="plan-actions"><button class="btn btn-primary">Save</button><button id="planMoveCancel" class="btn btn-outline" type="button">Cancel</button></div>
            <p id="planMoveStatus" role="status"></p>
          </form>
        </dialog>
      </main>
    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
  <script src="../../shared/js/course-api.js?v=restored-layout-1"></script>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\js\weekly-study-plan.js

````javascript
(() => {
  const get = id => document.getElementById(id);
  const status = get('planStatus');
  const settings = get('planSettings');
  const content = get('planContent');
  const courseSelect = get('planCourse');
  const move = get('planMove');
  const today = new Date();
  const offsetDate = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const monday = offsetDate(today, -((today.getDay() + 6) % 7));
  const iso = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
  const dateLabel = value => new Date(value + 'T12:00:00').toLocaleDateString(undefined,
    { weekday: 'short', month: 'short', day: 'numeric' });
  const defaultDays = [0, 2, 4];
  let week = monday;
  let plan;
  let moving;
  let loading = 0;
  // [NEW] Serialize writes across every action in this view.
  let saving = false;
  const dateQuery = () => '?today=' + iso(new Date());
  const asDate = value => new Date(value + 'T12:00:00');
  const signIn = error => {
    if (error.status === 401) {
      location.replace('login.html');
      return true;
    }
    return false;
  };

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function endpoint() {
    return 'me/study-plans/' + encodeURIComponent(courseSelect.value);
  }

  for (let index = 0; index < 7; index++) {
    const label = node('label');
    const field = node('input');
    field.type = 'checkbox';
    field.name = 'study-day';
    field.value = index;
    label.append(field, offsetDate(monday, index).toLocaleDateString(undefined, { weekday: 'short' }));
    get('planDays').append(label);
  }

  function showSettings() {
    const preference = plan.preferences;
    for (const field of settings.querySelectorAll('input[type="checkbox"]')) {
      field.checked = (preference?.days || defaultDays).includes(Number(field.value));
    }
    get('planMinutes').value = preference?.minutes || 25;
    get('planCancel').hidden = !preference;
    settings.hidden = false;
    settings.querySelector('input').focus();
  }

  function action(label, listener) {
    const button = node('button', label, 'btn btn-outline');
    button.type = 'button';
    button.addEventListener('click', listener);
    return button;
  }

  // [CHANGED] Render server statuses and provide lesson-specific action names.
  function lessonAction(label, item, listener) {
    const button = action(label, listener);
    button.setAttribute('aria-label', label + ' — ' + item.title);
    return button;
  }

  function sessionActions(item) {
    const actions = node('div', '', 'plan-actions');
    const labels = {learn: 'Start lesson', practice: 'Open exercise', quiz: 'Open quiz', review: 'Open lesson'};
    const label = labels[item.kind];
    const launch = node('a', label, 'btn btn-primary');
    launch.setAttribute('aria-label', label + ' — ' + item.title);
    launch.href = 'learning.html?course=' + encodeURIComponent(courseSelect.value) +
      '&lessonId=' + encodeURIComponent(item.lessonId);
    actions.append(launch);
    if (item.status !== 'completed' && !item.carried && iso(offsetDate(week, 6)) >= plan.today) {
      actions.append(lessonAction('Reschedule', item, event => {
        moving = { item, opener: event.currentTarget };
        const field = get('planMoveDate');
        field.min = [iso(week), plan.today, item.due || plan.today].sort().at(-1);
        field.max = iso(offsetDate(week, 6));
        field.value = item.day < field.min ? field.min : item.day;
        get('planMoveStatus').textContent = '';
        move.showModal();
        field.focus();
      }));
    }
    if (item.status === 'missed' && !item.carried) {
      actions.append(lessonAction('Move to next study day', item, event => {
        changeSession(item, { action: 'carry' }, 'Session moved.', event.currentTarget);
      }));
    }
    return actions;
  }

  function render() {
    const sessions = plan.sessions;
    const pending = sessions.filter(item => item.status !== 'completed' && !item.carried);
    const next = pending.find(item => item.status === 'today') ||
      pending.find(item => item.status === 'scheduled') || pending[0];
    const rangeStart = iso(week);
    const rangeEnd = iso(offsetDate(week, 6));
    get('planWeekHeading').textContent = rangeStart === plan.currentWeek ? 'This week' : 'Study week';
    get('planWeekDates').textContent = dateLabel(rangeStart) + ' – ' + dateLabel(rangeEnd);
    get('planPrevious').disabled = rangeStart <= plan.firstWeek;
    get('planFollowing').disabled = rangeStart >= plan.lastWeek;
    const counted = sessions.filter(item => !item.carried);
    get('planProgress').textContent = counted.filter(item => item.status === 'completed').length +
      ' of ' + counted.length + ' sessions complete';
    const nextSlot = get('planNext');
    get('planNextHeading').textContent = next?.status === 'today' ? 'Today’s next task' : 'Next study task';
    nextSlot.replaceChildren();
    if (next) nextSlot.append(node('h3', next.title), node('p', dateLabel(next.day) + ' · ' + next.minutes + ' min'), sessionActions(next));
    else {
      const messages = {
        course_complete: 'You’ve completed the lessons in this course.',
        no_study_days_left: 'There are no more sessions to schedule this week.',
        past_week: 'There were no saved sessions this week.',
        no_lessons: 'This course has no available lessons yet.'
      };
      nextSlot.append(node('p', messages[plan.reason] || 'You’ve finished your planned sessions for this week.'));
      if (plan.nextDate) nextSlot.append(node('p', 'Next available study day: ' + dateLabel(plan.nextDate)));
    }
    const list = get('planSessions');
    list.replaceChildren();
    const kinds = { learn: 'Learn', practice: 'Practise', quiz: 'Quiz', review: 'Review' };
    const labels = { completed: 'Completed', missed: 'Missed', today: 'Today', scheduled: 'Scheduled' };
    for (const item of sessions) {
      const row = node('li', '', 'plan-session');
      const copy = node('div');
      const length = item.parts > 1
        ? 'Part ' + item.part + ' of ' + item.parts + ' · ' + item.minutes + ' min (' + item.lessonMinutes + ' min lesson)'
        : item.minutes + ' min';
      const state = item.carried ? 'Missed · moved to ' + dateLabel(item.movedTo) : labels[item.status];
      copy.append(node('time', dateLabel(item.day)), node('h3', item.title),
        node('p', kinds[item.kind] + ' · ' + length + ' · ' + state));
      row.append(copy, sessionActions(item));
      list.append(row);
    }

    const reviewSlot = get('planReview');
    reviewSlot.replaceChildren();
    const review = pending.find(item => item.kind === 'review');
    if (review) {
      reviewSlot.append(node('h3', review.title), node('p', review.prompt), sessionActions(review));
      if (review.day <= plan.today) {
        reviewSlot.append(lessonAction('Mark review complete', review, event => {
          changeSession(review, { action: 'review' }, 'Review completed.', event.currentTarget);
        }));
      }
    } else {
      reviewSlot.append(node('p', 'Reviews appear here as completed lessons become due for review.'));
    }
  }

  // [CHANGED] Browsing weeks is read-only. Save only the current week or a student action.
  async function loadPlan({ announcement = '', focus = false } = {}) {
    const requestId = ++loading;
    settings.hidden = content.hidden = true;
    get('planRetry').hidden = true;
    status.textContent = 'Loading your study plan…';
    const path = endpoint() + '/' + iso(week) + dateQuery();
    try {
      let result = await courseApi.request(path, { signedIn: true });
      if (requestId !== loading) return false;
      if (result.preferences && result.currentWeek === iso(week)) {
        result = await courseApi.request(path, { method: 'PUT', signedIn: true });
      }
      if (requestId !== loading) return false;
      plan = result;
      status.textContent = [announcement, plan.skippedLessons ?
        plan.skippedLessons + ' lesson(s) could not be scheduled because they have no lesson ID.' : ''].filter(Boolean).join(' ');
      if (plan.preferences) {
        render();
        content.hidden = false;
        if (focus) get('planWeekHeading').focus();
      } else showSettings();
      return true;
    } catch (error) {
      if (requestId !== loading || signIn(error)) return false;
      status.textContent = error.message || 'The study plan could not be loaded.';
      get('planRetry').hidden = false;
      if (focus) get('planRetry').focus();
      return false;
    }
  }

  async function changeSession(item, body, announcement, control, inDialog = false) {
    if (saving) return;
    saving = control.disabled = courseSelect.disabled = true;
    const target = inDialog ? get('planMoveStatus') : status;
    const path = endpoint() + '/' + iso(week) + '/' + encodeURIComponent(item.id) + dateQuery();
    try {
      const result = await courseApi.request(path, { method: 'PATCH', signedIn: true, body });
      if (inDialog) move.close();
      await loadPlan({ announcement: body.action === 'carry'
        ? 'Session moved to ' + dateLabel(result.day) + '.' : announcement, focus: true });
    } catch (error) {
      if (!signIn(error)) target.textContent = error.message;
    } finally {
      saving = control.disabled = courseSelect.disabled = false;
    }
  }

  settings.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    const days = [...settings.querySelectorAll('input:checked')].map(field => Number(field.value));
    if (!days.length) {
      status.textContent = 'Choose at least one study day.';
      settings.querySelector('input[type="checkbox"]').focus();
      return;
    }
    const submit = settings.querySelector('button[type=submit]');
    saving = submit.disabled = courseSelect.disabled = true;
    try {
      await courseApi.request(endpoint() + '/preferences' + dateQuery() + '&week=' + iso(week), {
        method: 'PUT', signedIn: true, body: { days, minutes: Number(get('planMinutes').value) }
      });
      await loadPlan({ announcement: 'Study schedule saved.', focus: true });
    } catch (error) {
      if (!signIn(error)) status.textContent = error.message;
    } finally {
      saving = submit.disabled = courseSelect.disabled = false;
    }
  });
  get('planMoveForm').addEventListener('submit', event => {
    event.preventDefault();
    changeSession(moving.item, { action: 'reschedule', day: get('planMoveDate').value }, 'Session rescheduled.',
      event.currentTarget.querySelector('button'), true);
  });
  move.addEventListener('close', () => {
    if (moving?.opener.isConnected) moving.opener.focus();
  });
  get('planEdit').addEventListener('click', showSettings);
  get('planCancel').addEventListener('click', () => { settings.hidden = true; get('planEdit').focus(); });
  get('planMoveCancel').addEventListener('click', () => move.close());
  get('planRetry').addEventListener('click', () => courseSelect.value ? loadPlan({focus: true}) : configure());
  function goTo(day) {
    if (saving) return;
    week = day;
    loadPlan({ focus: true });
  }
  get('planPrevious').addEventListener('click', () => goTo(offsetDate(week, -7)));
  get('planFollowing').addEventListener('click', () => goTo(offsetDate(week, 7)));
  get('planCurrent').addEventListener('click', () => goTo(asDate(plan.currentWeek)));
  courseSelect.addEventListener('change', () => goTo(monday));
  window.addEventListener('pageshow', event => {
    if (event.persisted && courseSelect.value) loadPlan();
  });

  async function configure() {
    try {
      const courses = (await courseApi.enrollments()).filter(course => course.active);
      if (!courses.length) {
        status.textContent = 'Enroll in a course to create a study plan.';
        get('planBrowse').hidden = false;
        return;
      }
      for (const course of courses) {
        const option = node('option', course.title);
        option.value = course.id;
        courseSelect.append(option);
      }
      get('planCourseField').hidden = false;
      await loadPlan();
    } catch (error) {
      if (signIn(error)) return;
      status.textContent = error.message || 'Your enrollments could not be loaded.';
      get('planRetry').hidden = false;
    }
  }
  configure();
})();
````

## D:\Atoms projects\lms-html\frontend\shared\js\course-learning.js

````javascript
/* [NEW] One learning-page template for students and inline admin authoring. */
function courseLearningModules(id, version) {
  if (version.curriculum !== null && version.curriculum !== undefined) return normalizeCourseCurriculum(version.curriculum);
  const details = courseDetails.get(id);
  const source = id === 'python-for-beginners' ? pythonLearningSections : (details?.modules || []).map(([title, ...items]) => [title, items.map((name) => [name, 'article', 0])]);
  return normalizeCourseCurriculum(source.map(([title, lessons], mi) => ({
    id: 'builtin-module-' + mi, title, lessons: lessons.map(([name, type, minutes], li) => {
      const key = mi + '-' + li;
      const article = typeof pythonLessonArticles !== 'undefined' && id === 'python-for-beginners' ? pythonLessonArticles[key] : null;
      const quiz = typeof pythonLessonQuizzes !== 'undefined' && id === 'python-for-beginners' ? pythonLessonQuizzes[key] : null;
      return { id: 'builtin-lesson-' + key, title: name, minutes: minutes || 0, type: quiz ? 'quiz' : type === 'video' ? 'video' : 'article',
        text: article ? article.map(([h,p]) => h + '\n' + p).join('\n\n') : mi === 0 && li === 0 ? details?.preview?.intro || '' : '',
        sample: mi === 0 && li === 0,
        video: id === 'python-for-beginners' && mi === 0 && li === 0 ? pythonPreviewVideo.embed : '',
        assessment: quiz ? { questions: quiz.map(([text, choices, correct]) => ({ text, choices, correct })), count: 0 } : undefined };
    })
  })));
}

function mountCourseLearning(root, id, version, options = {}) {
  root.courseLearning?.destroy();
  const modules = version.curriculum = courseLearningModules(id, version);
  const admin = Boolean(options.admin);
  let hidden = Boolean(options.hidden), active, disposed = false, stageCleanup = [], tab = 'Overview';
  const all = () => modules.flatMap((module) => module.lessons.map((lesson) => ({ module, lesson })));
  const trackProgress = !admin && options.trackProgress !== false;
  let progress = trackProgress ? courseAccess.progress(id) : {}, notes = '';
  if (trackProgress && options.cloudProgress) {
    const saved = progress;
    progress = Object.fromEntries(all().map(({lesson}) => [lesson.id, {
      videoTime: saved[lesson.id]?.videoTime, ...options.cloudProgress.lessons[lesson.id]
    }]));
    progress.lastLessonId = options.cloudProgress.lastLessonId || saved.lastLessonId;
  }
  const progressKey = courseAccess.progressKey(id);
  const saveProgress = () => {
    if (!trackProgress) return;
    try {
      if (!options.cloudProgress) {
        localStorage.setItem(progressKey, JSON.stringify(progress));
        return;
      }
      const saved = courseAccess.progress(id);
      for (const {lesson} of all()) {
        const videoTime = progress[lesson.id]?.videoTime;
        if (videoTime !== undefined) saved[lesson.id] = { ...saved[lesson.id], videoTime };
      }
      localStorage.setItem(progressKey, JSON.stringify(saved));
    } catch {
      status.textContent = 'Local playback position could not be saved.';
    }
  };
  let viewRequest = Promise.resolve();
  let savingCompletion = false;
  const rememberLesson = () => {
    if (!trackProgress || !active || (options.canAccess && !options.canAccess(active))) return;
    progress.lastLessonId = active.id;
    if (options.saveCloudProgress) {
      const lessonId = active.id;
      viewRequest = viewRequest.then(() => options.saveCloudProgress(lessonId)).catch(() => {
        status.textContent = 'Your place in the course could not be saved.';
      });
    } else saveProgress();
  };
  const page = courseNode('div', '', 'l-root');
  const bar = courseNode('header', '', 'l-nav v2-bar');
  const crumb = courseNode('div', '', 'v2-crumb');
  crumb.append(courseNode('span', 'Course learning'), courseNode('span', '›'), courseNode('b', version.title || 'Untitled course'));
  const progressLabel = courseNode('span', '', 'v2-prog');
  const info = Object.assign(courseNode('a', 'Course info', 'l-btn'), { href: 'course.html?course=' + encodeURIComponent(id) });
  if (admin) info.addEventListener('click', (e) => { e.preventDefault(); options.information?.(); });
  bar.append(crumb, progressLabel, info);
  const grid = courseNode('div', '', 'v2-grid');
  const outline = courseNode('aside', '', 'v2-cur');
  outline.setAttribute('aria-label', 'Course content');
  const outlineHead = courseNode('div', '', 'v2-cur-h');
  const list = courseNode('div', '', 'l-scroll');
  const center = courseNode('div', '', 'v2-center');
  const status = courseNode('p', '', 'course-learning-status');
  status.setAttribute('role', 'status');
  outline.append(outlineHead, list);
  grid.append(outline, center);
  page.append(bar, status, grid);
  root.replaceChildren(page);
  root.classList.add('l-content');
  const choose = (lesson, focus = false) => {
    if (page.querySelector('course-assessment-player[data-running]')) { status.textContent = 'Finish the current exam before changing lessons.'; return; }
    active = lesson; tab = 'Overview'; render(); rememberLesson();
    if (focus) { center.querySelector('h2')?.focus(); }
  };
  const api = { modules, version, root, status, all, get selected() { return active; },
    select: choose, refresh: () => render(),
    changed: (repaint = false) => { options.update?.(structuredClone(modules)); refreshProblems(); if (repaint) render(); },
    hideControls: (value) => { hidden = value; render(); },
    openIssue: ({moduleIndex, lessonIndex}) => {
      hidden = false;
      active = modules[moduleIndex]?.lessons[lessonIndex ?? 0]; render();
      const group = list.children[moduleIndex]; if (group) group.open = true;
      const target = lessonIndex === undefined ? group?.querySelector('.course-learning-module-tools') : center.querySelector('.course-learning-edit-panel');
      if (target) { target.open = true; target.scrollIntoView({block:'center'}); target.querySelector('input,select,textarea')?.focus(); }
    },
    destroy() { disposed = true; stageCleanup.forEach((fn) => fn()); root.classList.remove('l-content'); }
  };
  root.courseLearning = api;
  const button = (text, handler, cls = 'l-btn') => {
    const control = courseNode('button', text, cls);
    control.type = 'button';
    control.addEventListener('click', handler);
    return control;
  };
  function refreshProblems() {
    const problems = courseCurriculumIssues(normalizeCourseCurriculum(modules), false);
    for (const badge of list.querySelectorAll('[data-problems]')) {
      const [mi, li] = badge.dataset.problems.split(':').map(Number);
      const items = problems.filter((p) => p.moduleIndex === mi && p.lessonIndex === li);
      badge.textContent = items.map((p) => p.message.slice(p.message.indexOf(': ') + 2)).join(' · ');
      badge.hidden = !items.length;
    }
  }
  async function complete(lesson) {
    const key = lesson.id;
    if (['quiz','exam'].includes(lesson.type) && version.completion?.[lesson.type === 'quiz' ? 'quizzes' : 'exam'] !== false && !progress[key]?.passed) {
      status.textContent = 'Pass this ' + courseLessonTypes[lesson.type].toLowerCase() + ' before marking it complete.'; return;
    }
    if (savingCompletion) return;
    const done = !progress[key]?.done;
    if (trackProgress && options.saveCloudProgress) {
      savingCompletion = true;
      status.textContent = 'Saving progress…';
      try {
        await options.saveCloudProgress(key, done);
      } catch (error) {
        status.textContent = error.message || 'Progress could not be saved. Try again.';
        return;
      } finally {
        savingCompletion = false;
      }
    }
    progress[key] = {...progress[key], done};
    if (!options.cloudProgress) saveProgress();
    render();
    status.textContent = '';
  }
  function render() {
    if (disposed) return;
    /* [NEW] Do not replace a running exam when tabs or editing controls change. */
    if (page.querySelector('course-assessment-player[data-running]')) { status.textContent='Finish the current exam before changing the page.'; return; }
    stageCleanup.forEach((fn) => fn()); stageCleanup = [];
    const entries = all();
    if (!entries.some(({lesson}) => lesson === active)) active = entries[0]?.lesson;
    const completed = entries.filter(({lesson}) => progress[lesson.id]?.done).length;
    progressLabel.textContent = completed + ' of ' + entries.length + ' lessons completed';
    outlineHead.replaceChildren(courseNode('h3', 'Course content'), courseNode('span', progressLabel.textContent));
    const meter = courseNode('div', '', 'v2-pbar');
    const fill = courseNode('i'); fill.style.width = (entries.length ? completed / entries.length * 100 : 0) + '%'; meter.append(fill); outlineHead.append(meter);
    if (admin && !hidden) options.outlineTools?.(outlineHead, api);
    list.replaceChildren();
    modules.forEach((module, mi) => {
      const group = courseNode('details'); group.open = module.lessons.includes(active);
      const heading = courseNode('summary', '', 'l-head');
      const label = courseNode('div'); label.append(courseNode('b', module.title || 'Untitled module'), courseNode('small', module.lessons.length + ' lessons · ' + module.lessons.reduce((s,l) => s + (Number(l.minutes) || 0), 0) + ' min'));
      heading.append(label); group.append(heading);
      if (admin && !hidden) options.moduleTools?.(group, heading, module, mi, api);
      module.lessons.forEach((lesson, li) => {
        const row = courseNode('div', '', 'l-les' + (lesson === active ? ' act' : ''));
        const pick = button(lesson.title || 'Untitled lesson', () => choose(lesson, true), 'pk');
        pick.append(courseNode('small', courseLessonTypes[lesson.type] + (lesson.minutes ? ' · ' + lesson.minutes + ' min' : '')));
        if (lesson === active) pick.setAttribute('aria-current', 'true');
        if (!admin) {
          const check = button(progress[lesson.id]?.done ? '✓' : '', () => complete(lesson), 'l-chk' + (progress[lesson.id]?.done ? ' on' : ''));
          check.setAttribute('aria-label', 'Mark ' + (lesson.title || 'lesson') + ' complete');
          check.setAttribute('aria-pressed', String(Boolean(progress[lesson.id]?.done)));
          check.disabled = options.canAccess && !options.canAccess(lesson);
          row.append(check);
        }
        row.append(pick);
        if (admin && !hidden) {
          options.lessonRowTools?.(row, module, lesson, api);
          const badge = courseNode('small', '', 'course-lesson-problems'); badge.dataset.problems = mi + ':' + li; row.append(badge);
        }
        group.append(row);
      });
      if (admin && !hidden) options.addLessonTools?.(group, module, api);
      list.append(group);
    });
    refreshProblems();
    center.replaceChildren();
    if (!active) { center.append(courseNode('h2', 'Your learning page'), courseNode('p', admin ? 'Add a module, then choose a lesson type to get started.' : 'No lessons are available yet.')); return; }
    const lesson = active;
    const locked = !admin && options.canAccess && !options.canAccess(lesson);
    if (locked) {
      center.append(courseNode('h2', lesson.title), courseNode('p', options.lockReason || 'Enroll in this course to access this lesson.'), Object.assign(courseNode('a', 'View course information', 'l-btn'), { href: info.href })); return;
    }
    const media = courseNode('div', '', 'v2-vcard course-learning-media');
    const action = courseNode('div', '', 'v2-act');
    const titleWrap = courseNode('div', '', 'tt');
    const title = courseNode('h2', lesson.title || 'Untitled lesson'); title.tabIndex = -1;
    titleWrap.append(courseNode('small', 'Current lesson'), title); action.append(titleWrap);
    const index = entries.findIndex((e) => e.lesson === lesson);
    for (const [text, offset] of [['Previous',-1],['Next',1]]) {
      const move = button(text, () => choose(entries[index + offset].lesson, true)); move.disabled = !entries[index + offset]; action.append(move);
    }
    const mark = button(progress[lesson.id]?.done ? 'Completed' : 'Mark complete', () => complete(lesson), 'l-pbtn'); action.append(mark);
    center.append(media, action);
    const tabs = courseNode('div', '', 'v2-tabs'); tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label','Lesson information');
    const panel = courseNode('div', '', 'v2-panel'); panel.id = 'learningTabPanel'; panel.setAttribute('role','tabpanel');
    const tabNames = ['Overview', 'Resources', 'Notes'];
    for (const name of tabNames) {
      const control = button(name, () => { if (page.querySelector('course-assessment-player[data-running]')) return; tab = name; render(); center.querySelector('[aria-selected="true"]')?.focus(); }, 'v2-tab' + (tab === name ? ' on' : ''));
      control.id = 'learningTab' + name; control.setAttribute('role','tab'); control.setAttribute('aria-selected', String(tab === name)); control.setAttribute('aria-controls', panel.id);
      control.tabIndex = tab === name ? 0 : -1;
      control.addEventListener('keydown',(e) => { if (!['ArrowLeft','ArrowRight'].includes(e.key)) return; e.preventDefault(); if (page.querySelector('course-assessment-player[data-running]')) return; const step = e.key === 'ArrowRight' ? 1 : -1; tab = tabNames[(tabNames.indexOf(tab) + step + tabNames.length) % tabNames.length]; render(); center.querySelector('[aria-selected="true"]')?.focus(); });
      tabs.append(control);
    }
    panel.setAttribute('aria-labelledby','learningTab' + tab);
    const article = courseNode('article', '', 'l-pane v2-sample v2-lesson-reading'); panel.append(article);
    center.append(tabs, panel);
    if (tab === 'Overview') {
      article.append(courseNode('h2', version.title), courseNode('p', version.intro), courseNode('h3', 'What you’ll learn'));
      const outcomes = courseNode('ul'); (version.outcomes || []).forEach((line) => outcomes.append(courseNode('li', line))); article.append(outcomes);
      article.append(courseNode('h3', 'Instructor'), courseNode('p', version.instructor || 'Not specified'), courseNode('p', version.description));
    } else if (tab === 'Notes') {
      const key = progressKey + ':notes:' + lesson.id;
      try { notes = admin ? '' : localStorage.getItem(key) || ''; } catch { notes = ''; }
      const label = courseNode('label', 'Personal learning notes'); const input = courseNode('textarea'); input.value = notes; input.rows = 8;
      const noteStatus = courseNode('small'); noteStatus.setAttribute('role','status');
      input.addEventListener('input', () => { if (admin) { noteStatus.textContent='Practice notes are not saved in the course.'; return; } try { localStorage.setItem(key,input.value); noteStatus.textContent='Notes saved.'; } catch { noteStatus.textContent='Could not save notes.'; } });
      label.append(input); article.append(label,noteStatus);
    } else {
      renderDocuments(article, lesson);
    }
    // [CHANGED] Show lesson activities directly, above the supplementary tabs.
    const lessonBody = courseNode('article', '', 'l-pane v2-sample v2-lesson-reading');
    for (const type of courseLessonContentOrder(lesson)) {
      if (type === 'article') { const text = courseInlineText(courseNode('p', '', 'course-learning-reading'), lesson.text); lessonBody.append(text); renderCourseBlocks(lessonBody,lesson.blocks || []); } // [CHANGED] Render the formatting authored in the panel.
      if (type === 'pdf') renderDocuments(lessonBody,lesson);
      if (type === 'code') { const runner = document.createElement('course-code-player'); runner.config = lesson.code; lessonBody.append(runner); }
      if (type === 'quiz' || type === 'exam') {
        const player = document.createElement('course-assessment-player');
        if (admin) player.previewLesson = lesson;
        else {
          const mi = modules.findIndex(module => module.lessons.includes(lesson));
          player.lessonRecord = lesson;
          if (options.practice && lesson.type === 'quiz') player.gradePractice = answers => options.practice(lesson.id, answers);
          player.setAttribute('data-lesson', id + ':' + mi + ':' + modules[mi].lessons.indexOf(lesson));
        }
        player.addEventListener('assessment-complete', (event) => {
          if (event.detail.passed && (lesson.type === 'quiz' || !options.cloudProgress)) {
            progress[lesson.id] = { ...progress[lesson.id], passed: true, done: true };
            if (!options.cloudProgress) saveProgress();
            status.textContent = 'Assessment passed. Your progress has been saved.';
          } else {
            status.textContent = 'Assessment finished. Review the result below.';
          }
          progressLabel.textContent = all().filter(({lesson: item}) => progress[item.id]?.done).length +
            ' of ' + all().length + ' lessons completed';
        });
        lessonBody.append(player);
      }
    }
    if (lessonBody.childNodes.length) center.insertBefore(lessonBody, tabs);
    if (courseLessonContentOrder(lesson).includes('video')) renderVideo(media, lesson);
    else media.hidden = true;
    if (admin && !hidden) options.lessonTools?.(center, lesson, modules.find((m)=>m.lessons.includes(lesson)), api);
    if (entries.length && completed === entries.length) {
      const done = courseNode('section', '', 'l-pane'); done.append(courseNode('h2','Course completed'),courseNode('p','You have completed all required lessons and assessments.'));
      if (version.completion?.certificate) done.append(button('Download completion record', () => {
        const learner = sessionStorage.getItem('aotmsStudentName') || 'Student';
        const blob = new Blob(['AOTMS — Frontend completion record\n'+version.title+'\n'+learner+'\n'+new Date().toLocaleDateString()+'\nThis is a local practice record, not a verified certificate.'],{type:'text/plain'});
        const url=URL.createObjectURL(blob), a=Object.assign(courseNode('a'),{href:url,download:'course-completion.txt'});a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      })); center.append(done);
    }
  }
  async function renderVideo(host,lesson) {
    let alive=true; stageCleanup.push(()=>{alive=false;});
    let source=courseHostedVideo(lesson.video), embed=courseVideoEmbed(lesson.video);
    if (lesson.videoAsset) {
      try { const asset=await courseVideoAsset(lesson.videoAsset); if(!alive)return; if(asset){source=URL.createObjectURL(asset);stageCleanup.push(()=>URL.revokeObjectURL(source));} } catch { /* Show the unavailable state below. */ }
    }
    if (!alive) return;
    if (source) {
      const player=courseNode('video');Object.assign(player,{controls:true,preload:'metadata',src:source});
      if(courseImageSource(lesson.poster))player.poster=courseImageSource(lesson.poster);
      player.setAttribute('playsinline','');
      if (trackProgress) {
        const savedTime = progress[lesson.id]?.videoTime;
        player.addEventListener('loadedmetadata', () => {
          if (savedTime > 0 && savedTime < player.duration) player.currentTime = savedTime;
        });
        const savePosition = () => {
          if (player.readyState < 1 || !Number.isFinite(player.currentTime)) return;
          const videoTime = player.ended ? 0 : Math.floor(player.currentTime);
          if (videoTime === (progress[lesson.id]?.videoTime || 0)) return;
          progress[lesson.id] = { ...progress[lesson.id], videoTime };
          saveProgress();
        };
        player.addEventListener('timeupdate', () => {
          if (Math.abs(player.currentTime - (progress[lesson.id]?.videoTime || 0)) >= 5) savePosition();
        });
        player.addEventListener('pause', savePosition);
        player.addEventListener('ended', savePosition);
        window.addEventListener('pagehide', savePosition);
        stageCleanup.push(() => {
          window.removeEventListener('pagehide', savePosition);
          savePosition();
        });
      }
      if (/\.vtt(?:\?|$)/i.test(lesson.captions)) { const track=courseNode('track');Object.assign(track,{kind:'captions',src:safeCourseUrl(lesson.captions,true),srclang:version.language==='Hindi'?'hi':'en',label:'Captions'});player.append(track); }
      player.addEventListener('error',()=>{status.textContent='This video could not load. Check the video link or your connection.';});host.append(player);
    } else if (embed) {
      const frame=courseNode('iframe');Object.assign(frame,{src:embed,title:lesson.title+' video',allowFullscreen:true});frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';host.append(frame);
    } else host.append(courseNode('p',admin?'Add a video in the lesson settings below.':'This video is currently unavailable. Please contact course support.'));
    const captions=safeCourseUrl(lesson.captions,true);
    if(captions)host.append(Object.assign(courseNode('a','Captions or transcript'),{href:captions,target:'_blank',rel:'noopener'}));
  }
  function renderDocuments(host, lesson) {
    if (!lesson.resources?.length) { host.append(courseNode('p','No documents attached to this lesson.')); return; }
    for(const resource of lesson.resources) {
      const box=courseNode('section','','course-document');box.append(courseNode('h3',resource.label||'Document'));host.append(box);
      let alive=true;stageCleanup.push(()=>{alive=false;});
      (async()=>{
        let url=safeCourseUrl(resource.url,true),asset;
        try {if(resource.asset){asset=await courseVideoAsset(resource.asset);if(!alive)return;if(asset){url=URL.createObjectURL(asset);stageCleanup.push(()=>URL.revokeObjectURL(url));}}}catch{}
        if(!url){box.append(courseNode('p','Document unavailable.'));return;}
        if(resource.mode!=='download') {
          if(asset?.type==='text/plain'||(!asset&&/\.txt(?:\?|$)/i.test(url))){
            try {const text=asset?await asset.text():await(await fetch(url)).text();if(alive)box.append(courseNode('pre',text,'course-document-reader'));}catch{box.append(courseNode('p','The document cannot be displayed here. Open the link below.'));}
          } else if(asset?.type==='application/pdf'||/\.pdf(?:\?|$)/i.test(url)) {
            const reader=courseNode('iframe');Object.assign(reader,{src:url,title:resource.label+' document reader',className:'course-document-reader'});box.append(reader);
          } else box.append(courseNode('p','Open this document in a new tab. Use PDF or TXT for an in-page reader.'));
        }
        const open=Object.assign(courseNode('a','Open document'),{href:url,target:'_blank',rel:'noopener'});box.append(open); // [CHANGED]
        if(resource.mode!=='read'){const download=Object.assign(courseNode('a','Download document','l-btn'),{href:url,download:resource.label||'document',target:'_blank',rel:'noopener'});box.append(download);}
      })();
    }
  }
  const parameters = new URLSearchParams(location.search);
  // [CHANGED] Explain unavailable lesson links, then resume a permitted lesson.
  const requestedId = parameters.get('lessonId');
  let requestedMessage = '';
  if (requestedId) {
    const requestedLesson = all().map(({lesson}) => lesson).find(lesson => lesson.id === requestedId);
    if (!requestedLesson) requestedMessage = 'That lesson is no longer available.';
    else if (options.canAccess && !options.canAccess(requestedLesson)) requestedMessage = 'That lesson is locked.';
    else active = requestedLesson;
  }
  const requested=parameters.get('lesson');
  if(!active && requested){const [mi,li]=requested.split('-').map(Number);active=modules[mi]?.lessons[li];}
  if (!active && trackProgress) {
    const accessible = all().map(({ lesson }) => lesson).filter(lesson => !options.canAccess || options.canAccess(lesson));
    active = accessible.find(lesson => lesson.id === progress.lastLessonId) ||
      accessible.find(lesson => !progress[lesson.id]?.done) || accessible[0];
  }
  render();
  if (requestedMessage) status.textContent = requestedMessage +
    (active ? ' Opened an available lesson instead.' : '');
  rememberLesson();
  return api;
}
````

## D:\Atoms projects\lms-html\frontend\student\js\dashboard-study-plan.js

````javascript
(() => {
  // [NEW] Read the next saved Study Plan task for the dashboard.
  const summary = document.querySelector('#plannerSummary');
  if (!summary) return;
  const date = new Date();
  const dateKey = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
  const bars = document.querySelector('#dashboardActivityBars');
  const monday = new Date(2024, 0, 1, 12);
  if (bars) for (let index = 0; index < 7; index++) {
    const day = document.createElement('div');
    const label = document.createElement('small');
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index, 12);
    day.className = 'chart-day';
    label.textContent = date.toLocaleDateString(undefined, { weekday: 'short' });
    day.append(label);
    bars.append(day);
  }
  courseApi.request('me/study-plans/next?today=' + dateKey, {signedIn: true}).then(task => {
    const day = task && new Date(task.day + 'T12:00:00').toLocaleDateString(undefined,
      {weekday: 'short', month: 'short', day: 'numeric'});
    summary.textContent = task ? 'Next study task: ' + task.title + ' · ' + day : 'No upcoming study tasks.';
  }).catch(() => { summary.textContent = 'Your next study task could not be loaded.'; });
})();
````

## D:\Atoms projects\lms-html\frontend\student\js\student-session.js

````javascript
(() => {
  const loginUrl = new URL('login.html', window.location.href);
  const protectedPage = document.documentElement.hasAttribute('data-requires-student');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  document.body.prepend(status);
  let signingOut = false;

  function leave() {
    for (const key of ['aotmsStudentName', 'aotmsStudentId', 'aotmsDemoSettings']) {
      try { sessionStorage.removeItem(key); } catch { /* Storage can be blocked. */ }
    }
    window.location.replace(loginUrl.href);
  }

  document.addEventListener('click', async (event) => {
    if (!event.target.closest('#signOutLink, #profileSignout')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (signingOut) return;
    signingOut = true;
    status.textContent = 'Signing out…';
    try {
      const response = await fetch('/api/v1/admin/session', { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not end admin session');
      const client = await window.studentAuthClient;
      if (!client) throw new Error('Authentication unavailable');
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      leave();
    } catch {
      status.textContent = 'Sign-out could not be completed. Please try again.';
      signingOut = false;
    }
  }, true);

  if (!protectedPage) return;
  const loadingScreen = document.querySelector('.student-session-loading');
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload();
  });

  async function checkSession() {
    try {
      const client = await window.studentAuthClient;
      if (!client) throw new Error('Sign-in unavailable');
      const { data } = await client.auth.getSession();
      if (!data.session) return leave();
      let user;
      if (typeof courseApi !== 'undefined' && document.querySelector('[data-dashboard-courses], #enrolledCourseTemplate')) {
        // The enrollment endpoint verifies this same session before returning any data.
        await courseApi.enrollments();
        user = data.session.user;
      } else {
        const response = await fetch('/api/v1/auth/session', {
          headers: { Authorization: `Bearer ${data.session.access_token}` },
          signal: AbortSignal.timeout(8000)
        });
        if (response.status === 401) return leave();
        if (!response.ok) throw new Error('Session check unavailable');
        user = await response.json();
      }
      const name = user.email.split('@')[0].replace(/[._+-]+/g, ' ')
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
      try {
        sessionStorage.setItem('aotmsStudentName', name || 'Student');
        sessionStorage.setItem('aotmsStudentId', user.id);
        // [NEW] Discard the retired browser-only planner entries.
        for (let index = sessionStorage.length - 1; index >= 0; index--) {
          const key = sessionStorage.key(index);
          if (key === 'aotmsStudyPlanner' || key?.startsWith('aotmsStudyPlanner:')) sessionStorage.removeItem(key);
        }
      } catch { /* The page can display a fallback name. */ }
      const welcome = document.querySelector('#studentName');
      if (welcome) welcome.textContent = name || 'Student';
      client.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT' && !signingOut) leave();
      });
      if (loadingScreen) loadingScreen.hidden = true;
      document.documentElement.removeAttribute('data-session-pending');
      document.documentElement.hidden = false;
    } catch (error) {
      if (error.status === 401) return leave();
      loginUrl.searchParams.set('session', 'unavailable');
      leave();
    }
  }

  checkSession();
})();
````

## D:\Atoms projects\lms-html\frontend\shared\js\portal-navigation.js

````javascript
const PortalNavigation = (() => {
  const frontend = new URL('../../', document.currentScript.src);

  function render(markup) {
    const template = document.createElement('template');
    template.innerHTML = markup;
    return template.content.firstElementChild;
  }

  function markCurrent(root, selector, attribute, current) {
    if (!current) return;
    for (const link of root.querySelectorAll(selector)) {
      if (link.getAttribute(attribute) === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  function sidebarPin(key, enabled, disabled) {
    let pinned = false;
    try { pinned = localStorage.getItem(key) === enabled; } catch { /* Use defaults. */ }
    return {
      pinned,
      store(value) {
        try { localStorage.setItem(key, value ? enabled : disabled); } catch { /* Keep the page state. */ }
      }
    };
  }

  function reflectPin(button, pinned, label) {
    button.setAttribute('aria-pressed', String(pinned));
    button.setAttribute('aria-label', pinned ? 'Unpin ' + label : 'Pin ' + label + ' open');
    button.title = button.getAttribute('aria-label');
  }

  function reflectDrawer(button, open, label) {
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', (open ? 'Close ' : 'Open ') + label);
  }

  const studentLayouts = {
    public: `<header class="site-header"><div class="site-header-inner">
    <a class="brand" href="index.html" aria-label="AOTMS home"><span class="nav-brand-logo"><img class="brand-wordmark" src="../../shared/assets/aotms-logo.png" width="720" height="183" alt="AOTMS Global Pvt. Ltd."><span class="nav-brand-emblem" aria-hidden="true"></span></span></a>
    <nav class="public-nav" aria-label="Main"><a href="index.html">Home</a><a href="courses.html">Courses</a><a href="verify.html">Verify certificate</a><a href="index.html#about">About</a></nav>
    <div class="header-actions"><button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to dark theme" title="Switch to dark theme"><svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg><svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.3 15.3A8.5 8.5 0 0 1 8.7 3.7 8.7 8.7 0 1 0 20.3 15.3Z"/></svg></button><a class="btn btn-ghost btn-sm" href="login.html">Log in</a><a class="btn btn-primary btn-sm" href="signup.html">Get started</a></div>
    <details class="mobile-menu">
      <summary class="icon-btn" aria-label="Navigation menu">
        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
      </summary>
      <nav aria-label="Mobile navigation">
        <a href="index.html">Home</a>
        <a href="courses.html">Courses</a>
        <a href="verify.html">Verify certificate</a>
        <a href="index.html#about">About</a>
        <a href="login.html">Log in</a>
        <a href="signup.html">Get started</a>
      </nav>
    </details>
  </div></header>`,
    sidebar: `<aside class="student-sidebar" id="studentSidebar" aria-label="Student navigation">
      <div class="student-sidebar-head">
        <a class="student-brand" href="dashboard.html" aria-label="AOTMS dashboard">
          <img class="brand-icon" src="../../shared/assets/logo-icon.png" alt=""><span class="student-brand-copy"><span class="nav-brand-logo"><img class="brand-wordmark" src="../../shared/assets/aotms-logo.png" width="720" height="183" alt="AOTMS Global Pvt. Ltd."><span class="nav-brand-emblem" aria-hidden="true"></span></span></span>
        </a>
        <button class="sidebar-pin icon-btn" id="sidebarPin" type="button" aria-label="Pin sidebar open" aria-pressed="false" title="Pin sidebar open"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8l-1 5 4 4v2H5v-2l4-4-1-5Z"/><path d="M12 15v6"/></svg></button>
      </div>

      <div class="student-profile">
        <span class="student-avatar" id="sidebarAvatar" aria-hidden="true">S</span>
        <span class="student-profile-copy"><b id="sidebarName">Student</b><small>Student account</small></span>
        <span class="online-dot" aria-label="Online"></span>
      </div>

      <nav class="student-nav" aria-label="Dashboard">
        <span class="student-nav-label">LEARNING</span>
        <a class="student-nav-link" href="dashboard.html"><span class="nav-icon" aria-hidden="true">◫</span><span class="nav-label-copy">Overview</span></a>
        <a class="student-nav-link" href="my-courses.html"><span class="nav-icon" aria-hidden="true">▤</span><span class="nav-label-copy">My courses</span></a>
        <a class="student-nav-link" href="courses.html" aria-label="Browse courses"><span class="nav-icon" aria-hidden="true">⌕</span><span class="nav-label-copy">Browse courses</span></a>
        <!-- [CHANGED] Standard Study Plan label. -->
        <a class="student-nav-link" href="study-planner.html"><span class="nav-icon" aria-hidden="true">◷</span><span class="nav-label-copy">Study Plan</span></a>
        <a class="student-nav-link" href="certificates.html"><span class="nav-icon" aria-hidden="true">✧</span><span class="nav-label-copy">Certificates</span></a>

      </nav>

      <div class="sidebar-help">
        <span class="help-spark" aria-hidden="true">✦</span>
        <span class="streak-rail-track" aria-label="Weekly learning streak"><i></i></span>
        <div class="sidebar-help-copy"><b>Keep your streak going</b><span class="streak-track" aria-label="Weekly learning streak"><i></i></span><a href="study-planner.html" aria-label="View your study plan">View your plan <span aria-hidden="true">→</span></a></div>
      </div>
      <a class="student-signout" id="signOutLink" href="login.html"><span class="signout-icon" aria-hidden="true">↪</span><span class="signout-label">Sign out</span></a>
    </aside>`,
    topbar: `<header class="student-topbar">
        <div class="topbar-leading">
          <button class="sidebar-toggle icon-btn" id="sidebarToggle" type="button" aria-label="Open dashboard menu" aria-controls="studentSidebar" aria-expanded="false">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
          </button>
          <div><span class="topbar-overline">YOUR LEARNING SPACE</span><h1></h1></div>
        </div>
        <div class="topbar-trailing">
          <div class="site-search-wrap" id="siteSearchWrap">
            <button class="site-search-button icon-btn" id="siteSearchButton" type="button" aria-label="Search the website" aria-controls="siteSearchPanel" aria-expanded="false">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
            </button>
            <section class="site-search-panel" id="siteSearchPanel" aria-label="Search the website" hidden>
              <label class="site-search-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="siteSearchInput" type="search" placeholder="Search courses, pages, and tools" autocomplete="off"><kbd>ESC</kbd></label>
              <p class="site-search-caption" id="siteSearchCaption">QUICK LINKS</p>
              <div class="site-search-results" id="siteSearchResults" role="list" aria-label="Search results"></div>
              <p class="site-search-empty" id="siteSearchEmpty" hidden>No matches yet. Try a course or page name.</p>
              <span class="sr-only" id="siteSearchStatus" role="status" aria-live="polite"></span>
            </section>
          </div>
          <button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to dark theme" title="Switch to dark theme"><svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg><svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.3 15.3A8.5 8.5 0 0 1 8.7 3.7 8.7 8.7 0 1 0 20.3 15.3Z"/></svg></button>
          <div class="notification-wrap">
            <button class="notification-button icon-btn" id="notificationButton" type="button" aria-label="Open notifications" aria-controls="notificationPanel" aria-expanded="false">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
              <span class="notification-dot" aria-hidden="true"></span>
            </button>
            <section class="notification-panel" id="notificationPanel" aria-labelledby="notificationTitle" hidden>
              <div class="notification-panel-heading">
                <div><span class="section-kicker">STAY IN THE LOOP</span><h2 id="notificationTitle">Notifications</h2></div>
                <button class="notification-close icon-btn" id="notificationClose" type="button" aria-label="Close notifications">×</button>
              </div>
              <div class="notification-empty" role="status" aria-live="polite">
                <span class="notification-empty-icon" aria-hidden="true">✓</span>
                <b>No new notifications</b>
                <p>You’re all caught up.</p>
              </div>
            </section>
          </div>
          <span class="topbar-divider" aria-hidden="true"></span>
          <div class="profile-wrap">
            <button class="topbar-user" id="profileButton" type="button" aria-label="Open account menu" aria-controls="profilePanel" aria-expanded="false">
              <span class="student-avatar small" id="topbarAvatar" aria-hidden="true">S</span>
              <span class="topbar-user-meta"><b id="topbarName">Student</b><small>Keep it up!</small></span>
              <span class="profile-chevron" aria-hidden="true">⌄</span>
            </button>
            <section class="profile-panel" id="profilePanel" aria-labelledby="profilePanelTitle" hidden>
              <div class="profile-panel-head">
                <span class="student-avatar profile-panel-avatar" id="panelAvatar" aria-hidden="true">S</span>
                <div class="profile-panel-identity"><h2 id="profilePanelTitle">Student</h2><span><i></i> Student account</span></div>
                <button class="notification-close icon-btn" id="profileClose" type="button" aria-label="Close account menu">×</button>
              </div>
              <div class="profile-stats student-profile-stats" aria-label="Learning summary">
                <div><b data-profile-course-total>—</b><span>Courses</span></div>
                <div><b data-profile-lesson-total>—</b><span>Lessons completed</span></div>
              </div>
              <div class="profile-course-progress">
                <div class="profile-section-title"><b>Your course progress</b><span data-profile-active></span></div>
                <div data-profile-course-list aria-live="polite"></div>
              </div>
              <nav class="profile-quick-links" aria-label="Account shortcuts">
                <a href="dashboard.html">Dashboard <span aria-hidden="true">→</span></a>
                <a href="my-courses.html">My courses <span aria-hidden="true">→</span></a>
                <a href="certificates.html">Certificates <span aria-hidden="true">→</span></a>
              </nav>
              <a class="profile-settings" href="settings.html"><span aria-hidden="true">⚙</span> Settings</a>
              <a class="profile-signout" id="profileSignout" href="login.html"><span aria-hidden="true">↪</span> Sign out</a>
            </section>
          </div>
        </div>
      </header>`
  };

  function mount(root = document) {
    for (const placeholder of root.querySelectorAll('[data-student-navigation]')) {
      const variant = placeholder.dataset.studentNavigation;
      const component = render(studentLayouts[variant]);
      if (variant === 'topbar') component.querySelector('h1').textContent = placeholder.dataset.title;
      markCurrent(component, 'a[href]', 'href', placeholder.dataset.current);
      component.querySelector('.student-nav-link[aria-current="page"]')?.classList.add('active');
      if (placeholder.dataset.returnToDashboard !== undefined) {
        const dashboardLink = document.createElement('a');
        dashboardLink.className = 'btn btn-ghost btn-sm';
        dashboardLink.href = 'dashboard.html';
        dashboardLink.textContent = 'Back to dashboard';
        component.querySelector('.header-actions').append(dashboardLink);
        component.querySelector('.mobile-menu nav').prepend(dashboardLink.cloneNode(true));
      }
      placeholder.replaceWith(component);
    }
    connectStudent(root);
  }

  const adminSidebarMarkup = `<aside class="admin-sidebar" id="adminSidebar" aria-label="Administrator navigation">
      <div class="admin-sidebar-head"><a class="admin-brand" href="admin.html" aria-label="AOTMS admin overview">
        <img src="../../shared/assets/aotms-logo.png" alt="AOTMS Global Pvt. Ltd." width="180" height="46" class="admin-wordmark"><img class="admin-brand-icon" alt="" width="36" height="36">
      </a>
      <div class="admin-sidebar-controls">
        <button type="button" class="icon-btn" data-sidebar-toggle aria-label="Close admin menu">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
        </button>
        <button type="button" class="icon-btn" data-sidebar-pin aria-pressed="false">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8l-1 5 4 4v2H5v-2l4-4-1-5Z M12 15v6"/></svg>
        </button>
      </div></div>
      <div class="admin-role"><span class="admin-avatar" aria-hidden="true">A</span><span><b>Administrator</b><small>Admin preview</small></span><i aria-hidden="true"></i></div>
      <nav class="admin-nav" id="adminSidebarLinks" aria-label="Admin sections">
        <span class="student-nav-label">CONTROL CENTER</span>
        <a class="admin-nav-link" data-view="overview"><span aria-hidden="true">◫</span><span class="admin-nav-label">Overview</span></a>
        <a class="admin-nav-link" data-view="students"><span aria-hidden="true">♙</span><span class="admin-nav-label">Students</span></a>
        <a class="admin-nav-link" data-view="courses"><span aria-hidden="true">▤</span><span class="admin-nav-label">Courses</span></a>
        <a class="admin-nav-link" data-view="certificates"><span aria-hidden="true">✧</span><span class="admin-nav-label">Certificates</span></a>
        <a class="admin-nav-link" data-view="activity"><span aria-hidden="true">◷</span><span class="admin-nav-label">Activity reports</span></a>
        <!-- [NEW] Separate payments and audit pages. -->
        <a class="admin-nav-link" data-view="payments"><span aria-hidden="true">₹</span><span class="admin-nav-label">Payments</span></a>
        <a class="admin-nav-link" data-view="audit"><span aria-hidden="true">≡</span><span class="admin-nav-label">Admin activity log</span></a>
      </nav>
      <a class="student-signout" href="../../student/html/index.html"><span class="signout-icon" aria-hidden="true">↪</span><span class="admin-nav-label">Exit admin preview</span></a>
    </aside>`;
  const adminPages = {
    overview: 'admin.html', students: 'students.html', courses: 'courses.html',
    certificates: 'certificates.html', activity: 'activity.html', payments: 'payments.html', audit: 'audit.html', settings: 'settings.html'
  };

  function adminUrl(view) {
    return new URL('admin/html/' + adminPages[view], frontend);
  }

  function studentHome() {
    return new URL('student/html/index.html', frontend);
  }

  function createAdminSidebar(active, navigate) {
    const sidebar = render(adminSidebarMarkup);
    const brand = sidebar.querySelector('.admin-brand');
    brand.href = adminUrl('overview');
    sidebar.querySelector('.admin-wordmark').src = new URL('shared/assets/aotms-logo.png', frontend);
    sidebar.querySelector('.admin-brand-icon').src = new URL('shared/assets/logo-icon.png', frontend);
    const exit = sidebar.querySelector('.student-signout');
    exit.setAttribute('aria-label', 'Exit admin preview');
    exit.href = studentHome();
    exit.addEventListener('click', guardNavigation);
    for (const link of sidebar.querySelectorAll('[data-view]')) {
      const view = link.dataset.view;
      link.setAttribute('aria-label', link.querySelector('.admin-nav-label').textContent);
      link.href = adminUrl(view);
      if (view === active) {
        link.classList.add('is-active');
      }
      link.addEventListener('click', guardNavigation);
    }
    markCurrent(sidebar, '[data-view]', 'data-view', active);
    brand.addEventListener('click', guardNavigation);
    function guardNavigation(event) {
      if (!navigate || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate(new URL(event.currentTarget.href));
    }
    bindAdminSidebar(sidebar);
    return sidebar;
  }

  function bindAdminSidebar(sidebar) {
    const toggle = sidebar.querySelector('[data-sidebar-toggle]');
    const pin = sidebar.querySelector('[data-sidebar-pin]');
    const desktop = window.matchMedia('(min-width: 821px)');
    const backdrop = document.createElement('div');
    backdrop.className = 'admin-sidebar-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden', 'true');
    const pinState = sidebarPin('aotmsAdminSidebarPinned', 'true', 'false');
    let pinned = pinState.pinned;
    let hover = false;
    let drawer = false;
    function update() {
      const expanded = desktop.matches ? pinned || hover : drawer;
      sidebar.inert = !desktop.matches && !drawer;
      backdrop.hidden = desktop.matches || !drawer;
      const opener = document.querySelector('[data-admin-mobile-menu]');
      if (opener) {
        reflectDrawer(opener, !desktop.matches && drawer, 'admin menu');
      }
      sidebar.dataset.pinned = String(pinned);
      sidebar.dataset.expanded = String(expanded);
      reflectPin(pin, pinned, 'admin sidebar');
    }
    function setPinned(value) {
      pinned = value;
      pinState.store(pinned);
      update();
    }
    toggle.addEventListener('click', closeDrawer);
    pin.addEventListener('click', () => setPinned(!pinned));
    sidebar.addEventListener('pointerenter', (event) => {
      if (desktop.matches && event.pointerType === 'mouse') {
        hover = true;
        update();
      }
    });
    sidebar.addEventListener('pointerleave', () => { hover = false; update(); });
    desktop.addEventListener('change', () => { hover = false; drawer = false; update(); });
    function closeDrawer() {
      if (!drawer) return;
      drawer = false;
      update();
      document.querySelector('[data-admin-mobile-menu]')?.focus();
    }
    document.addEventListener('click', (event) => {
      if (desktop.matches || !event.target.closest('[data-admin-mobile-menu]')) return;
      if (drawer) { closeDrawer(); return; }
      if (!backdrop.isConnected) sidebar.after(backdrop);
      drawer = true;
      update();
      toggle.focus();
    });
    backdrop.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (event) => {
      if (!desktop.matches && event.key === 'Escape') closeDrawer();
    });
    sidebar.addEventListener('focusin', (event) => {
      if (desktop.matches && event.target.matches('.admin-brand:focus-visible, .admin-nav-link:focus-visible')) {
        hover = true;
        update();
      }
    });
    sidebar.addEventListener('focusout', (event) => {
      if (!sidebar.contains(event.relatedTarget) && !sidebar.matches(':hover')) {
        hover = false;
        update();
      }
    });
    sidebar.addEventListener('keydown', (event) => {
      if (!desktop.matches || event.key !== 'Escape' || pinned || !hover) return;
      hover = false;
      update();
      sidebar.querySelector('.admin-brand').focus();
      hover = false;
      update();
    });
    update();
  }

  const adminTopbarMarkup = `<header class="student-topbar admin-topbar">
        <div class="topbar-leading">
          <button class="icon-btn admin-mobile-menu" type="button" data-admin-mobile-menu aria-controls="adminSidebar" aria-expanded="false" aria-label="Open admin menu">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
          </button>
          <div><span class="topbar-overline">AOTMS ADMINISTRATION</span><h1 id="pageTitle">Overview</h1></div>
        </div>
        <div class="topbar-trailing">
          <div class="site-search-wrap admin-search-wrap" id="adminSearchWrap">
            <button class="site-search-button icon-btn" id="adminSearchButton" type="button" aria-label="Search admin records and pages" aria-controls="adminSearchPanel" aria-expanded="false">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
            </button>
            <section class="site-search-panel" id="adminSearchPanel" aria-label="Search admin records and pages" hidden>
              <label class="site-search-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="adminSearchInput" type="search" aria-label="Search admin records and pages" placeholder="Search students, courses, certificates" autocomplete="off"><kbd>ESC</kbd></label>
              <p class="site-search-caption">ADMIN SECTIONS</p>
              <div class="site-search-results" id="adminSearchResults" role="group" aria-label="Admin search results"></div>
              <p class="site-search-empty" id="adminSearchEmpty" hidden>No matches yet. Try a name, course, or certificate ID.</p>
              <span class="sr-only" id="adminSearchStatus" role="status" aria-live="polite"></span>
            </section>
          </div>
          <button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch theme" title="Switch theme">
            <svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
            <svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20.3 15.3A8.5 8.5 0 0 1 8.7 3.7 8.7 8.7 0 1 0 20.3 15.3Z"/></svg>
          </button>
          <div class="notification-wrap">
            <button class="notification-button icon-btn" id="adminNotificationButton" type="button" aria-label="Open notifications" aria-controls="adminNotificationPanel" aria-expanded="false">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
              <span class="notification-dot" aria-hidden="true"></span>
            </button>
            <section class="notification-panel" id="adminNotificationPanel" aria-labelledby="adminNotificationTitle" hidden>
              <div class="notification-panel-heading"><div><span class="section-kicker">PLATFORM UPDATES</span><h2 id="adminNotificationTitle">Notifications</h2></div><button class="notification-close icon-btn" id="adminNotificationClose" type="button" aria-label="Close notifications">×</button></div>
              <div class="admin-notifications" id="adminNotifications"></div>
            </section>
          </div>
          <span class="topbar-divider" aria-hidden="true"></span>
          <div class="profile-wrap">
            <button class="topbar-user" id="adminProfileButton" type="button" aria-label="Open administrator menu" aria-controls="adminProfilePanel" aria-expanded="false">
              <span class="student-avatar small" id="adminTopbarAvatar" aria-hidden="true">A</span>
              <span class="topbar-user-meta"><b id="adminTopbarName">AOTMS Admin</b><small>Administrator</small></span>
              <span class="profile-chevron" aria-hidden="true">⌄</span>
            </button>
            <section class="profile-panel" id="adminProfilePanel" aria-labelledby="adminProfilePanelTitle" hidden>
              <div class="profile-panel-head"><span class="student-avatar profile-panel-avatar" id="adminPanelAvatar" aria-hidden="true">A</span><div class="profile-panel-identity"><h2 id="adminProfilePanelTitle">AOTMS Admin</h2><span><i></i> Administrator</span></div><button class="notification-close icon-btn" id="adminProfileClose" type="button" aria-label="Close account menu">×</button></div>
              <div class="profile-stats" aria-label="Platform summary"><div><b id="profileStudentCount">0</b><span>Students</span></div><div><b id="profileCourseCount">0</b><span>Courses</span></div><div><b id="profileCertificateCount">0</b><span>Certificates</span></div></div>
              <nav class="profile-quick-links" aria-label="Admin shortcuts"><a href="#" data-open-view="students">Students <span aria-hidden="true">→</span></a><a href="#" data-open-view="courses">Courses <span aria-hidden="true">→</span></a><a href="#" data-open-view="certificates">Certificates <span aria-hidden="true">→</span></a></nav>
              <a class="profile-settings" href="settings.html" data-open-view="settings"><span aria-hidden="true">⚙</span> Settings</a>
              <a class="profile-signout" href="../../student/html/index.html"><span aria-hidden="true">↪</span> Exit admin area</a>
            </section>
          </div>
        </div>
      </header>`;
  function createAdminTopbar(title) {
    const header = render(adminTopbarMarkup);
    header.querySelector('#pageTitle').textContent = title;
    for (const link of header.querySelectorAll('a[data-open-view]')) {
      link.href = adminUrl(link.dataset.openView);
    }
    header.querySelector('.profile-signout').href = studentHome();
    return header;
  }
  const studentControls = new WeakMap();

  function connectStudent(root = document) {
    const shell = root.querySelector('#studentShell');
    const sidebar = shell?.querySelector('#studentSidebar');
    const pin = sidebar?.querySelector('#sidebarPin');
    const toggle = shell?.querySelector('#sidebarToggle');
    const backdrop = root.querySelector('#sidebarBackdrop');
    if (!pin || !toggle || !backdrop || !shell.isConnected) return;
    if (studentControls.has(shell)) {
      studentControls.get(shell)();
      return;
    }

    const desktop = window.matchMedia('(min-width: 821px)');
    const pinState = sidebarPin('aotmsSidebarPinned', '1', '0');
    let pinned = pinState.pinned;
    let drawer = false;

    function update() {
      shell.classList.toggle('sidebar-pinned', pinned);
      shell.classList.toggle('sidebar-open', drawer);
      sidebar.inert = !desktop.matches && !drawer;
      backdrop.hidden = !drawer;
      reflectDrawer(toggle, drawer, 'dashboard menu');
      reflectPin(pin, pinned, 'sidebar');
    }
    function closeDrawer(restoreFocus) {
      if (!drawer) return;
      drawer = false;
      update();
      if (restoreFocus) toggle.focus();
    }

    toggle.addEventListener('click', () => {
      drawer = !drawer && !desktop.matches;
      update();
      if (drawer) sidebar.querySelector('.student-nav-link')?.focus();
    });
    pin.addEventListener('click', () => {
      pinned = !pinned;
      pinState.store(pinned);
      update();
    });
    backdrop.addEventListener('click', () => closeDrawer(true));
    sidebar.addEventListener('click', (event) => {
      if (event.target.closest('a[href]')) closeDrawer(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeDrawer(true);
    });
    desktop.addEventListener('change', () => { drawer = false; update(); });
    studentControls.set(shell, update);
    update();
  }

  return { mount, connectStudent, createAdminSidebar, createAdminTopbar, adminPages, adminUrl, studentHome };
})();
````

## D:\Atoms projects\lms-html\frontend\student\js\dashboard-search.js

````javascript
(() => {
  const wrap = document.querySelector('#siteSearchWrap');
  const button = document.querySelector('#siteSearchButton');
  const panel = document.querySelector('#siteSearchPanel');
  const input = document.querySelector('#siteSearchInput');
  const results = document.querySelector('#siteSearchResults');
  const caption = document.querySelector('#siteSearchCaption');
  const empty = document.querySelector('#siteSearchEmpty');
  const status = document.querySelector('#siteSearchStatus');
  if (!wrap || !button || !panel || !input || !results || !caption || !empty || !status) return;

  const pages = [
    ['Dashboard overview', 'Your learning space', 'dashboard.html', '◫', 'home overview progress'],
    ['My courses', 'Continue your enrolled courses', 'my-courses.html', '▤', 'learning enrolled course'],
    ['All courses', 'Browse the course catalogue', 'courses.html', '▦', 'catalogue browse courses'],
    /* [CHANGED] Study Plan search result. */
    ['Study Plan', 'Your next study task and weekly sessions', 'study-planner.html', '◷', 'plan schedule goals activity'],
    ['Certificates', 'View your earned certificates', 'certificates.html', '✧', 'certificate achievement award'],
    ['Settings', 'Manage your profile and preferences', 'settings.html', '⚙', 'account theme password'],
    ['Verify certificate', 'Open certificate lookup', 'verify.html', '✓', 'verification credential'],
    ['About AOTMS', 'How the learning platform works', 'index.html#about', 'i', 'about platform information'],
    ['Log in', 'Access your account', 'login.html', '↪', 'sign in account'],
    ['Create an account', 'Join AOTMS as a student', 'signup.html', '+', 'register signup student']
  ];

  const render = (query = '') => {
    const q = query.trim().toLowerCase();
    const matches = pages.filter(([title, detail, , , terms]) => `${title} ${detail} ${terms}`.toLowerCase().includes(q)).slice(0, 8);
    results.replaceChildren(...matches.map(([title, detail, href, icon]) => {
      const link = document.createElement('a');
      link.className = 'site-search-result';
      link.href = href;
      link.setAttribute('role', 'listitem');
      const badge = document.createElement('span');
      badge.className = 'site-search-result-icon';
      badge.setAttribute('aria-hidden', 'true');
      badge.textContent = icon;
      const copy = document.createElement('span');
      const name = document.createElement('b');
      const sub = document.createElement('small');
      name.textContent = title;
      sub.textContent = detail;
      copy.append(name, sub);
      const arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '→';
      link.append(badge, copy, arrow);
      return link;
    }));
    caption.textContent = q ? 'SEARCH RESULTS' : 'QUICK LINKS';
    empty.hidden = matches.length > 0;
    status.textContent = `${matches.length} ${matches.length === 1 ? 'result' : 'results'}`;
  };

  const setOpen = (open, restoreFocus = false) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      render(input.value);
      requestAnimationFrame(() => input.focus());
    } else if (restoreFocus) button.focus();
  };

  render();
  button.addEventListener('click', () => setOpen(panel.hidden));
  input.addEventListener('input', () => render(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      const first = results.querySelector('a');
      if (first) { event.preventDefault(); first.click(); }
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      results.querySelector('a')?.focus();
    }
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false, true);
  });
  document.addEventListener('click', (event) => {
    if (!panel.hidden && !wrap.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === 'Escape' && !panel.hidden) setOpen(false, true);
  });
})();
````

## D:\Atoms projects\lms-html\frontend\student\js\catalogue-portal.js

````javascript
(() => {
  const content = document.querySelector('#view');
  const planner = content?.classList.contains('planner');
  const learning = content?.classList.contains('learning-page');
  try {
    if (!planner && !learning && !sessionStorage.getItem('aotmsStudentName')) return;
  } catch {
    if (!planner && !learning) return;
  }

  const publicHeader = document.querySelector('.site-header');
  if (!content || !publicHeader) return;

  const template = document.createElement('template');
  template.innerHTML = `
  <div class="student-shell" id="studentShell">
    <div data-student-navigation="sidebar"></div>

    <div class="student-main">
      <div data-student-navigation="topbar" data-title="Browse Courses"></div>

    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
  `;
  const portal = template.content;
  const current = planner ? 'study-planner.html' : learning ? 'my-courses.html' : 'courses.html';
  portal.querySelector('[data-student-navigation="sidebar"]').dataset.current = current;
  PortalNavigation.mount(portal);
  if (content.classList.contains('catalogue')) {
    content.querySelector('h1').remove();
    content.classList.add('dashboard-content');
  } else {
    const heading = portal.querySelector('.student-topbar h1');
    const label = document.createElement('p');
    label.className = 'course-topbar-label';
    /* [CHANGED] Match the Study Plan page title. */
    label.textContent = planner ? 'Study Plan' : learning ? 'Course learning' : 'Course details';
    heading.replaceWith(label);
  }
  content.tabIndex = -1;
  portal.querySelector('.student-main').append(content);
  publicHeader.replaceWith(portal);
  PortalNavigation.connectStudent();
  document.querySelector('.site-footer')?.remove();
  document.body.classList.add('dashboard-body', 'student-catalogue');
})();
````

## D:\Atoms projects\lms-html\frontend\student\html\404.html

````html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>404 Page Not Found | AOTMS</title>
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <script src="../js/navigation.js" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=transparent-brand-1">
  <link rel="stylesheet" href="../css/404.css">
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
</head>
<body>
  <a class="skip-link" href="#view">Skip to content</a>
  <div data-student-navigation="public"></div>
  <main class="not-found" id="view" tabindex="-1">
    <div class="not-found-art" aria-hidden="true">
      <span class="not-found-digit">4</span>
      <div class="not-found-ghost-scene">
        <div class="not-found-ghost">
          <span class="not-found-eye"></span>
          <span class="not-found-eye"></span>
          <span class="not-found-mouth"></span>
        </div>
      </div>
      <span class="not-found-digit">4</span>
    </div>
    <h1><span class="not-found-visually-hidden">404 </span>Page not found</h1>
    <p>The page you’re looking for may have moved or the link may be incorrect.</p>
    <div class="not-found-actions">
      <a class="btn btn-primary btn-lg" href="index.html">Go to home <span aria-hidden="true">→</span></a>
      <a class="btn btn-outline btn-lg" href="courses.html">Browse courses</a>
    </div>
  </main>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\certificates.html

````html
<!doctype html>
<html lang="en" data-session-pending data-requires-student>
<head>
  <link rel="stylesheet" href="../css/session-loading.css?v=1">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <title>Certificates | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=transparent-brand-1">
  <link rel="stylesheet" href="../../shared/css/dashboard.css?v=loading-2">
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <script src="../js/dashboard.js?v=portal-navigation-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../js/dashboard-search.js?v=study-plan-2" defer></script>
  <link rel="stylesheet" href="../css/certificates.css?v=download-formats-1">
  <script src="../js/certificate-records.js?v=gallery-2" defer></script>
  <script src="../js/certificates.js?v=download-formats-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=study-plan-2" defer></script>
  <script src="../../shared/js/course-api.js?v=cloud-progress-1"></script>
</head>
<body class="dashboard-body">
  <section class="student-session-loading" aria-labelledby="sessionLoadingTitle">
    <h1 id="sessionLoadingTitle">Opening your learning space</h1>
    <p role="status">Checking your session…</p>
    <div class="student-session-skeleton" aria-hidden="true"></div>
    <noscript><p>Enable JavaScript to sign in and use the student portal.</p></noscript>
  </section>
  <a class="skip-link" href="#view">Skip to content</a>
  <div class="student-shell" id="studentShell">
    <div data-student-navigation="sidebar" data-current="certificates.html"></div>

    <div class="student-main">
      <div data-student-navigation="topbar" data-current="certificates.html" data-title="Certificates"></div>

      <main class="dashboard-content certificate-library" id="view" tabindex="-1">
        <div class="certificate-heading">
          <div>
            <p class="certificate-kicker">Achievements</p>
            <h2>My certificates</h2>
            <p>View, download, and share certificates for courses you’ve completed.</p>
          </div>
          <a class="text-link" href="verify.html">Public verification <span aria-hidden="true">→</span></a>
        </div>
        <dl class="certificate-summary">
          <div><dt>Certificates earned</dt><dd id="certificateCount">—</dd></div>
          <div><dt>Course types</dt><dd id="certificateTypes">—</dd></div>
          <div><dt>Latest issued</dt><dd id="certificateLatest">—</dd></div>
        </dl>
        <div class="certificate-filters">
          <label class="sr-only" for="certificateSearch">Search certificates by course or ID</label>
          <input id="certificateSearch" type="search" placeholder="Search certificates by course or ID">
          <label class="sr-only" for="certificateType">Filter by course type</label>
          <select id="certificateType"><option value="">All course types</option></select>
        </div>
        <div class="certificate-grid" id="certificateGrid"></div>
        <p class="certificate-empty" id="certificateEmpty" hidden></p>
        <p class="sr-only" id="certificateResults" role="status"></p>
        <noscript><p>Enable JavaScript to view the certificate gallery.</p></noscript>
      </main>
    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
  <dialog class="certificate-preview" id="certificatePreview" aria-labelledby="previewTitle">
    <form method="dialog" class="certificate-preview-header">
      <h2 id="previewTitle"></h2>
      <button type="submit" class="icon-btn" aria-label="Close certificate preview" autofocus>×</button>
    </form>
    <img id="previewImage" width="1200" height="840" alt="">
    <dl class="certificate-metadata">
      <div><dt>Certificate ID</dt><dd id="previewId"></dd></div>
      <div><dt>Issuer</dt><dd>AOTMS Global Pvt. Ltd.</dd></div>
      <div><dt>Completed</dt><dd id="previewDate"></dd></div>
    </dl>
    <p class="certificate-sample-note" id="previewSample">Sample credential for the frontend demo.</p>
    <div class="certificate-actions">
      <details class="certificate-download" id="certificateDownload">
        <summary class="btn btn-primary">Download <span aria-hidden="true">▾</span></summary>
        <div class="certificate-download-formats" aria-label="Download format" role="group">
          <a data-download-format="png" download>PNG</a>
          <a data-download-format="pdf" download>PDF</a>
        </div>
      </details>
      <a class="btn btn-outline" href="https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME" target="_blank" rel="noopener noreferrer">Add to LinkedIn</a>
    </div>
  </dialog>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\course.html

````html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <title>Course | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=course-speed-1">
  <link rel="stylesheet" href="../../shared/css/dashboard.css?v=loading-2">
  <link rel="stylesheet" href="../../shared/css/course.css?v=portal-shell-1">
  <link rel="stylesheet" href="../../shared/css/courses.css?v=course-cards-2">
  <link rel="stylesheet" href="../../shared/css/course-content.css?v=editor-sections-2">
  <link rel="stylesheet" href="../../shared/css/python-course.css?v=course-info-20261203">
  <script src="../js/catalogue-portal.js?v=portal-navigation-1" defer></script>
  <script src="../js/dashboard.js?v=portal-navigation-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../js/dashboard-search.js?v=study-plan-2" defer></script>
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=loading-2" defer></script>
</head>
<body class="dashboard-body">
  <div data-course-layout></div>
  <script src="../../shared/js/course-page-layout.js?v=course-speed-1"></script>
  <script src="../../shared/js/course-api.js?v=cloud-progress-1"></script>
  <script src="../../shared/js/course-authoring.js?v=db-courses-1"></script>
  <!-- [NEW] Browser-local enrollment for the working frontend flow. -->
  <script src="../../shared/js/course-access.js?v=db-courses-1"></script>
  <script src="../../shared/js/course-content.js?v=cover-video-1"></script>
  <script src="../../shared/js/course-details.js?v=db-courses-1"></script>
  <script src="../../shared/js/course-cards.js?v=rupee-prices-1"></script>
  <script src="../../shared/js/python-curriculum.js?v=preview-access-1"></script>
  <script src="../../shared/js/course-page.js?v=course-speed-1"></script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\courses.html

````html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <title>All courses | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=course-speed-1">
  <link rel="stylesheet" href="../css/index.css?v=transparent-footer-logo">
  <link rel="stylesheet" href="../../shared/css/courses.css?clickable-cards-1">
  <link rel="stylesheet" href="../../shared/css/dashboard.css?v=loading-2">
  <script src="../js/catalogue-portal.js?v=portal-navigation-1" defer></script>
  <script src="../js/dashboard.js?v=portal-navigation-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../js/dashboard-search.js?v=study-plan-2" defer></script>
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <script src="../../shared/js/course-cards.js?v=rupee-prices-1" defer></script>
  <script src="../../shared/js/course-authoring.js?v=db-courses-1" defer></script>
  <script src="../js/courses.js?v=course-speed-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=loading-2" defer></script>
  <script src="../../shared/js/course-api.js?v=cloud-progress-1"></script>
</head>
<body>

  <a class="skip-link" href="#view">Skip to content</a>
  <div data-student-navigation="public" data-current="courses.html"></div>
  <main class="catalogue" id="view">
    <h1>All courses</h1>
    <form class="catalogue-filters" aria-label="Course filters" role="search">
        <input name="search" type="search" placeholder="Search courses" aria-label="Search courses">
        <select name="category" aria-label="Category">
          <option value="">Category</option>
          <option value="Programming">Programming</option>
          <option value="Cloud">Cloud</option>
          <option value="Aptitude">Aptitude</option>
          <option value="Web development">Web development</option>
          <option value="Databases">Databases</option>
        </select>
        <select name="free-paid" aria-label="Free / Paid">
          <option value="">Free / Paid</option>
          <option value="free">Free</option>
          <option value="paid">Paid</option>
        </select>
        <select name="price" aria-label="Price">
          <option value="">Price</option>
          <option value="low">Low to high</option>
          <option value="high">High to low</option>
        </select>
        <select name="difficulty" aria-label="Difficulty">
          <option value="">All levels</option>
          <option value="Beginner">Beginner</option>
          <option value="Intermediate">Intermediate</option>
        </select>
        <select name="sort" aria-label="Sort courses">
          <option value="">Newest</option>
          <option value="name">Name A–Z</option>
        </select>
    </form>
    <p class="catalogue-empty" role="status"></p>
    <div class="course-grid" id="courseGrid"><div class="course-card-placeholder" aria-hidden="true"><span></span><span></span><span></span></div></div>
  </main>
  <footer class="site-footer">
    <div class="site-footer-inner">
      <div class="footer-brand">
        <a class="brand" href="index.html" aria-label="AOTMS home"><span class="nav-brand-logo"><img class="brand-wordmark" src="../../shared/assets/aotms-logo.png" width="720" height="183" alt="AOTMS Global Pvt. Ltd."><span class="nav-brand-emblem" aria-hidden="true"></span></span></a>
        <p>Practical, project-based courses with progress tracking, timed assessments and verifiable certificates.</p>
      </div>
      <nav class="footer-col" aria-labelledby="footer-explore">
        <h2 id="footer-explore">Explore</h2>
        <a href="courses.html">All courses</a>
        <a href="verify.html">Verify a certificate</a>
        <a href="index.html#about">How it works</a>
      </nav>
      <nav class="footer-col" aria-labelledby="footer-account">
        <h2 id="footer-account">Account</h2>
        <a href="login.html">Log in</a>
        <a href="signup.html">Create account</a>
        <a href="mailto:support@aotms.in">support@aotms.in</a>
      </nav>
    </div>
    <div class="footer-base">
      <span>© 2026 AOTMS. Learning platform.</span>
    </div>
  </footer>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\dashboard.html

````html
<!doctype html>
<html lang="en" data-session-pending data-requires-student>
<head>
  <link rel="stylesheet" href="../css/session-loading.css?v=1">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <title>Student dashboard | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=transparent-brand-1">
  <link rel="stylesheet" href="../../shared/css/dashboard.css?v=restored-layout-1">
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <script src="../js/certificate-records.js?v=gallery-2" defer></script>
  <script src="../js/dashboard.js?v=restored-layout-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../js/dashboard-search.js?v=study-plan-2" defer></script>
  <!-- [CHANGED] Read the new study plan summary. -->
  <script src="../js/dashboard-study-plan.js?v=1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=study-plan-2" defer></script>
  <script src="../../shared/js/course-api.js?v=restored-layout-1"></script>
</head>
<body class="dashboard-body">
  <section class="student-session-loading" aria-labelledby="sessionLoadingTitle">
    <h1 id="sessionLoadingTitle">Opening your learning space</h1>
    <p role="status">Checking your session…</p>
    <div class="student-session-skeleton" aria-hidden="true"></div>
    <noscript><p>Enable JavaScript to sign in and use the student portal.</p></noscript>
  </section>
  <a class="skip-link" href="#view">Skip to content</a>
  <div class="student-shell" id="studentShell">
    <div data-student-navigation="sidebar" data-current="dashboard.html"></div>

    <div class="student-main">
      <div data-student-navigation="topbar" data-current="dashboard.html" data-title="Dashboard"></div>

      <main class="dashboard-content" id="view">
        <section class="welcome-panel" aria-labelledby="welcomeTitle">
          <div class="welcome-copy">
            <span class="eyebrow">A NEW DAY TO LEARN</span>
            <h2 id="welcomeTitle">Welcome back, <span id="welcomeName">Student</span> <span class="wave" aria-hidden="true">✦</span></h2>
            <p>You’re building great momentum. Pick up where you left off and keep moving toward your goals.</p>
            <a class="btn btn-primary welcome-cta" href="#my-courses">Continue learning <span aria-hidden="true">→</span></a>
          </div>
          <a class="welcome-progress-card" data-welcome-progress href="courses.html">
            <span class="welcome-progress-heading">YOUR COURSE PROGRESS <span class="progress-spark" aria-hidden="true">✦</span></span>
            <strong class="welcome-progress-value"><b data-progress-percent>—</b><span data-percent-unit hidden>%</span></strong>
            <h3 data-progress-title>No active course</h3>
            <div class="welcome-progress-track" role="progressbar" aria-label="Course progress" aria-valuemin="0" aria-valuemax="100"><i></i></div>
            <p data-progress-caption>Browse courses to get started</p>
          </a>
        </section>
        <section class="stat-grid" aria-label="Learning summary">
          <div class="stat-card"><span class="stat-icon amber-icon" aria-hidden="true">▤</span><span class="stat-label">Enrolled courses</span><strong id="dashboardEnrollments">—</strong><small class="stat-foot" id="dashboardActive">Your courses</small></div>
          <div class="stat-card"><span class="stat-icon lilac-icon" aria-hidden="true">◷</span><span class="stat-label">Study time this week</span><strong><span id="dashboardStudyTime">0</span> <small>hrs</small></strong><small class="stat-foot">Completed study and revision sessions</small></div>
          <div class="stat-card"><span class="stat-icon green-icon" aria-hidden="true">✓</span><span class="stat-label">Lessons completed</span><strong id="dashboardLessons">—</strong><small class="stat-foot">Across all your courses</small></div>
          <div class="stat-card"><span class="stat-icon peach-icon" aria-hidden="true">✧</span><span class="stat-label">Certificates earned</span><strong id="dashboardCertificates">0</strong><small class="stat-foot" id="dashboardCertificateTypes">No certificates yet</small></div>
        </section>
        <section class="dashboard-grid" id="my-courses" aria-label="Your learning">
          <div class="panel">
            <div class="panel-heading"><div><span class="section-kicker">PICK UP WHERE YOU LEFT OFF</span><h2>Continue learning</h2></div><a class="text-link" href="my-courses.html">View my courses <span aria-hidden="true">→</span></a></div>
            <div class="learning-list" data-dashboard-courses></div>
            <p data-dashboard-course-status role="status">Loading courses…</p>
          </div>
          <div class="panel">
            <div class="panel-heading"><div><span class="section-kicker">YOUR WEEK AT A GLANCE</span><h2>Study activity</h2></div><a class="chart-period" href="study-planner.html">This week <span aria-hidden="true">⌄</span></a></div>
            <div class="activity-total"><strong><span id="activityHours">0</span> <small>hrs</small></strong><span id="activityStatus">No completed sessions this week</span></div>
            <div class="activity-chart" aria-label="Completed study time by day" role="group">
              <div class="chart-y-labels" aria-hidden="true"><span>3h</span><span>2h</span><span>1h</span><span>0</span></div>
              <div class="chart-bars" id="dashboardActivityBars"></div>
            </div>
            <div class="chart-legend"><span><i aria-hidden="true"></i> Study time</span></div>
          </div>
        </section>
        <section class="dashboard-grid lower-grid" aria-label="Goals and achievements">
          <div class="panel" id="study-planner">
            <div class="panel-heading"><div><span class="section-kicker">SMALL STEPS, BIG PROGRESS</span><h2>This week’s goals</h2></div><span class="goal-badge" id="dashboardGoalCount">0 of 0 done</span></div>
            <p id="plannerSummary">Loading your next study task…</p><a class="text-link" href="study-planner.html">Open Study Plan <span aria-hidden="true">→</span></a>
            <div class="goal-list" id="dashboardGoals"></div>
          </div>
          <div class="panel">
            <div class="panel-heading"><div><span class="section-kicker">MILESTONES THAT MATTER</span><h2>Recent achievement</h2></div><span class="achievement-spark" aria-hidden="true">✦</span></div>
            <div class="achievement-content"><span class="achievement-medal" aria-hidden="true">★</span><div>
              <span class="section-kicker">CERTIFICATES</span>
              <h3 id="dashboardAchievement">No achievements yet</h3>
              <p>Earn certificates by completing eligible courses.</p>
              <a class="text-link" href="certificates.html">View certificates <span aria-hidden="true">→</span></a>
            </div></div>
          </div>
        </section>
        <footer class="dashboard-footer"><span>Keep showing up. You’re doing great.</span><span>© 2026 AOTMS · <a href="index.html#about">Learn without limits</a></span></footer>
      </main>
    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\index.html

````html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <title>Learn without limits | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <script>document.documentElement.classList.add('landing-loading');</script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=course-speed-1">
  <link rel="stylesheet" href="../css/index.css?v=hero-card-hover-1">
  
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <script src="../js/index.js?v=verify-page-1" defer></script>
  <script src="../js/page-loader.js?v=landing-refresh-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
  <script src="../../shared/js/course-api.js?v=cloud-progress-1"></script>
</head>
<body>
  <div class="site-loader is-dismissed" id="siteLoader" aria-hidden="true"><div class="site-loader-panel site-loader-panel-left"></div><div class="site-loader-panel site-loader-panel-right"></div><div class="site-loader-brand"><img class="loader-wordmark" src="../../shared/assets/aotms-logo.png" width="720" height="183" alt="AOTMS"></div></div>

  <a class="skip-link" href="#view">Skip to content</a>
  <div data-student-navigation="public" data-current="index.html"></div>
  <main id="view">
  <section class="hero">
    <div class="hero-inner">
      <div>
        <span class="eyebrow">Learn without limits</span>
        <h1 class="hero-title">Build real skills.<br><span class="accent">Earn real proof.</span></h1>
        <p class="hero-text">Structured courses, hands-on lessons and timed assessments in one portal. Track progress, take notes, and earn verifiable certificates when you pass.</p>
        <div class="hero-actions">
          <a class="btn btn-primary btn-lg" href="signup.html">Create free account <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16"/><path d="m14 6 6 6-6 6"/></svg></a>
          <a class="btn btn-outline btn-lg" href="courses.html">Browse courses</a>
        </div>
        <p class="hero-note">Already have an account? <a href="login.html">Log in</a></p>
        </div>
      <div class="hero-art">
        <div class="art-float top"><span class="float-icon"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="5"/><path d="M8.5 12.5 7 22l5-3 5 3-1.5-9.5"/></svg></span><div><b>Certificate earned</b><div class="tiny muted">Verifiable online</div></div></div>
        <div class="mock-window" aria-hidden="true">
    <div class="mock-bar"><span class="mock-dot"></span><span class="mock-dot"></span><span class="mock-dot"></span><span class="mock-url">aotms.in/student/overview</span></div>
    <div class="mock-body">
      <div class="mock-greeting">My learning</div>
      <div class="mock-title">Welcome, students</div>
      <div class="mock-stats">
        <div class="mock-stat"><b>3</b><small>Courses</small></div>
        <div class="mock-stat"><b>64%</b><small>Progress</small></div>
        <div class="mock-stat"><b>1</b><small>Certificate</small></div>
      </div>
      <div class="mock-course">
        <div class="mock-thumb"></div>
        <div class="mock-course-body">
          <b>Web Development Foundations</b>
          <small>6 lessons · Beginner</small>
          <div class="progress mt-8"><span style="width:68%"></span></div>
        </div>
      </div>
      <div class="mock-course">
        <div class="mock-thumb slate"></div>
        <div class="mock-course-body">
          <b>Python Programming</b>
          <small>14 lessons · Advanced</small>
          <div class="progress mt-8"><span style="width:32%"></span></div>
        </div>
      </div>
    </div>
  </div>
        <div class="art-float bottom"><span class="float-icon"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8 12 2.6 2.6L16.5 9"/></svg></span><div><b>Lesson completed</b><div class="tiny muted">Progress saved automatically</div></div></div>
      </div>
    </div>
  </section>

  <section class="section" id="courses">
    <div class="container">
      <div class="section-head">
        <div>
          <span class="eyebrow">Popular learning paths</span>
          <div class="catalogue-heading"><h2>Explore the catalogue</h2><a class="btn btn-outline" href="courses.html">All courses</a></div>
          <p>Every course includes structured modules, previewable lessons and practice assessments.</p>
        </div>
        
      </div>
      <div class="course-grid" data-featured-courses><div class="course-card-placeholder" aria-hidden="true"><span></span><span></span><span></span></div></div>
      <p data-featured-status role="status">Loading courses…</p>
    </div>
  </section>

  <section class="section tint" id="about">
    <div class="container">
      <div class="section-head">
        <div>
          <span class="eyebrow">Everything in one place</span>
          <h2>Learn, practise, achieve — repeat</h2>
          <p>A complete learning loop designed for students, with an admin workspace to run the whole platform.</p>
        </div>
      </div>
      <div class="feature-grid">
        <div class="feature-card"><div class="feature-icon"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></div><h3>Structured lessons</h3><p>Modules, video lessons, written notes and downloadable resources with resumable progress.</p></div>
        <div class="feature-card"><div class="feature-icon"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2h6a1 1 0 0 1 1 1v2H8V3a1 1 0 0 1 1-1z"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="M9 16h4"/></svg></div><h3>Timed assessments</h3><p>Practice quizzes and final exams with randomization, attempt limits and instant server-side grading.</p></div>
        <div class="feature-card"><div class="feature-icon"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 15v3"/><path d="M12 9v9"/><path d="M17 5v13"/></svg></div><h3>Visible progress</h3><p>Completion percentages, continue-learning shortcuts and a full history of exam results.</p></div>
        <div class="feature-card"><div class="feature-icon"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg></div><h3>Verifiable certificates</h3><p>Certificates are issued automatically on completion and can be checked by anyone with the ID.</p></div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="container">
      <div class="cta-band">
        <div>
          <h2>Start learning today</h2>
          <p>Create a student account, browse the catalogue and enroll in a free course in under a minute.</p>
        </div>
        <a class="btn btn-primary btn-lg" href="signup.html">Get started free <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16"/><path d="m14 6 6 6-6 6"/></svg></a>
      </div>
    </div>
  </section>
</main>
  <footer class="site-footer">
    <div class="site-footer-inner">
      <div class="footer-brand">
        <a class="brand" href="index.html" aria-label="AOTMS home"><span class="nav-brand-logo"><img class="brand-wordmark" src="../../shared/assets/aotms-logo.png" width="720" height="183" alt="AOTMS Global Pvt. Ltd."><span class="nav-brand-emblem" aria-hidden="true"></span></span></a>
        <p>Practical, project-based courses with progress tracking, timed assessments and verifiable certificates.</p>
      </div>
      <nav class="footer-col" aria-labelledby="footer-explore">
        <h2 id="footer-explore">Explore</h2>
        <a href="courses.html">All courses</a>
        <a href="verify.html">Verify a certificate</a>
        <a href="#about">How it works</a>
      </nav>
      <nav class="footer-col" aria-labelledby="footer-account">
        <h2 id="footer-account">Account</h2>
        <a href="login.html">Log in</a>
        <a href="signup.html">Create account</a>
        <a href="mailto:support@aotms.in">support@aotms.in</a>
      </nav>
    </div>
    <div class="footer-base">
      <span>© 2026 AOTMS. Learning platform.</span>
    </div>
  </footer>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\learning.html

````html
<!doctype html>
<!-- [CHANGED] Shared learning template; no duplicated student/editor lesson markup. -->
<html lang="en" data-session-pending data-requires-student>
<head>
  <link rel="stylesheet" href="../css/session-loading.css?v=1">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Course learning | AOTMS</title>
<link rel="icon" href="../../shared/assets/logo-icon.png">
<script src="../../shared/js/theme-init.js"></script>
<link rel="stylesheet" href="../../shared/css/common.css">
<link rel="stylesheet" href="../../shared/css/dashboard.css?v=loading-2">
<link rel="stylesheet" href="../../shared/css/course.css">
<link rel="stylesheet" href="../../shared/css/course-content.css">
<link rel="stylesheet" href="../../shared/css/course-learning-layout.css">
<link rel="stylesheet" href="../../shared/css/course-learning-shared.css">
<script src="../../shared/js/theme-toggle.js" defer></script>
<script src="../js/dashboard.js" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
<script src="../js/dashboard-search.js?v=study-plan-2" defer></script>
<script src="../js/navigation.js" defer></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=study-plan-2" defer></script>
</head>
<body class="dashboard-body">
  <section class="student-session-loading" aria-labelledby="sessionLoadingTitle">
    <h1 id="sessionLoadingTitle">Opening your learning space</h1>
    <p role="status">Checking your session…</p>
    <div class="student-session-skeleton" aria-hidden="true"></div>
    <noscript><p>Enable JavaScript to sign in and use the student portal.</p></noscript>
  </section>
<a class="skip-link" href="#view">Skip to course content</a>
<div class="student-shell" id="studentShell">
<div data-student-navigation="sidebar" data-current="my-courses.html"></div>
<div class="student-main">
<div data-student-navigation="topbar" data-title="Course learning"></div>
<main id="view" class="dashboard-content l-content learning-page" tabindex="-1"></main>
</div></div>
<button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
<!-- [CHANGED] Load the updated Study Plan labels. -->
<script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
<script src="../../shared/js/course-api.js?v=cloud-progress-1"></script>
<script src="../../shared/js/course-authoring.js?v=db-courses-1"></script>
<script src="../../shared/js/course-access.js?v=db-courses-1"></script>
<script src="../../shared/js/course-content.js"></script>
<script src="../../shared/js/course-details.js?v=db-courses-1"></script>
<script src="../../shared/js/python-curriculum.js"></script>
<script src="../../shared/js/course-assessment.js"></script>
<script src="../../shared/js/course-assessment-player.js?v=db-courses-1"></script>
<script src="../../shared/js/course-code-player.js"></script>
<script src="../../shared/js/course-learning.js?v=study-plan-2"></script>
<script src="../js/course-learning-page.js?v=cloud-progress-1"></script>
</body></html>
````

## D:\Atoms projects\lms-html\frontend\student\html\login.html

````html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <title>Log in | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=transparent-brand-1">
  <link rel="stylesheet" href="../css/login.css?v=recovery-1">
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <script src="../js/password-visibility.js?v=1" defer></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/login.js?v=auth-10" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
</head>
<body>

  <a class="skip-link" href="#view">Skip to content</a>

  <div data-student-navigation="public" data-current="login.html"></div>
  <main id="view"><div class="auth-page">
    <aside class="auth-aside">
    <h2>Welcome back.</h2>
    <p>Sign in to continue your courses, attempt exams and collect certificates.</p>
    <div class="auth-points">
      <div class="auth-point"><span class="tick"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg></span> Learn at your own pace with resumable lessons</div>
      <div class="auth-point"><span class="tick"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg></span> Practise with quizzes and timed final exams</div>
      <div class="auth-point"><span class="tick"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg></span> Earn certificates that anyone can verify</div>
      <div class="auth-point"><span class="tick"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg></span> Track notes, bookmarks and results in one place</div>
    </div>
    <div class="auth-quote">“The best learning platform is the one you actually come back to.”</div>
  </aside>
    <div class="auth-main">
      <div class="auth-card">
        <h1>Log in</h1>
        <p>Use your registered email address and password.</p>

        <p id="demoDeletionStatus" role="status"></p>
        <form id="loginForm" method="post">
          <p id="loginStatus" class="reset-message" aria-live="polite"></p>
          <div class="form-field"><label for="loginEmail">Email address <span class="req">*</span></label><input id="loginEmail" name="email" type="email" autocomplete="email" required placeholder="you@example.com"></div>
          <div class="form-field"><label for="loginPassword">Password <span class="req">*</span></label><div class="password-input-wrap"><input id="loginPassword" name="password" type="password" autocomplete="current-password" required placeholder="Your password"><button class="password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="eye-slash" d="M3 3l18 18"/></svg></button></div></div>
          <button class="btn-link forgot-password" id="forgotPassword" type="button" aria-haspopup="dialog">Forgot password?</button>
          <div class="form-error preview-status" role="status" id="loginError"></div>
          <button class="btn btn-primary btn-block btn-lg" type="submit" disabled>Log in <svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16"/><path d="m14 6 6 6-6 6"/></svg></button>
        </form>
        <div class="auth-switch">New here? <a href="signup.html">Create a student account</a></div>
      </div>
    </div>
  </div></main>
  <dialog class="password-dialog recovery-card" id="passwordDialog"
      aria-labelledby="passwordDialogTitle" aria-describedby="passwordDialogDescription">
    <button class="password-dialog-close icon-btn" id="passwordDialogClose" type="button"
        aria-label="Close password reset">×</button>
    <div class="recovery-icon" id="recoveryLock"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg></div>
    <div class="recovery-icon recovery-icon-success" id="recoveryMail" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M11 19H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v3M4 7l8 6 8-6m-6 10 2 2 5-5"/></svg></div>
    <h2 id="passwordDialogTitle">Forgot password?</h2>
    <p id="passwordDialogDescription">No worries! Enter your registered email address and we'll send you a link to reset your password.</p>

    <form id="resetEmailForm" method="post" novalidate>
      <div class="form-field">
        <label for="resetEmail">Email address</label>
        <div class="recovery-email-input">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>
          <input id="resetEmail" name="email" type="email" autocomplete="email" required
              maxlength="254" placeholder="Enter your email address" aria-describedby="resetEmailError">
        </div>
        <p class="reset-message is-error" id="resetEmailError" aria-live="polite"></p>
      </div>
      <button class="btn btn-primary btn-block" type="submit">
        <span class="recovery-spinner" aria-hidden="true" hidden></span><span id="resetSendLabel">Send reset link</span>
      </button>
      <button class="btn-link recovery-back" id="cancelReset" type="button">Back to login</button>
    </form>

    <section id="resetEmailSent" hidden>
      <p class="recovery-address" id="resetDestination"></p>
      <button class="btn btn-primary btn-block" id="returnFromRecovery" type="button">Back to login</button>
      <p class="recovery-resend">
        Didn't receive the email?
        <button class="btn-link" id="resendResetLink" type="button" disabled>Resend link</button>
        <span id="resetCooldown"></span>
      </p>
    </section>
    <p class="reset-message recovery-feedback" id="resetFeedback" role="status"></p>
  </dialog>

  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\my-courses.html

````html
<!doctype html>
<html lang="en" data-session-pending data-requires-student>
<head>
  <link rel="stylesheet" href="../css/session-loading.css?v=1">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <title>My courses | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=transparent-brand-1">
  <link rel="stylesheet" href="../../shared/css/dashboard.css?v=loading-2">
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <script src="../js/dashboard.js?v=portal-navigation-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../js/dashboard-search.js?v=study-plan-2" defer></script>
  <link rel="stylesheet" href="../css/my-courses.css?v=db-course-cards-2">
  <!-- [NEW] Use the same enrollment, curriculum and progress data as the learning page. -->
  <script src="../../shared/js/course-authoring.js?v=db-courses-1" defer></script>
  <script src="../../shared/js/course-access.js?v=db-courses-1" defer></script>
  <script src="../../shared/js/course-details.js?v=db-courses-1" defer></script>
  <script src="../../shared/js/python-curriculum.js" defer></script>
  <script src="../../shared/js/course-learning.js?v=cloud-progress-1" defer></script>
  <script src="../js/my-courses.js?v=loading-2" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=study-plan-2" defer></script>
  <script src="../../shared/js/course-api.js?v=cloud-progress-1"></script>
</head>
<body class="dashboard-body">
  <section class="student-session-loading" aria-labelledby="sessionLoadingTitle">
    <h1 id="sessionLoadingTitle">Opening your learning space</h1>
    <p role="status">Checking your session…</p>
    <div class="student-session-skeleton" aria-hidden="true"></div>
    <noscript><p>Enable JavaScript to sign in and use the student portal.</p></noscript>
  </section>
  <a class="skip-link" href="#view">Skip to content</a>
  <div class="student-shell" id="studentShell">
    <div data-student-navigation="sidebar" data-current="my-courses.html"></div>

    <div class="student-main">
      <div data-student-navigation="topbar" data-current="my-courses.html" data-title="My courses"></div>

      <main class="dashboard-content my-courses-content" id="view" tabindex="-1">
        <section class="panel my-course-panel" aria-labelledby="enrolled-title">
          <div class="my-course-heading">
            <div>
              <h2 id="enrolled-title">Enrolled courses</h2>
              <p>Track your progress across your courses.</p>
            </div>
            <div class="my-course-filters">
              <a class="btn btn-outline btn-sm" href="my-results.html">My Results</a>
              <a class="btn btn-primary btn-sm" href="courses.html">Browse courses <span aria-hidden="true">→</span></a>
            </div>
          </div>
          <div class="my-course-toolbar">
            <div class="my-course-filters" role="group" aria-label="Filter enrolled courses" hidden>
              <button type="button" class="btn btn-sm" data-course-filter="all" aria-pressed="true">All courses</button>
              <button type="button" class="btn btn-sm" data-course-filter="in-progress" aria-pressed="false">In progress</button>
              <button type="button" class="btn btn-sm" data-course-filter="completed" aria-pressed="false">Completed</button>
            </div>
            <p id="myCoursesCount" role="status">Loading courses…</p>
          </div>
          <div class="learning-list"></div>
          <template id="enrolledCourseTemplate"><article class="learning-item" data-course-status="not-started">
                <div class="course-art python-art" aria-hidden="true"><span>Py</span><i></i><b></b></div>
                <div class="learning-info"><div class="learning-meta"><span class="course-tag lilac-tag">PROGRAMMING</span><span>Not started</span></div><h3></h3><div class="progress-row"><div class="progress-track" role="progressbar" aria-label=" progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></div><b>0%</b></div></div>
                <a class="btn btn-outline btn-sm my-course-link" aria-label="Start ">Start course</a>
              </article></template>
          <p class="my-courses-empty" id="myCoursesEmpty" hidden>No completed courses yet.</p>
        </section>
        <footer class="dashboard-footer"><span>© 2026 AOTMS · <a href="index.html#about">Learn without limits</a></span></footer>
      </main>
    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\my-results.html

````html
<!doctype html>
<html lang="en" data-session-pending data-requires-student>
<head>
  <link rel="stylesheet" href="../css/session-loading.css?v=1">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My Results | AOTMS</title>
  <script src="../../shared/js/theme-init.js"></script>
  <link rel="icon" href="../../shared/assets/logo-icon.png">
  <link rel="stylesheet" href="../../shared/css/common.css">
  <link rel="stylesheet" href="../../shared/css/dashboard.css?v=loading-2">
  <link rel="stylesheet" href="../css/my-courses.css">
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2" defer></script>
  <script src="../../shared/js/theme-toggle.js" defer></script>
  <script src="../../shared/js/course-authoring.js?v=db-courses-1" defer></script>
  <script src="../../shared/js/course-access.js?v=db-courses-1" defer></script>
  <script src="../js/my-results.js" defer></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=study-plan-2" defer></script>
  <script src="../../shared/js/course-api.js?v=cloud-progress-1"></script>
</head>
<body class="dashboard-body">
  <section class="student-session-loading" aria-labelledby="sessionLoadingTitle">
    <h1 id="sessionLoadingTitle">Opening your learning space</h1>
    <p role="status">Checking your session…</p>
    <div class="student-session-skeleton" aria-hidden="true"></div>
    <noscript><p>Enable JavaScript to sign in and use the student portal.</p></noscript>
  </section>
  <a class="skip-link" href="#view">Skip to results</a>
  <div class="student-shell" id="studentShell">
    <div data-student-navigation="sidebar" data-current="my-courses.html"></div>
    <div class="student-main">
      <div data-student-navigation="topbar" data-title="My Results"></div>
      <main class="dashboard-content my-courses-content" id="view" tabindex="-1">
        <section class="panel my-course-panel" aria-labelledby="resultsTitle">
          <div class="my-course-heading">
            <div><h2 id="resultsTitle">Quiz and exam results</h2><p>Scores and attempts recorded in this browser.</p></div>
            <a class="btn btn-outline btn-sm" href="my-courses.html">Back to My Courses</a>
          </div>
          <div class="learning-list" id="resultList"></div>
          <p id="noResults" class="my-courses-empty" hidden>No results yet. Complete a quiz or exam to see it here.</p>
        </section>
      </main>
    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\settings.html

````html
<!doctype html>
<html lang="en" data-session-pending data-requires-student>
<head>
  <link rel="stylesheet" href="../css/session-loading.css?v=1">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <title>Settings | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=transparent-brand-1">
  <link rel="stylesheet" href="../../shared/css/dashboard.css?v=loading-2">
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <script src="../js/dashboard.js?v=portal-navigation-1" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../js/dashboard-search.js?v=study-plan-2" defer></script>
  <link rel="stylesheet" href="../css/settings.css?v=account-layout-5">
  <script src="../js/password-visibility.js" defer></script>
  <script src="../js/settings.js?v=account-layout-5" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/student-session.js?v=study-plan-2" defer></script>
  <script src="../../shared/js/course-api.js?v=cloud-progress-1"></script>
</head>
<body class="dashboard-body">
  <section class="student-session-loading" aria-labelledby="sessionLoadingTitle">
    <h1 id="sessionLoadingTitle">Opening your learning space</h1>
    <p role="status">Checking your session…</p>
    <div class="student-session-skeleton" aria-hidden="true"></div>
    <noscript><p>Enable JavaScript to sign in and use the student portal.</p></noscript>
  </section>
  <a class="skip-link" href="#view">Skip to content</a>
  <div class="student-shell" id="studentShell">
    <div data-student-navigation="sidebar" data-current="settings.html"></div>

    <div class="student-main">
      <div data-student-navigation="topbar" data-current="settings.html" data-title="Settings"></div>

      <main class="dashboard-content settings-content" id="view" tabindex="-1">
        <div class="settings-layout">
          <header class="settings-intro">
            <p class="settings-kicker">Account</p>
            <h2>Account settings</h2>
            <p>Manage your profile, appearance and security.</p>
          </header>
          <div class="settings-grid">
            <nav class="settings-nav" aria-label="Account settings">
              <button type="button" data-settings-section="profile" aria-current="true" aria-controls="settings-profile">Profile</button>
              <button type="button" data-settings-section="appearance" aria-controls="settings-appearance">Appearance</button>
              <button type="button" data-settings-section="security" aria-controls="settings-security">Security</button>
              <button type="button" data-settings-section="delete" aria-controls="settings-delete">Delete account</button>
            </nav>
            <div class="settings-section settings-profile" id="settings-profile">
              <section class="panel settings-card" aria-labelledby="photoTitle">
                <header class="settings-card-heading">
                  <div><h2 id="photoTitle">Profile photo</h2><p>Shown on your profile and sidebar.</p></div>
                </header>
                <form id="photoForm">
                  <div class="settings-field-row"><div><strong>Current photo</strong><p id="photoHint" class="settings-hint">JPG, PNG, or WebP, up to 1 MB.</p></div><div class="settings-photo-row">
                  <div class="settings-avatar">
                    <img id="photoPreview" alt="Profile photo preview" hidden>
                    <span id="photoInitial" aria-hidden="true">S</span>
                  </div>
                  <div>
                    <input id="photoInput" type="file" accept="image/png,image/jpeg,image/webp" hidden>
                    <button class="btn btn-outline btn-sm" id="uploadPhoto" type="button" aria-describedby="photoHint">Upload image</button>
                  </div>
                </div>
                </div><div class="settings-save-bar"><button class="btn btn-primary btn-sm" id="savePhoto" disabled>Save changes</button>
                  <p class="settings-feedback" id="photoFeedback" role="status"></p></div>
                </form>
              </section>
            <section class="panel settings-card" aria-labelledby="personalTitle">
              <header class="settings-card-heading">
                <div><h2 id="personalTitle">Personal information</h2><p>Your name and contact details.</p></div>
              </header>
              <form id="personalForm">
                  <div class="form-field"><div><label for="fullName">Full name</label><small id="nameHint">As shown on certificates.</small></div><input id="fullName" aria-describedby="nameHint personalFeedback" name="fullName" autocomplete="name" placeholder="e.g. Maya Patel" required maxlength="100"></div>
                  <div class="form-field"><div><label for="emailAddress">Email address</label><small id="emailHint">Used for login and notices.</small></div><input id="emailAddress" aria-describedby="emailHint" name="email" type="email" autocomplete="email" placeholder="maya.patel@example.com" required maxlength="254"></div>
                  <div class="form-field"><div><label for="mobileNumber">Mobile number</label><small id="mobileHint">Used for verification codes.</small></div><input id="mobileNumber" name="mobile" type="tel" autocomplete="tel" placeholder="+91 00000 00000" maxlength="25" aria-describedby="mobileHint personalFeedback"></div>
                  <div class="settings-save-bar"><button class="btn btn-primary btn-sm" type="submit" disabled>Save changes</button>
                  <p class="settings-feedback" id="personalFeedback" role="status"></p></div>
                </form>
            </section>

            </div>
            <div class="settings-section" id="settings-appearance" hidden>
              <section class="panel settings-card settings-appearance" aria-labelledby="appearanceTitle">
                <header class="settings-card-heading">
                  <span class="settings-section-icon appearance-icon" aria-hidden="true">◐</span>
                  <div><h2 id="appearanceTitle">Appearance</h2><p>Choose how AOTMS looks</p></div>
                </header>
                <div class="form-field">
                  <label for="themePreference">Theme</label>
                  <select id="themePreference"><option value="light">Light</option><option value="dark">Dark</option><option value="system">System Default</option></select>
                </div>
                <p class="settings-feedback" id="themeFeedback" role="status"></p>
              </section>
            </div>
            <div class="settings-section" id="settings-security" hidden>
          <section class="panel settings-card" aria-labelledby="passwordTitle">
            <header class="settings-card-heading">
              <span class="settings-section-icon password-icon" aria-hidden="true">✦</span>
              <div><h2 id="passwordTitle">Change password</h2><p>Keep your account secure</p></div>
            </header>
            <form id="passwordForm">
                <div class="settings-password-fields">
                  <div class="form-field"><label for="currentPassword">Current password</label><div class="password-input-wrap"><input id="currentPassword" aria-describedby="passwordFeedback" type="password" autocomplete="current-password" required><button class="password-toggle settings-password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false"><span aria-hidden="true">Show</span></button></div></div>
                  <div class="form-field"><label for="newPassword">New password</label><div class="password-input-wrap"><input id="newPassword" type="password" autocomplete="new-password" required minlength="8" maxlength="72" aria-describedby="passwordHint"><button class="password-toggle settings-password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false"><span aria-hidden="true">Show</span></button></div></div>
                  <div class="form-field"><label for="confirmPassword">Confirm new password</label><div class="password-input-wrap"><input id="confirmPassword" aria-describedby="passwordFeedback" type="password" autocomplete="new-password" required maxlength="72"><button class="password-toggle settings-password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false"><span aria-hidden="true">Show</span></button></div></div>
                  </div>
                <p class="settings-hint settings-password-hint" id="passwordHint">Your new password must be between 8 and 72 characters.</p>
                <button class="btn btn-primary btn-sm">Change password</button>
                  <p class="settings-feedback" id="passwordFeedback" role="status"></p>
                </form>
          </section>

          <section class="panel settings-card" aria-labelledby="twoFactorTitle">
            <header class="settings-card-heading">
              <span class="settings-section-icon security-icon" aria-hidden="true">⚿</span>
              <div><h2 id="twoFactorTitle">Two-factor authentication</h2><p>An extra layer of security</p></div>
            </header>
            <div class="settings-two-factor">
              <p id="twoFactorHint">Require a verification code when signing in. Turning on two-factor authentication requires your password.</p>
              <div>
                <div class="settings-switch-row">
                  <span id="twoFactorState" aria-hidden="true">Two-factor is Off</span>
                  <button type="button" id="twoFactorSwitch" class="settings-switch" role="switch" aria-checked="false" aria-label="Require a verification code" aria-describedby="twoFactorHint"></button>
                </div>
                <div class="form-field">
                  <label for="deliveryMethod">Send the code to</label>
                  <select id="deliveryMethod" disabled><option value="email">Email</option><option value="mobile">Mobile Number</option></select>
                </div>
                <p class="settings-feedback" id="twoFactorFeedback" role="status"></p>
              </div>
            </div>
          </section>

          <p class="settings-notice">Frontend demo. Use sample information only. Demo password <code>DemoPass123!</code></p>
            </div>
            <div class="settings-section" id="settings-delete" hidden>
          <section class="panel settings-card settings-danger" aria-labelledby="deleteTitle">
            <div>
              <header class="settings-card-heading">
                <span class="settings-section-icon security-icon" aria-hidden="true">!</span>
                <div><h2 id="deleteTitle">Delete account</h2><p>Permanent and irreversible</p></div>
              </header>
              <p><strong>Warning:</strong> Deleting an account may remove all account data. In this demo, it clears the profile and settings saved in this tab.</p>
            </div>
            <button class="btn btn-danger btn-sm" type="button" id="deleteAccount" aria-haspopup="dialog">Delete account</button>
          </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
  <dialog class="settings-dialog" id="unsavedDialog" aria-labelledby="unsavedTitle" aria-describedby="unsavedDescription">
    <h2 id="unsavedTitle">Unsaved changes</h2>
    <p id="unsavedDescription">You haven’t saved your changes in Settings. If you leave this page, those changes will be lost.</p>
    <form class="settings-actions" method="dialog">
      <button class="btn btn-outline btn-sm" value="stay" autofocus>Stay on page</button>
      <button class="btn btn-danger btn-sm" value="leave">Leave without saving</button>
    </form>
  </dialog>

  <dialog class="settings-dialog" id="twoFactorDialog" aria-labelledby="twoFactorDialogTitle">
    <form id="twoFactorForm">
      <h2 id="twoFactorDialogTitle">Enable two-factor authentication</h2>
      <p>Enter your account password to confirm.</p>
      <div class="form-field"><label for="twoFactorPassword">Account password</label><input id="twoFactorPassword" type="password" autocomplete="current-password" required autofocus aria-describedby="twoFactorError"></div>
      <p class="settings-feedback" id="twoFactorError" role="alert"></p>
      <div class="settings-actions"><button class="btn btn-outline btn-sm" type="button" data-close-dialog>Cancel</button><button class="btn btn-primary btn-sm">Enable two-factor authentication</button></div>
    </form>
  </dialog>
  <dialog class="settings-dialog" id="deleteDialog" aria-labelledby="deleteDialogTitle">
    <form id="deleteForm">
      <h2 id="deleteDialogTitle">Delete demo account?</h2>
      <p>This permanently clears the demo profile and security settings saved in this tab. Type <strong>DELETE</strong> to confirm.</p>
      <div class="form-field"><label for="deleteConfirm">Confirmation</label><input id="deleteConfirm" autocomplete="off" required aria-describedby="deleteError"></div>
      <p class="settings-feedback" id="deleteError" role="alert"></p>
      <div class="settings-actions"><button class="btn btn-outline btn-sm" type="button" data-close-dialog autofocus>Cancel</button><button class="btn btn-danger btn-sm">Delete account</button></div>
    </form>
  </dialog>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\signup.html

````html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <title>Create your account | AOTMS</title>
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=transparent-brand-1">
  <link rel="stylesheet" href="../css/signup.css?v=dark-theme-2">
  <script src="../js/navigation.js?v=motion-scope-1" defer></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <script src="../js/password-visibility.js?v=1" defer></script>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2" defer></script>
  <script src="../js/auth-client.js?v=3" defer></script>
  <script src="../js/signup.js?v=auth-3" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
</head>
<body>

  <a class="skip-link" href="#view">Skip to content</a>
  
  <div data-student-navigation="public" data-current="signup.html"></div>
  <main id="view"><div class="auth-page">
    <aside class="auth-aside">
    <h2>Start learning today.</h2>
    <p>Create a free student account and enroll in your first course in under a minute.</p>
    <div class="auth-points">
      <div class="auth-point"><span class="tick"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg></span> Learn at your own pace with resumable lessons</div>
      <div class="auth-point"><span class="tick"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg></span> Practise with quizzes and timed final exams</div>
      <div class="auth-point"><span class="tick"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg></span> Earn certificates that anyone can verify</div>
      <div class="auth-point"><span class="tick"><svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg></span> Track notes, bookmarks and results in one place</div>
    </div>
    <div class="auth-quote">“The best learning platform is the one you actually come back to.”</div>
  </aside>
    <div class="auth-main">
      <div class="auth-card">
        <span class="eyebrow">Student registration</span>
        <h1>Create your account</h1>
        <p>You are signing up as a student. Administrator accounts are provisioned separately.</p>
        <form id="registerForm" method="post">
          <div class="form-field"><label for="regEmail">Email address <span class="req">*</span></label><input id="regEmail" name="email" type="email" autocomplete="email" required placeholder="you@example.com"></div>
          <div class="form-field"><label for="regPassword">Password <span class="req">*</span></label><div class="password-input-wrap"><input id="regPassword" name="password" type="password" autocomplete="new-password" required minlength="8" placeholder="At least 8 characters"><button class="password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="eye-slash" d="M3 3l18 18"/></svg></button></div><small>Use at least 8 characters. A mix of letters, numbers and symbols is recommended.</small></div>
          <div class="form-note">Only student accounts can be created here. Never share your password — administrators will never ask for it.</div>
          <div class="form-error preview-status" role="status" id="registerError"></div>
          <button class="btn btn-primary btn-block btn-lg" type="submit" disabled>Create student account <svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16"/><path d="m14 6 6 6-6 6"/></svg></button>
        </form>
        <div class="auth-switch">Already have an account? <a href="login.html">Log in</a></div>
      </div>
    </div>
  </div></main>
  
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## D:\Atoms projects\lms-html\frontend\student\html\verify.html

````html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Verify a certificate | AOTMS</title>
  <link rel="icon" type="image/png" href="../../shared/assets/logo-icon.png">
  <meta name="theme-color" content="#f1f5f9">
  <script src="../../shared/js/theme-init.js?v=system-theme-1"></script>
  <script src="../../shared/js/theme-toggle.js?v=system-theme-1" defer></script>
  <link rel="stylesheet" href="../../shared/css/common.css?v=transparent-brand-1">
  <link rel="stylesheet" href="../css/index.css">
  <link rel="stylesheet" href="../css/verify.css">
  <script src="../js/navigation.js" defer></script>
  <script src="../js/certificate-records.js?v=gallery-2" defer></script>
  <script src="../js/verify.js?v=gallery-2" defer></script>
<!-- [CHANGED] Load the updated Study Plan labels. -->
  <script src="../../shared/js/portal-navigation.js?v=study-plan-2"></script>
</head>
<body>
  <a class="skip-link" href="#view">Skip to content</a>
  <div data-student-navigation="public" data-current="verify.html"></div>
  <main class="container verification-page" id="view" tabindex="-1">
    <div class="verification-heading">
      <h1>Verify a certificate</h1>
      <p>Enter the certificate ID printed on the AOTMS certificate.</p>
    </div>
    <div class="verification-layout">
      <section class="verification-card" aria-labelledby="lookup-title">
        <h2 id="lookup-title">Certificate lookup</h2>
        <form id="certificateForm">
          <div class="form-field">
            <label for="certificateId">Certificate ID</label>
            <input id="certificateId" name="certificateId" placeholder="AOTMS-2026-0001" autocomplete="off" spellcheck="false" required aria-describedby="certificateFormat">
            <small id="certificateFormat">Format AOTMS-YYYY-NNNN</small>
          </div>
          <button class="btn btn-primary" type="submit" disabled>Verify certificate</button>
        </form>
        <noscript><p>Enable JavaScript to try the certificate lookup.</p></noscript>
        <div class="verification-result" role="status" aria-live="polite" aria-atomic="true" id="certificateResult"></div>
      </section>
      <aside class="verification-help">
        <h2>Try a sample certificate</h2>
        <p>This preview checks sample records. Live certificates require a connection to the AOTMS verification service.</p>
        <button type="button" class="btn btn-outline btn-sm" id="sampleCertificate" disabled>Use sample ID</button>
      </aside>
    </div>
  </main>
  <footer class="site-footer">
    <div class="site-footer-inner">
      <div class="footer-brand">
        <a class="brand" href="index.html" aria-label="AOTMS home"><span class="nav-brand-logo"><img class="brand-wordmark" src="../../shared/assets/aotms-logo.png" width="720" height="183" alt="AOTMS Global Pvt. Ltd."><span class="nav-brand-emblem" aria-hidden="true"></span></span></a>
        <p>Practical, project-based courses with progress tracking, timed assessments and verifiable certificates.</p>
      </div>
      <nav class="footer-col" aria-labelledby="footer-explore">
        <h2 id="footer-explore">Explore</h2>
        <a href="courses.html">All courses</a>
        <a href="verify.html" aria-current="page">Verify a certificate</a>
        <a href="index.html#about">How it works</a>
      </nav>
      <nav class="footer-col" aria-labelledby="footer-account">
        <h2 id="footer-account">Account</h2>
        <a href="login.html">Log in</a>
        <a href="signup.html">Create account</a>
        <a href="mailto:support@aotms.in">support@aotms.in</a>
      </nav>
    </div>
    <div class="footer-base">
      <span>© 2026 AOTMS. Learning platform.</span>
    </div>
  </footer>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

## Frontend manual checklist

- Sign in as an enrolled student. Save a course schedule and confirm focus moves to the week heading and the status announces the save.
- Select a long lesson. Its numbered parts should appear on study days, with the total lesson time visible. Complete the lesson in the learning player and confirm all its planned parts reflect the saved completion.
- Reach an assigned quiz or exam. Confirm the session says Quiz and its link opens the assigned lesson.
- Open a future week, return to This week, then reopen it. Check that a future preview did not create a saved week. Verify navigation stops at the visible limits.
- Open a review due today. Verify it includes the lesson title. Mark it complete. Confirm the result is announced, it stays complete on reload, and the next review is scheduled only when due.
- Reschedule a task with keyboard only. Check the dialog focus, Cancel focus restoration, date bounds, and full-day error. Save a valid date and confirm the status and focus.
- Carry a missed session into an available day. Verify the old row remains marked Missed with its new date, and repeat submissions do not add copies.
- Test at a Monday boundary in India and at the spring daylight-saving transition in the United States. Compare date and status with the server response.
- Open a nonexistent lesson link and a locked lesson link. Confirm the message explains the issue and the learning player resumes an available lesson.
- Sign out in another tab, then attempt to edit the schedule. Verify the login redirect. Check narrow-screen layout and read action labels with a screen reader.

## Fix and verification table

| No. | Cause | Fix | File | Test or check |
|---|---|---|---|---|
| 1 | Narrow lesson mapping | Explicit Learn, Practise, and Quiz mapping | backend/study_planner.py, weekly-study-plan.js | test_lesson_kinds_one_study_day |
| 2 | Direct ID access | Skip, log, and report missing IDs | backend/study_planner.py | test_missing_id_is_reported |
| 3 | Deleted sessions were only filtered | Refill available slots and resolve current lesson titles | backend/study_planner.py | test_deleted_lesson_refilled_and_renamed_title_refreshed |
| 4 | Trusted device date | Accept UTC date plus or minus one day | backend/study_planner.py | test_date_window_across_timezone_and_dst_week |
| 5 | Monday-only validation | Bound Monday to four weeks back and eight forward | backend/study_planner.py | test_date_window_across_timezone_and_dst_week |
| 6 | Read endpoint wrote rows | Read-only GET, explicit current-week PUT, or PATCH on action | backend/study_planner.py, weekly-study-plan.js | test_get_current_and_future_are_read_only_put_is_idempotent |
| 7 | Only earlier weeks were checked | Check all active saved weeks, lock preferences, and upsert by the unique week key | backend/study_planner.py | test_out_of_order_weeks_reserve_future_lessons |
| 8 | Shared enrollment error | Distinguish unpublished, expired, and unenrolled | backend/study_planner.py | test_expired_unpublished_other_account_and_signed_out |
| 9 | Missing isolation regression | Check ownership and signed-out refusal on API reads and writes | backend/tests/test_study_planner.py | test_expired_unpublished_other_account_and_signed_out |
| 10 | No timestamps or permanent reviews | Timestamp progress, keep review stages and space at 1, 3, and 7 days or later | migrations/005_study_planner_integrity.sql, backend/study_planner.py | test_review_spacing_and_no_lessons_left, test_review_completion_persists_history |
| 11 | Generic review text | Include the lesson title | backend/study_planner.py | test_review_completion_persists_history |
| 12 | Truncated lesson duration | Show total duration and schedule numbered parts | backend/study_planner.py, weekly-study-plan.js | test_long_lesson_uses_real_duration_across_weeks |
| 13 | No past-date or capacity check | Reject past dates and over-budget days | backend/study_planner.py | test_carry_missed_reschedule_limits_and_server_status |
| 14 | No recovery action | Carry forward and retain the missed history | backend/study_planner.py, weekly-study-plan.js | test_carry_missed_reschedule_limits_and_server_status |
| 15 | Client-calculated statuses | Return status with each session | backend/study_planner.py | test_carry_missed_reschedule_limits_and_server_status |
| 16 | One empty message | Return reason and projected next session date when available | backend/study_planner.py, weekly-study-plan.js | test_empty_week_reasons |
| 17 | Repeated accessible names | Add the lesson title to action names | weekly-study-plan.js | Frontend keyboard and screen reader checklist |
| 18 | Silent success and lost focus | Announce outcomes and restore focus | weekly-study-plan.js, study-planner.html | Frontend save, move, and dialog checklist |
| 19 | Unbounded controls | Add This week and apply server navigation limits | weekly-study-plan.js, study-planner.html | Frontend week navigation checklist |
| 20 | Partial pending guards | Show API errors, redirect on 401, and serialize write actions | weekly-study-plan.js | API access tests and frontend signed-out checklist |
| 21 | Unverified timezone behavior | Use browser calendar dates and validate Monday and the UTC window | backend/study_planner.py, weekly-study-plan.js | test_date_window_across_timezone_and_dst_week |
| 22 | Silent fallback | Explain missing or locked links before falling back | course-learning.js | Frontend lesson link checklist |
| 23 | Missing data constraints and review storage | Migration 005 keeps the existing week key and minutes checks and adds remaining data and access controls | migrations/005_study_planner_integrity.sql | Live migration and read-only query checks |
| 24 | Dashboard used legacy storage | Load the next cloud task, remove old assets, and standardize Study Plan labels | dashboard-study-plan.js, student-session.js, dashboard.html, portal-navigation.js, dashboard-search.js, catalogue-portal.js | test_preferences_validation_and_next_task; frontend dashboard inspection |

## Admin portal data contract

- Publish a non-empty, unique, stable lesson ID. Preserve it when reordering or renaming a lesson. Generate a fresh ID when duplicating a lesson.
- Publish one lesson type. Use video, article, or pdf for learning, code for coding practice, and quiz or exam for assessments. The planner also recognizes the legacy practice label if encountered.
- Publish the estimated minutes for each lesson. Use a positive estimate so students see the real duration and the planner can split longer lessons.
- Keep curriculum order in the published snapshot. The planner uses that order to choose the next lesson.
