# ATOMS LMS email login

See the [publishing runbook](../docs/PUBLISHING.md) for deployment, backups, and launch verification.

Create or open the ATOMS LMS project in Supabase Cloud. Supabase Auth uses
the project's managed PostgreSQL database for accounts. Email login needs
no additional tables or database credentials.

Copy `.env.example` to `.env`. Set `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` to the project values from Supabase Connect.
Use the hosted project URL ending in `.supabase.co` and a publishable key
starting with `sb_publishable_`.

From this backend folder, install and run the app.

```powershell
python -m pip install -r requirements.txt
python -m uvicorn main:app
```

Open http://127.0.0.1:8000/. For a live test, use an existing verified
account or create a test account in the Supabase Authentication dashboard.
Test both a correct and an incorrect password. The browser signs in directly
with Supabase Auth. FastAPI serves the login page and its public configuration.

## Email confirmation and password recovery

Supabase Auth sends both confirmation and password-reset emails. In Auth URL Configuration, allow the full login and reset URLs for each origin, including:
 
- `http://127.0.0.1:8001/student/html/login.html`
- `http://127.0.0.1:8001/student/html/reset-password.html`

Use the default Supabase recovery email link. It redirects to the reset page with a recovery session, which the page uses to update the password. Request a fresh link if you have an older link issued by the LMS. Migration 001 remains in the database history.

The built-in email service sends only to organization team addresses and is limited to two messages per project per hour. Use an eligible test inbox to verify delivery, link reuse, and sign-in with the new password. [Supabase email testing](https://supabase.com/docs/guides/auth/testing-auth-flows)

## Single administrator

Copy the intended admin's user ID from Supabase Authentication → Users into
`ADMIN_USER_ID` in `.env`. The account password is managed by Supabase Auth.
With the variable empty, admin access is disabled. FastAPI verifies the
user's bearer token with Supabase and requires the matching user ID through
`require_admin`. `GET /api/v1/admin/session` uses this check. Use the same
dependency on future administrative routes.

Use the same login page for students and the administrator. After Supabase
sign-in, `POST /api/v1/auth/session` routes the designated admin to `/admin`
and other accounts to the student dashboard. Picking a portal is not part of
signup or login. FastAPI checks the admin session before serving admin pages.
The course editor and student catalogue use the protected course routes below.

Student pages check `GET /api/v1/auth/session` before showing their content.
The frontend is static and contains demo content. Keep private records in
authenticated API routes and apply database access policies when adding them.

## Course publishing and enrollment

Apply `migrations/002_course_publishing_and_enrollment.sql` as a database
operator when provisioning another Supabase project. The `lms` schema
holds courses and enrollments and is private to database operators and the
backend. The API reuses `RECOVERY_DATABASE_URL` and `RECOVERY_DB_CA_FILE`
unless `COURSE_DATABASE_URL` or `COURSE_DB_CA_FILE` are provided for that
connection. Use a TLS-verified PostgreSQL connection. Keep the database
URL in server environment settings.

Admin requests require the designated admin's Supabase bearer token.
Student enrollment and enrolled-lesson access require each student's own
Supabase bearer token. The user ID comes from the verified session.

| API | Behavior |
|---|---|
| `GET /api/v1/admin/courses` | List admin course records. |
| `GET /api/v1/admin/courses/{id}` | Read the draft, published version, and revision. |
| `PUT /api/v1/admin/courses/{id}/draft` | Send `{"revision":0,"version":{...}}` for a new draft. Use the returned revision for further saves. |
| `POST /api/v1/admin/courses/{id}/publish` | Send the saved draft's revision. A validated snapshot is published atomically. A conflicting revision returns 409. |
| `GET /api/v1/courses` and `GET /api/v1/courses/{id}` | List published courses and show their public summaries and outlines. |
| `GET /api/v1/courses/{id}/lessons/{lesson_id}/preview` | Return content for a published lesson marked as a sample. |
| `POST /api/v1/courses/{id}/enroll` | Enroll the current student in an open, free course. Repeating the request returns the existing enrollment. |
| `GET /api/v1/me/courses` | List the student's enrollments and their access status. |
| `GET /api/v1/courses/{id}/lessons/{lesson_id}` | Return the published lesson for an active enrollment or a public sample. |
| `GET /api/v1/courses/{id}/learning` | Return the published outline, preview, and any lesson content the signed-in student can access. |
| `POST /api/v1/courses/{id}/lessons/{lesson_id}/practice` | Grade a practice quiz against the published version for an enrolled student. |

The existing editor's course version uses `title`, `intro`, `access`,
`enrollment`, and `curriculum`. Each module and lesson has a stable ID.
Use `accessPeriod: "limited"` and `accessDays` for expiring enrollment.
Saving changes to a published course updates its draft, and the catalogue
keeps serving the last snapshot until the next publish.

### Lecturer directory

Apply `migrations/019_course_lecturers.sql` after migration 018 when
provisioning or upgrading the database. It creates the admin-managed lecturer
directory; it does not create user accounts. The admin-only
`GET /api/v1/admin/lecturers`, `POST /api/v1/admin/lecturers`, and
`PUT /api/v1/admin/lecturers/{id}` routes list, create, edit, deactivate, and
reactivate records. Course drafts store assigned IDs in `lecturerIds`. On
publish, the API checks those IDs are active and copies their public profile
fields into the published `lecturers` snapshot. Deactivating a lecturer keeps
the existing assignment visible in already published courses; admins must
remove or reactivate an inactive assignment before publishing an updated
course. Lecturer records are never student accounts or course owners.

The API expects the backend database connection to have the same owner-level
access used for the other private `lms` tables. The migration creates no
lecturer or course records.

These endpoints are available at `/docs` when FastAPI is running. The
ATOMS LMS database has one imported course, Python for Beginners, with
free enrollment. The migration itself creates no course records.
Payment, graded exams, and private media delivery are outside this release.
Enrolled-lesson checks protect the API response. Hosted media links need
their own access controls to restrict direct playback or downloads.

## Compiler

The student Compiler offers Python, JavaScript, C, C++, and Java through Judge0 CE. The lesson editor supports up to five sample tests and ten hidden tests per coding exercise. The backend sends only sample details back to the student and persists graded submission counts in Supabase. Apply migration 007 after the course migrations.

Set the backend environment to the base URL of a compatible Judge0 CE service. For a local installation on the same machine, use the loopback URL of the service. Configure its sandbox with network access disabled and keep the runner separate from the app and database. Follow Judge0's deployment documentation for its current host requirements. For a hosted RapidAPI instance, set JUDGE0_URL to the gateway URL and put its API key in JUDGE0_API_KEY. For an authenticated self-hosted service, use JUDGE0_AUTH_TOKEN. Keep these values on the backend and restart FastAPI after updating them.

The same app API works with either provider. Check that the hosted plan supports batch submissions and polling and that the configured language IDs match the provider. The student workspace shows a service-unavailable message until a runner is configured.
# Private lesson videos

In the admin course learning editor, open a video lesson and select **Upload private video**. Upload an MP4 or WebM up to 100 MB, wait for the private draft to save, then publish the course. Use **Test video in lesson view** to preview the draft. If a previous browser-only video is available in the same browser and site address, **Upload existing browser video** copies it to the backend.

FastAPI stores each video file under `backend/private-lesson-videos/` by default. Set `LESSON_VIDEO_DIR` to a persistent private directory to change the location. On a hosted server, mount the same persistent volume for every app instance that handles playback, and include the volume in your backups. Supabase stores the lesson's video ID in the course draft and published snapshot. Back up both the database and the video files.

The video directory sits outside the frontend's static routes. The admin preview requires an admin session. Student playback requires active enrollment and a video attached to a published lesson. FastAPI checks access on media requests and supports HTTP byte ranges for seeking. Public lesson previews do not expose uploaded video IDs. YouTube and other hosted sources still accept playback links through their own settings.

Removing or replacing a lesson video updates the draft reference. Its stored file is kept so the previous publication and other lessons referencing the same upload can continue using it. Cloudflare Stream hosting remains a separate deployment step.
# Local payment testing

Apply `migrations/015_test_payments.sql` to the development database. With `APP_ENV=development`, set `PAYMENT_TEST_COURSES` to a comma-separated list of dedicated published paid test course IDs with enrollment open. Restart FastAPI, sign in as a test student, and choose **Buy course** on a listed course. Select UPI, Cards, or Net banking and choose **Proceed** to complete simulated checkout. My Purchases shows the order, and Admin Payments lets you inspect it and issue a full test refund.

Use a development database and dedicated test courses. Successful simulations grant actual access to the selected test course. A test refund ends the access from that order and retains progress and issued certificates. The simulator accepts no payment details, moves no money, and is disabled outside development.

## Course Q&A updates
Apply `migrations/033_course_question_following.sql` as a database operator
after migration 032 and before starting the updated API. It adds question
titles, optional video timestamps, and follow subscriptions. Existing question
authors are subscribed to their own questions. Restart the API after applying
the migration. Replies and admin answers appear in the student's notifications.