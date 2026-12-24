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
    assert [(p["offsetMinutes"], p["minutes"], p["lessonMinutes"]) for p in first+following] == [
        (0, 25, 60), (25, 25, 60), (50, 10, 60)]
    assert [p["day"] for p in first+following] == ["2026-03-02","2026-03-04","2026-03-09"]


@pytest.mark.parametrize("budget,expected", [
    (5, [("one", 0, 5)]),
    (10, [("one", 0, 10)]),
    (15, [("one", 0, 10), ("two", 0, 5)]),
    (25, [("one", 0, 10), ("two", 0, 5), ("three", 0, 10)]),
])
def test_fills_daily_budget_in_curriculum_order(budget, expected):
    lessons = {key: lesson(minutes=minutes, lesson_id=key)
               for key, minutes in (("one", 10), ("two", 5), ("three", 25))}
    sessions = planner.compose_week(WEEK, TODAY, [0], budget, lessons, {}, {})
    assert [(s["lessonId"], s["offsetMinutes"], s["minutes"]) for s in sessions] == expected
    assert all(s["day"] == TODAY.isoformat() for s in sessions)


def test_partial_lesson_continues_after_packed_day():
    lessons = {key: lesson(minutes=minutes, lesson_id=key)
               for key, minutes in (("one", 10), ("two", 5), ("three", 25))}
    sessions = planner.compose_week(WEEK, TODAY, [0, 2], 25, lessons, {}, {})
    assert [(s["lessonId"], s["offsetMinutes"], s["minutes"]) for s in sessions] == [
        ("one", 0, 10), ("two", 0, 5), ("three", 0, 10), ("three", 10, 15)]
    assert len({s["id"] for s in sessions}) == 4


def test_timer_controls_packed_session_completion(api):
    client, data = api
    data["weeks"][WEEK] = [{"id": "learn:loops:1", "lessonId": "loops", "kind": "learn",
                            "day": TODAY.isoformat(), "minutes": 10, "offsetMinutes": 0, "lessonMinutes": 20}]
    data["done"] = [("loops", TODAY)]
    path = WEEK_PATH + "/learn:loops:1" + QUERY
    assert client.get(WEEK_PATH + QUERY).json()["sessions"][0]["status"] == "today"
    assert client.patch(path, json={"action": "study", "elapsedSeconds": 120}).json()["studyDone"] is False
    assert client.patch(path, json={"action": "study", "elapsedSeconds": 600}).json()["studyDone"] is True
    assert client.get(WEEK_PATH + QUERY).json()["sessions"][0]["status"] == "completed"


def test_saving_settings_rebuilds_untouched_legacy_weeks_and_preserves_progress(api):
    client, data = api
    data["weeks"][WEEK] = [part()]
    future = WEEK + timedelta(days=7)
    data["weeks"][future] = [{**part("next", future.isoformat()), "elapsedSeconds": 30}]
    assert client.put(PREFS, json={"days": [0, 2], "minutes": 15}).status_code == 200
    assert data["weeks"][WEEK] == []
    assert data["weeks"][future][0]["elapsedSeconds"] == 30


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
                self.result = [(*data["enrollment"], [[lid, day.isoformat() if day else None] for lid, day in data["done"]])] if args[0] == "owner" and data["enrollment"] else []
            elif "select lesson_id, (completed_at" in sql:
                self.result = data["done"]
            elif "select days, minutes" in sql:
                self.result = [data["settings"]] if data["settings"] else []
            elif "jsonb_agg(jsonb_build_array(lesson_id,stage,reviewed_on))" in sql:
                self.result = [(
                    [[lesson_id, stage, reviewed.isoformat()] for lesson_id, stage, reviewed in data["history"]],
                    [[week.isoformat(), items] for week, items in data["weeks"].items()],
                )]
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
