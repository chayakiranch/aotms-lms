# Study Plan baseline reproductions

| No. | Original location | Reproduction or inspection before the fix |
|---|---|---|
| 1 | backend/study_planner.py:21–35 | Generate plans containing quiz/exam and practice types. They appear as Learn. Existing publishing does support code lessons, so practice can already appear for code. |
| 2 | backend/study_planner.py:44–55 | Supply a legacy published module with a missing lesson ID. Indexing the ID raises KeyError. |
| 3 | backend/study_planner.py:132–140 | Save a week and republish after removing or renaming its lesson. Removal filters out the row without filling its slot. Renaming already uses the current title. |
| 4 | backend/study_planner.py:63,98 | Pass an arbitrary client date to GET equivalent or preferences; no server date validation exists. |
| 5 | backend/study_planner.py:57–61 | Use a Monday a year ahead. The Monday-only guard accepts it. |
| 6 | backend/study_planner.py:97–134 | Open a future week via POST. SQL inserts a week row. |
| 7 | backend/study_planner.py:119–133 | Open next week first, then this week. Deduplication searches earlier weeks only. A unique primary key and a preferences lock already exist. |
| 8 | backend/study_planner.py:44–54 | Compare unpublished, expired, and unenrolled. All return the same error. |
| 9 | backend/study_planner.py:44–54 | Requests are already scoped to the student. Dedicated regression tests are missing. |
| 10 | backend/study_planner.py:119–128; backend/migrations/003_lesson_progress.sql | Complete a lesson today; it can qualify for review immediately. Review history is limited to four weeks, and progress has no completion timestamp. |
| 11 | frontend/student/js/weekly-study-plan.js:111–114 | Open two distinct review items. The instructions are identical. |
| 12 | backend/study_planner.py:21–37 | Generate a 45-minute lesson with 25-minute days. One 25-minute row appears. |
| 13 | backend/study_planner.py:158–163 | Reschedule to a past date in the current week or a full day. Neither check is enforced. |
| 14 | frontend/student/js/weekly-study-plan.js:99–106 | A missed row has no carry-forward action. |
| 15 | frontend/student/js/weekly-study-plan.js:99–100 | The browser derives status from its own date. The response does not include status. |
| 16 | frontend/student/js/weekly-study-plan.js:93 | Empty past, finished, unconfigured-date, and no-lesson weeks use the same message. |
| 17 | frontend/student/js/weekly-study-plan.js:63–68,113 | Inspect action accessible names; the lesson name is missing. |
| 18 | frontend/student/js/weekly-study-plan.js:148–184 | Save or reschedule; there is no success announcement or consistent focus restoration. |
| 19 | frontend/student/html/study-planner.html:64; frontend/student/js/weekly-study-plan.js:191–192 | Previous and Next are unbounded and there is no return-to-current-week control. |
| 20 | frontend/student/js/weekly-study-plan.js:126–184 | Expire a session or double-click a review action and inspect error and pending behavior. Some submit buttons already disable. |
| 21 | frontend/student/js/weekly-study-plan.js:9–15; backend/study_planner.py:57–61 | Compare dates near midnight in different timezones; neither endpoint validation nor DST regression coverage exists. The client already uses date arithmetic for Monday. |
| 22 | frontend/shared/js/course-learning.js:338–346 | Open a bogus lessonId. It falls back silently. This also affects locked lesson IDs. |
| 23 | backend/migrations/004_study_planner.sql | Week uniqueness and minutes check already exist. Inspect missing days constraint, completion timestamps and review history. |
| 24 | frontend/student/html/dashboard.html:18,80; frontend/student/js/study-planner.js:11; frontend/shared/js/portal-navigation.js:78 | Dashboard still imports legacy storage code, and sidebar/search still say Study planner. |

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
