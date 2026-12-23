# Publishing AOTMS LMS

## Deploy the app

Build from the project root with `docker build -t aotms-lms .`, where the Dockerfile can access both the backend and frontend. Run one service behind the host's HTTPS endpoint. The container listens on `PORT` and defaults to 8001. Mount a writable persistent volume at `/data/lesson-videos` for UID 10001 and copy existing private videos there. If deploying without containers, run `python -m uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8001` from the project root behind the HTTPS proxy.

Set `APP_ENV=production`. Set the Supabase project URL, publishable key, admin user ID, database URLs and any required CA file. Supply database and Judge0 credentials through the host's secret settings. The browser uses the Supabase publishable key. The application image excludes the local environment file and private videos.

In Supabase Auth, set the Site URL to the HTTPS origin. Allow the full login and password-reset URLs and use Supabase Auth email for both flows. The built-in service is limited to team addresses and two emails per project per hour. Public signup and recovery email verification remain open. Configure Judge0 and verify it accepts test jobs from the app.

## Back up and migrate

Record the target Supabase project and the applied migration versions. Verify the database backup and retention in that project. Copy the private video volume to independent storage and record its backup date with the database snapshot. Restore both backups into an isolated environment and confirm a login, course enrollment, and private video playback before relying on the backup for release recovery.

On an existing database, apply only pending files from `backend/migrations` in numeric order. Apply `014_assessment_attempts.sql` before starting the new release if the attempts table is absent. Verify the attempts table is private, and that both enrolled exam requests and My Results work through FastAPI. Keep the prior app release and the backup references together for rollback.

## Verify on the deployed origin

Use a fresh browser profile and isolated test accounts. Use a dedicated test course and avoid changing existing student records.

| Role | Expected access |
| --- | --- |
| Signed-out visitor | Can open the catalogue and certificate verification. Protected learning data and admin routes require sign-in. |
| Student without enrollment | Can browse published courses and allowed previews. Private lesson videos, notes, quizzes, and exams require enrollment. |
| Enrolled student | Can complete a lesson, pass a quiz, reopen My Results, and access their own progress. Another student’s records stay private. |
| Admin | Can sign in to the admin interface and access administrative data. Signing out clears the admin session. |

Sign up and confirm an email, sign in, enroll, complete a lesson, and submit a practice quiz. Verify that a qualifying certificate appears in the library and its code opens the public verification page in a signed-out browser. Verify password recovery and logout on the same deployment. On the test exam, confirm that fullscreen resume after refresh preserves the same deadline and saved answers. Record the deployed URL, date, and results in the project checklist.
