# AOTMS LMS database and project guide

## Explain the project in 30 seconds

> AOTMS is a learning management system with a student portal and an admin portal. Supabase Auth handles account sign-in. FastAPI checks who is signed in and what they can do, then reads or writes the cloud PostgreSQL database hosted by Supabase. Admins create and publish courses. Students enroll, learn, save progress, take quizzes, and earn certificates. Judge0 runs coding exercises, and the LMS saves the grading results.

## What each part does

| Part | What it does in AOTMS |
| --- | --- |
| Frontend | HTML, CSS, and JavaScript for the pages students and admins see. FastAPI serves these files when running locally. |
| FastAPI | The Python backend. It receives requests, checks permissions, validates inputs, applies course rules, and returns JSON or a downloaded file. |
| PostgreSQL | The database engine. It stores the records and enforces constraints such as one enrollment per student and course. |
| SQL | The language used to query and change PostgreSQL data. |
| Supabase | Hosts PostgreSQL and provides Auth and a dashboard for managing and inspecting the project. |
| Judge0 | Runs student code. FastAPI sends grading jobs and PostgreSQL stores the course submission results. |

A typical request follows this path:

```text
Student clicks Enroll
  -> Browser calls FastAPI with the student's Supabase access token
  -> FastAPI validates the token with Supabase Auth
  -> FastAPI checks the published course and its enrollment rules
  -> PostgreSQL stores the enrollment
  -> FastAPI returns the result
  -> My Courses shows the enrollment
```

Supabase runs the cloud database while FastAPI can run on your laptop. Restarting FastAPI keeps the saved cloud data. A static preview on port 5500 can show HTML, but backend-dependent features need the FastAPI site on port 8001 during local development.

## Find the code

| File or folder | Start here when asked about |
| --- | --- |
| `frontend/student/` | Student pages, sign-in screens, learning, Study Plan, and certificates |
| `frontend/admin/` | Admin pages, course editor, and publishing controls |
| `frontend/shared/` | Shared navigation, course rendering, and browser API helpers |
| `backend/main.py` | App setup, sign-in checks, admin access, and route registration |
| `backend/database.py` | PostgreSQL connections using pg8000 and TLS, plus transaction commit and rollback |
| `backend/courses.py` | Drafts, publishing, enrollment, lesson access, progress, and quizzes |
| `backend/course_community.py` | Lesson notes, questions, answers, votes, reviews, and announcements |
| `backend/study_planner.py` | Schedule preferences, weekly plans, and reviews |
| `backend/compiler.py` | Judge0 requests, practice execution, and course grading |
| `backend/course_certificates.py` | Eligibility, issuance, PDF/PNG rendering, and verification |
| `backend/accounts.py` | Account profiles, student and admin directory, activity, and audit |
| `backend/migrations/` | SQL files that define the database structure, numbered 001–013 in this version |

## The tables in this project

A **schema** groups tables. `lms.courses` means the `courses` table inside the `lms` schema. A **row** is one record and a **column** is one field. A **primary key** identifies a row. A **foreign key** links records and requires the referenced record to exist. A **composite key** uses several columns together.

| Table | What one row represents |
| --- | --- |
| `auth.users` | One Supabase account. The UUID links this account to application data. |
| `lms.courses` | One course. Its text ID is the slug, such as `python-for-beginners`. The `draft` and `published` columns hold separate JSONB versions. |
| `lms.enrollments` | One student's enrollment in one course, with an enrollment date and optional expiry. The key is `(user_id, course_id)`. |
| `lms.lesson_progress` | One student's progress on one lesson, including completion, passing state, and last view time. It links to enrollment. |
| `lms.study_preferences` | One course schedule preference per student, including study days and minutes. |
| `lms.study_weeks` | One week's plan per student and course. The scheduled sessions are stored as JSONB. |
| `lms.study_review_history` | One completed review stage per student, course, and lesson. |
| `lms.lesson_notes` | One private note record per student, course, and lesson. |
| `lms.course_questions` | One course question posted by a user. |
| `lms.course_question_replies` | One reply linked to a question and an author. |
| `lms.course_question_votes` | One helpful vote per question and user. |
| `lms.course_announcements` | One announcement for a course. |
| `lms.course_reviews` | One review per course and user, with a rating from 1 to 5. |
| `lms.coding_submissions` | One graded course coding submission and its result. |
| `lms.issued_certificates` | One issued certificate per student and course, with a verification code and a snapshot of the name, course, date, and template. |
| `lms.account_profiles` | An account's saved display name, profile image, and contact number. |
| `lms.admin_events` | A recorded course lifecycle or certificate status change. |

The main relationship is `auth.users → lms.enrollments ← lms.courses`. A student can enroll in several courses and a course can have several students. The enrollment pair links to progress, study preferences, notes, and coding submissions. Question replies and votes link to their parent question.

### Where are the modules and lessons?

They are nested inside `lms.courses.draft` and `lms.courses.published`. **JSONB** is PostgreSQL's type for structured JSON. Think of the course document as a course title and other settings, with a `curriculum` array containing modules, each with its own `lessons` array. Progress rows refer to stable lesson IDs from that document. Changing the title can preserve progress. Replacing the lesson ID breaks the connection to its old progress.

## How the main workflows work

1. **Signup and login.** The student browser calls Supabase Auth with the project URL and publishable key. Supabase manages the account and email confirmation. After login, the browser sends a short-lived access token to FastAPI. FastAPI checks the account and requires a confirmed email. Both students and the admin live in `auth.users`. The backend grants admin access when the confirmed account UUID matches `ADMIN_USER_ID` in the backend environment. A student can use the admin login screen as an entry point, but the API still checks the signed-in UUID before granting admin access.
2. **Password recovery.** Supabase Auth issues and emails the reset link, establishes the recovery session, and updates the password.
3. **Create, edit, and publish a course.** The editor saves a private `draft`. Publishing validates it and copies the approved snapshot to `published`. Students see the published snapshot. The `revision` counter helps prevent one admin tab from accidentally overwriting work saved by another. Use the admin editor for changes, and publish when ready.
4. **Enrollment, lessons, and quizzes.** FastAPI checks the course rules before saving enrollment. It checks active enrollment for protected lessons and stores progress by student, course, and lesson. For practice quizzes, FastAPI grades the submitted answers and records the qualifying pass.
5. **Study Plan, notes, and community.** Schedule preferences and completed reviews live in the database. Lesson notes belong to the signed-in student. Reviews, Q&A, votes, and announcements are scoped to their course.
6. **Certificates.** When the student meets the published requirements, the backend stores one certificate snapshot with a unique verification code. The PDF or PNG is rendered from that stored snapshot when requested. The public verification page returns the certificate's name, course, date, and code. The Python pilot uses 30 required items including 3 quizzes. Live issuance testing and server-graded final exams are tracked in `PROJECT_CHECKLIST.md`.
7. **Coding and video.** Judge0 executes coding submissions. Private lesson files live on the FastAPI server's private storage volume. Supabase stores each video's ID in the lesson. FastAPI checks active enrollment before serving the file. Hosted links such as YouTube remain available as optional sources.

## Use Supabase yourself

1. Open the project in the [Supabase Dashboard](https://supabase.com/dashboard). Check whether you are in the development or production project.
2. Open **Authentication → Users** to find a test account, see its UUID, or check whether its email is confirmed. To test actual signup delivery, use the student signup page with an inbox you control. Manage passwords using Auth and the reset flow. [Supabase Auth user management](https://supabase.com/docs/guides/auth/managing-user-data)
3. Open **Table Editor**, choose the `lms` schema, then open a table such as `courses` or `enrollments`. Filter by the course ID or user UUID. If the table is hard to find, use the SQL Editor and the full schema-qualified name. [Supabase Tables and Data](https://supabase.com/docs/guides/database/tables)
4. Open **SQL Editor**, start a new query, paste one query at a time, and select **Run**. Start with the read-only examples below. The dashboard can use an elevated database role, so separately test permissions through a signed-in browser and FastAPI.
5. Use **Connect** in the project dashboard to get the PostgreSQL connection format. Choose a connection option that works from your backend's network. Keep the actual credentials in `backend/.env` or in production environment variables. [Supabase PostgreSQL connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres)

### What belongs in the environment

| Setting | Purpose |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Identify the Supabase project and initialize the Auth client. The publishable key can be supplied to the browser for Auth. |
| `ADMIN_USER_ID` | The Supabase account UUID authorized for the admin portal. |
| `COURSE_DATABASE_URL` | The private PostgreSQL connection string used by the LMS. Course access falls back to `RECOVERY_DATABASE_URL` when this is unset. |
| `RECOVERY_DATABASE_URL` | Legacy setting accepted as a fallback for the LMS database connection. |
| `COURSE_DB_CA_FILE`, `RECOVERY_DB_CA_FILE` | Optional path to a trusted certificate authority file for validating the database TLS connection. |

Use `backend/.env.example` as the field list. Keep the database URL and database password out of frontend code, chat messages, and Git. PostgreSQL connections and Supabase Auth API requests are separate connections. In this project, the application tables restrict browser roles through database grants and RLS. FastAPI applies identity, admin, and enrollment checks before accessing them with its server connection. RLS stands for **row-level security**. [Supabase RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)

## SQL you can run now

### 1. Which application tables exist?

```sql
select table_schema, table_name
from information_schema.tables
where table_schema = 'lms'
  and table_type = 'BASE TABLE'
order by table_schema, table_name;
```

### 2. Which courses are published?

```sql
select id, published->>'title' as title, revision, published_at
from lms.courses
where published is not null
order by published_at desc;
```

Here `->>` reads a JSON value as text. A `NULL` published snapshot means the course is unpublished. To find one course in any state and compare its titles:

```sql
select id, draft->>'title' as draft_title,
       published->>'title' as live_title, revision
from lms.courses
where id = 'python-for-beginners';
```

### 3. Where are the published Python lessons?

```sql
select m.module->>'title' as module,
       l.lesson->>'id' as lesson_id,
       l.lesson->>'title' as lesson,
       l.lesson->>'type' as lesson_type
from lms.courses c
cross join lateral jsonb_array_elements(c.published->'curriculum')
  with ordinality as m(module, module_position)
cross join lateral jsonb_array_elements(m.module->'lessons')
  with ordinality as l(lesson, lesson_position)
where c.id = 'python-for-beginners'
order by m.module_position, l.lesson_position;
```

`jsonb_array_elements` gives a result row for each item in the array. This query preserves the published module and lesson order.

### 4. How many students enrolled, and how many enrollments are active?

```sql
select c.id, count(e.user_id) as total_enrollments,
       count(e.user_id) filter (
         where e.expires_at is null or e.expires_at > now()
       ) as active_enrollments
from lms.courses c
left join lms.enrollments e on e.course_id = c.id
group by c.id
order by c.id;
```

A `LEFT JOIN` keeps courses with zero enrollments. `GROUP BY` returns one aggregate row per course.

### 5. What did one test student complete?

Replace the example email with your test account. Use this in your own dashboard and keep the results private.

```sql
select p.lesson_id, p.done, p.passed, p.viewed_at
from lms.lesson_progress p
join auth.users u on u.id = p.user_id
where lower(u.email) = lower('student@example.com')
  and p.course_id = 'python-for-beginners'
order by p.viewed_at desc nulls last, p.lesson_id;
```

If this returns no rows, check the account, course, and enrollment first. A lesson with no saved activity might have no progress row yet. To inspect certificates for the same student:

```sql
select i.code, i.course_title, i.recipient, i.issued_on
from lms.issued_certificates i
join auth.users u on u.id = i.user_id
where lower(u.email) = lower('student@example.com')
order by i.issued_on desc;
```

## Make changes safely and repeatably

For everyday tasks, use the feature that already applies the business rules. Publish in the admin editor, enroll from the student portal, and download certificates from My Certificates. Use SQL to inspect what those operations saved. For schema changes, use a migration, which is a numbered SQL file recording how to move the database from one version to the next.

When adding a feature such as final exam attempts:

1. Decide what one row represents and who owns it. For an exam attempt, identify the student, course, lesson, attempt number, status, and timestamps.
2. Add a new SQL migration under `backend/migrations/`. Define data types, foreign keys, duplicate prevention, access grants, and RLS. Leave migrations that already ran in shared environments in history.
3. Apply the new migration to a development Supabase database and verify that the table appeared. Keep track of which files ran in each environment. A migration that already ran may fail if pasted again.
4. Build the FastAPI endpoints and validate the session, ownership, enrollment, and any rules. Use parameterized queries when passing values into SQL.
5. Connect the frontend and check both an allowed and a denied action. Verify using the UI and a read-only SQL query.

`SELECT` reads data. `INSERT` adds rows. `UPDATE` edits existing rows. `DELETE` removes rows. `CREATE TABLE` and `ALTER TABLE` change the structure. A `WHERE` condition limits which rows a query affects. Before intentionally editing records, run a `SELECT` with the same conditions and confirm the expected row count. Practice writes in development. A transaction groups related changes. `COMMIT` saves them and `ROLLBACK` discards uncommitted changes.

## Troubleshoot from the symptom

| Symptom | Check first |
| --- | --- |
| FastAPI cannot import `main` | Run `uvicorn main:app` from `lms-html/backend`, where `main.py` lives. |
| Site opens but data is missing | Open the site on port 8001, inspect the failing request in browser DevTools → Network, and check the FastAPI terminal. |
| Login works but admin returns 403 | Check the signed-in UUID against `ADMIN_USER_ID` and verify the backend was restarted after a change. |
| API returns 401 or 403 | 401 usually means a missing or invalid session. 403 means the account lacks access to that action, such as admin access or active enrollment. |
| Course editor changed but students see old content | Compare the draft and published snapshots. Publish the intended draft in the admin editor. |
| Course storage returns 503 | Check the database connection URL, TLS configuration, network access, and whether the expected tables exist. Keep secrets out of logs and screenshots. |
| A student completed lessons but has no certificate | Check active enrollment, published certificate settings, required lesson IDs, and stored passes. Open My Certificates to run its eligibility sync. |

## Questions you can answer about AOTMS

- **Where does the data live?** The cloud PostgreSQL database in Supabase stores application records. The repository holds the app code and the SQL migrations that describe the database structure.
- **Can a student open the admin portal by changing the URL?** Admin routes check the authenticated Supabase account UUID on the server.
- **How can the same course serve many students?** The course is stored once. Every student gets a separate enrollment and progress rows.
- **Why can I edit without changing the student page?** The admin writes to the draft. Publication updates the snapshot that students see.
- **How do you stop duplicates?** PostgreSQL enforces unique keys, such as one enrollment and one certificate per student and course.
- **How do you add a feature?** Define the data and permissions, write a migration, build and test the API, then connect the frontend.

Your first hands-on exercise is to run queries 1–4 in Supabase, then open the Python pilot in the admin editor and find the same course, curriculum, and publication state. Those checks read existing data.
