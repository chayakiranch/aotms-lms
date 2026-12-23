# Prompt for another AI — AOTMS Study Planner

Use the source code below to understand or reproduce the implemented Study Plan in my AOTMS LMS. Preserve its course-based workflow and use the code as the reference for current behavior. If you are integrating it into another LMS, adapt the shared dependencies listed below to that project and identify which integrations you changed.

## Behavior to preserve

- The student chooses an actively enrolled course, their available weekdays, and 10–180 minutes per study day.
- The page highlights the next unfinished task, shows the weekly list and completion count, and links directly to the relevant lesson by its stable lesson ID.
- Students can move unfinished sessions within the displayed week. Lessons and coding practice read saved lesson completion. Students manually confirm review completion.
- The backend uses the authenticated student identity and an active enrollment check before reading or writing planner data. Preferences and weekly schedules live in Supabase PostgreSQL.
- Retain the responsive layout and the loading, empty, and error states. Use real student data in the application. Sample data is appropriate for mockups and tests.

## Integration with the existing LMS

The files below are the complete planner-specific sources. The page also uses the LMS's shared navigation, session screen, theme, and `courseApi` client. The backend uses the existing current-user dependency, course database cursor, and published courses, enrollments, and lesson progress tables. The SQL migration assumes those tables already exist. Apply migrations in order. Keep credentials in the backend environment. No credentials are included here.

Add these lines to the relevant import and router registration sections of `backend/main.py`, before the static-file mounts for router registration.

```python
from study_planner import register_study_planner

register_study_planner(app, current_user)
```

Lesson links use the `lessonId` query parameter. Include the following selection block in the learning player before its current fallback to saved progress. This is the relevant integration from `frontend/shared/js/course-learning.js`. The existing `learning.html` includes that shared script.

```javascript
  const parameters = new URLSearchParams(location.search);
  const requestedId = parameters.get('lessonId');
  if (requestedId) {
    active = all().map(({lesson}) => lesson)
      .find(lesson => lesson.id === requestedId && (!options.canAccess || options.canAccess(lesson)));
  }
  const requested=parameters.get('lesson');
  if(!active && requested){const [mi,li]=requested.split('-').map(Number);active=modules[mi]?.lessons[li];}
```

## Complete planner sources

### `frontend/student/html/study-planner.html`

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
  <script src="../js/student-session.js?v=session-loading-1" defer></script>
  <script src="../js/dashboard.js?v=restored-layout-1" defer></script>
  <script src="../js/dashboard-search.js?v=db-courses-1" defer></script>
  <script src="../js/navigation.js" defer></script>
  <script src="../js/weekly-study-plan.js?v=1" defer></script>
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
              <header class="plan-week-heading"><div><h2 id="planWeekHeading">This week</h2><p id="planWeekDates"></p></div>
                <div class="plan-actions"><button id="planPrevious" type="button" aria-label="Previous week">←</button><button id="planFollowing" type="button" aria-label="Next week">→</button></div>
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
  <script src="../../shared/js/portal-navigation.js"></script>
  <script src="../../shared/js/course-api.js?v=restored-layout-1"></script>
  <script>PortalNavigation.mount();</script>
</body>
</html>
````

### `frontend/student/css/weekly-study-plan.css`

````css
.weekly-plan { display: grid; gap: 18px; }
.weekly-plan [hidden] { display: none !important; }
.weekly-plan h1, .weekly-plan h2, .weekly-plan h3 { margin: 0; }
.weekly-plan p { margin-block: 6px; }
.weekly-plan #planStatus:empty { display: none; }
.plan-header, .plan-week-heading, .plan-today { display: flex; justify-content: space-between; align-items: start; gap: 16px; }
.plan-header h1 { font-size: clamp(1.7rem, 4vw, 2.5rem); }
.plan-header label, .plan-settings label, .plan-dialog label { font-weight: 650; }
.weekly-plan p, .plan-session time { color: var(--muted); }
.weekly-plan select, .weekly-plan input:not([type=checkbox]), .plan-week-heading button {
  border: 1px solid var(--line, #ccd6e5);
  background: var(--surface, Canvas);
  color: inherit;
  padding: 9px 12px;
  border-radius: 8px;
}
#planContent { display: grid; gap: 16px; }
.plan-today { background: var(--plan-highlight, #fff7e1); border-color: var(--plan-border, #f1ddb0); }
.plan-kicker { font-size: .75rem; letter-spacing: .09em; font-weight: 800; }
.plan-columns { display: grid; grid-template-columns: minmax(0, 2fr) minmax(235px, 1fr); gap: 16px; align-items: start; }
.plan-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 10px; }
.plan-sessions { display: grid; gap: 0; padding: 0; margin: 10px 0 0; list-style: none; }
.plan-session { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 14px 0; border-top: 1px solid var(--line, #e1e6ef); }
.plan-session p, .plan-session time { font-size: .87rem; }
.plan-session h3 { font-size: 1rem; }
.plan-settings { display: grid; gap: 12px; max-width: 42rem; }
.plan-settings fieldset { border: 0; padding: 0; margin: 0; }
#planDays { display: flex; gap: 8px; flex-wrap: wrap; padding-top: 8px; }
#planDays label { display: inline-flex; gap: 6px; align-items: center; padding: 8px; border: 1px solid var(--line, #ccd6e5); border-radius: 8px; }
#planMinutes { width: 110px; }
.plan-dialog { color: inherit; background: var(--surface, Canvas); border: 1px solid var(--line, #ccd6e5); border-radius: 12px; padding: 22px; }
.plan-dialog::backdrop { background: rgb(9 18 34 / .55); }
.plan-dialog form { display: grid; gap: 10px; }
[data-theme=dark] .weekly-plan { --plan-highlight: #2d2718; --plan-border: #634b24; }
@media (max-width: 720px) {
  .plan-columns { grid-template-columns: 1fr; }
  .plan-header, .plan-today { flex-wrap: wrap; }
  .plan-session { grid-template-columns: 1fr; }
}
````

### `frontend/student/js/weekly-study-plan.js`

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
  const todayKey = iso(today);
  const defaultDays = [0, 2, 4];
  let week = monday;
  let plan;
  let moving;
  let loading = 0;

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

  function sessionActions(item) {
    const actions = node('div', '', 'plan-actions');
    const launch = node('a', item.kind === 'review' ? 'Open lesson' :
      item.kind === 'practice' ? 'Open exercise' : 'Start lesson', 'btn btn-primary');
    launch.href = 'learning.html?course=' + encodeURIComponent(courseSelect.value) +
      '&lessonId=' + encodeURIComponent(item.lessonId);
    actions.append(launch);
    if (!item.done) actions.append(action('Reschedule', () => {
      moving = item;
      const field = get('planMoveDate');
      field.min = iso(week);
      field.max = iso(offsetDate(week, 6));
      field.value = item.day;
      get('planMoveStatus').textContent = '';
      move.showModal();
    }));
    return actions;
  }

  function render() {
    const sessions = [...plan.sessions].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
    const pending = sessions.filter(item => !item.done);
    const next = pending.find(item => item.day === todayKey) || pending[0];
    const rangeStart = iso(week);
    const rangeEnd = iso(offsetDate(week, 6));
    get('planWeekHeading').textContent = rangeStart === iso(monday) ? 'This week' : 'Study week';
    get('planWeekDates').textContent = dateLabel(rangeStart) + ' – ' + dateLabel(rangeEnd);
    get('planProgress').textContent = sessions.filter(item => item.done).length + ' of ' + sessions.length + ' sessions complete';
    const nextSlot = get('planNext');
    get('planNextHeading').textContent = next?.day === todayKey ? 'Today’s next task' : 'Next study task';
    nextSlot.replaceChildren();
    if (next) nextSlot.append(node('h3', next.title), node('p', dateLabel(next.day) + ' · ' + next.minutes + ' min'), sessionActions(next));
    else nextSlot.append(node('p', sessions.length ? 'You’ve finished your planned sessions for this week.' : 'No sessions are scheduled for this week.'));
    const list = get('planSessions');
    list.replaceChildren();
    for (const item of sessions) {
      const row = node('li', '', 'plan-session');
      const copy = node('div');
      const type = { learn: 'Learn', practice: 'Practise', review: 'Review' }[item.kind];
      const state = item.done ? 'Completed' : item.day < todayKey ? 'Missed' : item.day === todayKey ? 'Today' : 'Scheduled';
      copy.append(node('time', dateLabel(item.day)), node('h3', item.title),
        node('p', type + ' · ' + item.minutes + ' min · ' + state));
      row.append(copy, sessionActions(item));
      list.append(row);
    }

    const reviewSlot = get('planReview');
    reviewSlot.replaceChildren();
    const review = pending.find(item => item.kind === 'review');
    if (review) {
      reviewSlot.append(node('h3', review.title),
        node('p', 'Explain the topic from memory or write a small example. Then open the lesson and check your answer.'),
        sessionActions(review), action('Mark review complete', event => {
          const control = event.currentTarget;
          control.disabled = true;
          update(review, { reviewDone: true }).catch(error => {
            status.textContent = error.message;
            control.disabled = false;
          });
        }));
    } else {
      reviewSlot.append(node('p', 'Reviews appear here as you complete lessons and plan future study sessions.'));
    }
  }

  async function loadPlan() {
    const requestId = ++loading;
    settings.hidden = content.hidden = true;
    get('planRetry').hidden = true;
    status.textContent = 'Loading your study plan…';
    try {
      const result = await courseApi.request(endpoint() + '/' + iso(week) + '?today=' + todayKey,
        { method: 'POST', signedIn: true });
      if (requestId !== loading) return;
      plan = result;
      status.textContent = '';
      if (plan.preferences) {
        render();
        content.hidden = false;
      } else showSettings();
    } catch (error) {
      if (requestId !== loading) return;
      status.textContent = error.message || 'The study plan could not be loaded.';
      get('planRetry').hidden = false;
    }
  }

  async function update(item, body) {
    await courseApi.request(endpoint() + '/' + iso(week) + '/' + item.id,
      { method: 'PATCH', signedIn: true, body });
    await loadPlan();
  }

  settings.addEventListener('submit', async event => {
    event.preventDefault();
    const days = [...settings.querySelectorAll('input:checked')].map(field => Number(field.value));
    if (!days.length) {
      status.textContent = 'Choose at least one study day.';
      return;
    }
    const submit = settings.querySelector('button[type=submit]');
    submit.disabled = true;
    try {
      await courseApi.request(endpoint() + '/preferences?week=' + iso(week) + '&today=' + todayKey, {
        method: 'PUT', signedIn: true, body: { days, minutes: Number(get('planMinutes').value) }
      });
      await loadPlan();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  get('planMoveForm').addEventListener('submit', async event => {
    event.preventDefault();
    const submit = event.currentTarget.querySelector('button');
    submit.disabled = true;
    try {
      await update(moving, { day: get('planMoveDate').value });
      move.close();
    } catch (error) {
      get('planMoveStatus').textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  get('planEdit').addEventListener('click', showSettings);
  get('planCancel').addEventListener('click', () => { settings.hidden = true; get('planEdit').focus(); });
  get('planMoveCancel').addEventListener('click', () => move.close());
  get('planRetry').addEventListener('click', () => courseSelect.value ? loadPlan() : configure());
  get('planPrevious').addEventListener('click', () => { week = offsetDate(week, -7); loadPlan(); });
  get('planFollowing').addEventListener('click', () => { week = offsetDate(week, 7); loadPlan(); });
  courseSelect.addEventListener('change', () => { week = monday; loadPlan(); });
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
      status.textContent = error.message || 'Your enrollments could not be loaded.';
      get('planRetry').hidden = false;
    }
  }
  configure();
})();
````

### `backend/study_planner.py`

````python
import json
from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from courses import CourseId, course_cursor


class StudyPreferences(BaseModel):
    days: Annotated[set[Annotated[int, Field(ge=0, le=6)]], Field(min_length=1, max_length=7)]
    minutes: Annotated[int, Field(ge=10, le=180)]


class SessionUpdate(BaseModel):
    day: date | None = None
    reviewDone: bool = False


def compose_week(week, days, minutes, lessons, done, reviews, already_planned):
    pending = [lesson_id for lesson_id in lessons if lesson_id not in done and lesson_id not in already_planned]
    sessions = []
    for index, weekday in enumerate(days):
        if reviews and (index == len(days) - 1 and index > 0 or not pending):
            lesson_id = reviews.pop(0)
            kind = "review"
        elif pending:
            lesson_id = pending.pop(0)
            kind = "practice" if lessons[lesson_id]["type"] == "code" else "learn"
        else:
            break
        estimate = lessons[lesson_id].get("minutes") or minutes
        sessions.append({"id": index, "lessonId": lesson_id, "kind": kind,
                         "day": (week + timedelta(days=weekday)).isoformat(),
                         "minutes": min(minutes, 10 if kind == "review" else estimate)})
    return sessions


def register_study_planner(app, current_user):
    router = APIRouter(prefix="/api/v1/me/study-plans", tags=["Study planner"])
    student = Depends(current_user)

    def load_course(cursor, user_id, course_id):
        cursor.execute(
            """select c.published, (select coalesce(jsonb_agg(p.lesson_id), '[]'::jsonb)
                   from lms.lesson_progress p where p.user_id = e.user_id and p.course_id = e.course_id and p.done)
               from lms.courses c join lms.enrollments e on c.id = e.course_id
               where c.id = %s and e.user_id = %s::uuid and c.published is not null
                 and (e.expires_at is null or e.expires_at > now())""", (course_id, user_id),
        )
        row = cursor.fetchone()
        if row is None:
            raise HTTPException(403, "An active enrollment is required.")
        return {lesson["id"]: lesson for module in row[0]["curriculum"] for lesson in module["lessons"]}, set(row[1])

    def check_week(week, response):
        response.headers["Cache-Control"] = "no-store"
        if week.weekday() != 0:
            raise HTTPException(422, "Choose the Monday of the study week.")

    @router.put("/{course_id}/preferences")
    def preferences(course_id: CourseId, body: StudyPreferences, week: date, today: date,
                    response: Response, user=student):
        check_week(week, response)
        key = (user["id"], course_id)
        with course_cursor() as cursor:
            _, done = load_course(cursor, *key)
            cursor.execute(
                """insert into lms.study_preferences (user_id, course_id, days, minutes)
                   values (%s::uuid, %s, %s::jsonb, %s)
                   on conflict (user_id, course_id) do update
                   set days = excluded.days, minutes = excluded.minutes""",
                (*key, json.dumps(sorted(body.days)), body.minutes),
            )
            cursor.execute(
                """select week, sessions from lms.study_weeks where user_id = %s::uuid
                   and course_id = %s and week >= %s order by week for update""", (*key, week),
            )
            for scheduled_week, sessions in cursor.fetchall():
                allowed = [scheduled_week + timedelta(days=weekday) for weekday in sorted(body.days)]
                available = [day.isoformat() for day in allowed if day >= today]
                if not available:
                    continue
                pending = [item for item in sessions if date.fromisoformat(item["day"]) >= today
                           and not (item.get("reviewDone") if item["kind"] == "review" else item["lessonId"] in done)]
                for index, item in enumerate(sorted(pending, key=lambda item: (item["day"], item["id"]))):
                    item["day"] = available[min(index, len(available) - 1)]
                    item["minutes"] = min(body.minutes, 10) if item["kind"] == "review" else body.minutes
                if pending:
                    cursor.execute(
                        """update lms.study_weeks set sessions = %s::jsonb where user_id = %s::uuid
                           and course_id = %s and week = %s""", (json.dumps(sessions), *key, scheduled_week),
                    )
        return {"saved": True}

    @router.post("/{course_id}/{week}")
    def open_week(course_id: CourseId, week: date, today: date, response: Response, user=student):
        check_week(week, response)
        key = (user["id"], course_id)
        with course_cursor() as cursor:
            lessons, done = load_course(cursor, *key)
            cursor.execute(
                """select days, minutes from lms.study_preferences
                   where user_id = %s::uuid and course_id = %s for update""", key,
            )
            settings = cursor.fetchone()
            if settings is None:
                return {"preferences": None, "sessions": []}
            days, minutes = settings
            cursor.execute(
                """select sessions from lms.study_weeks where user_id = %s::uuid
                   and course_id = %s and week = %s""", (*key, week),
            )
            saved = cursor.fetchone()
            if saved is None:
                eligible = [day for day in days if week + timedelta(days=day) >= today]
                cursor.execute(
                    """select week, sessions from lms.study_weeks where user_id = %s::uuid
                       and course_id = %s and week < %s order by week desc limit 4""", (*key, week),
                )
                earlier = cursor.fetchall()
                reviewed = {item["lessonId"] for _, items in earlier for item in items
                            if item["kind"] == "review" and item.get("reviewDone")}
                already_planned = {item["lessonId"] for prior_week, items in earlier
                                   if prior_week + timedelta(days=6) >= today for item in items if item["kind"] != "review"}
                reviews = [lesson_id for lesson_id in lessons if lesson_id in done and lesson_id not in reviewed]
                sessions = compose_week(week, eligible, minutes, lessons, done, reviews, already_planned)
                if eligible and sessions:
                    cursor.execute(
                        """insert into lms.study_weeks (user_id, course_id, week, sessions)
                           values (%s::uuid, %s, %s, %s::jsonb)""", (*key, week, json.dumps(sessions)),
                    )
            else:
                sessions = saved[0]
            return {"preferences": {"days": days, "minutes": minutes}, "sessions": [
                {**item, "title": lessons[item["lessonId"]]["title"],
                 "done": bool(item.get("reviewDone")) if item["kind"] == "review" else item["lessonId"] in done}
                for item in sessions if item["lessonId"] in lessons
            ]}

    @router.patch("/{course_id}/{week}/{session_id}")
    def update_session(course_id: CourseId, week: date, session_id: int, body: SessionUpdate,
                       response: Response, user=student):
        check_week(week, response)
        key = (user["id"], course_id, week)
        with course_cursor() as cursor:
            lessons, done = load_course(cursor, user["id"], course_id)
            cursor.execute(
                """select sessions from lms.study_weeks where user_id = %s::uuid
                   and course_id = %s and week = %s for update""", key,
            )
            saved = cursor.fetchone()
            item = next((item for item in saved[0] if item["id"] == session_id), None) if saved else None
            if item is None or item["lessonId"] not in lessons:
                raise HTTPException(404, "Study session unavailable.")
            if body.day is not None:
                if not week <= body.day <= week + timedelta(days=6):
                    raise HTTPException(422, "Choose a day in this study week.")
                if item.get("reviewDone") or (item["kind"] != "review" and item["lessonId"] in done):
                    raise HTTPException(409, "Completed sessions stay on their original day.")
                item["day"] = body.day.isoformat()
            elif body.reviewDone and item["kind"] == "review":
                item["reviewDone"] = True
            else:
                raise HTTPException(422, "Choose a new day or complete a review.")
            cursor.execute(
                """update lms.study_weeks set sessions = %s::jsonb
                   where user_id = %s::uuid and course_id = %s and week = %s""", (json.dumps(saved[0]), *key),
            )
        return {"saved": True}

    app.include_router(router)
````

### `backend/migrations/004_study_planner.sql`

````sql
begin;
create table if not exists lms.study_preferences (
    user_id uuid not null,
    course_id text not null,
    days jsonb not null,
    minutes integer not null check (minutes between 10 and 180),
    primary key (user_id, course_id),
    foreign key (user_id, course_id) references lms.enrollments on delete cascade
);
create table if not exists lms.study_weeks (
    user_id uuid not null,
    course_id text not null,
    week date not null,
    sessions jsonb not null,
    primary key (user_id, course_id, week),
    foreign key (user_id, course_id) references lms.study_preferences on delete cascade
);
alter table lms.study_preferences enable row level security;
alter table lms.study_weeks enable row level security;
revoke all on lms.study_preferences, lms.study_weeks from public, anon, authenticated, service_role;
commit;
````
