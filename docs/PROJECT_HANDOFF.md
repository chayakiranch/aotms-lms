# AOTMS LMS handoff

Open the new chat in `D:\Atoms projects\lms-html`. Use the [project checklist](PROJECT_CHECKLIST.md) for task status and the [database guide](DATABASE_GUIDE.md) for the architecture, table map, and SQL examples.

## Current project

- The student and admin portals use HTML, CSS, and JavaScript. FastAPI serves both and accesses Supabase-hosted PostgreSQL. Supabase Auth manages accounts. The backend allows the account matching `ADMIN_USER_ID` into the admin portal.
- **Python for Beginners** is the free pilot. Course drafts and published snapshots are stored separately. The pilot certificate requires 30 items, including three backend-graded quizzes. Live issuance and public verification worked. Admin can search, revoke, and restore certificates.
- Private lesson upload and enrollment-gated playback work locally with MP4 and WebM files up to 100 MB. The backend stores the files under `backend/private-lesson-videos/` by default. Supabase stores the lesson references. Preserve the files and keep originals backed up. Cloudflare Stream is a pending hosted option.
- Student profile name, photo, and mobile number are saved in Supabase. The admin directory, activity, and audit screens use real records. Migration `013_accounts_and_audit.sql` was applied to the configured database.
- Course notes, reviews, Q&A, announcements, Study Plan, and the Judge0 compiler are implemented. Remaining verification is listed in the checklist.

## Final exams and My Results

The exam player and My Results use saved assessment attempts. Refreshing resumes the active exam with saved answers and the same deadline. Deploy migration `014_assessment_attempts.sql` before running the updated backend against Supabase. The checklist tracks verification.

## Run locally

```powershell
cd "D:\Atoms projects\lms-html\backend"
python -m uvicorn main:app --host 127.0.0.1 --port 8001
```

Open the [local student portal](http://127.0.0.1:8001/student/html/index.html). Stop the server with **Ctrl+C** in its PowerShell window. If port 8001 is busy, identify the existing listener before starting another server.

Keep secrets in `backend/.env`. Use `backend/.env.example` for setting names. Keep password recovery link-based for now. Use isolated test data for changes to progress and certificates.
