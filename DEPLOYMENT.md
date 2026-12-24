# Deploy AOTMS LMS

## Render

Create a **Web Service** from this repository, branch `main`, using the root directory of the repository. Use the Python runtime.

- Build command: `pip install -r backend/requirements.txt`
- Start command: `cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT`
- Health check: `/healthz`
- Set `APP_ENV=production`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ADMIN_USER_ID`, and `COURSE_DATABASE_URL` in Render's environment settings. Use the same Supabase project as your LMS. Set `RECOVERY_DATABASE_URL` if required by your setup. Set the database CA file variables to `supabase-db-ca.crt` when using the bundled CA.
- Never commit database passwords, API secrets or your local .env file.
- Apply any outstanding SQL migrations to the target Supabase database as a database operator before use.

The included render.yaml can also be used as a Blueprint. A health check confirms the process is running, not that Supabase is configured correctly.

### Private lesson uploads

The app stores uploaded videos and documents on the backend filesystem. Attach a persistent disk to a paid Render service and mount it at `/var/data`. Set `LESSON_VIDEO_DIR=/var/data/lesson-videos` and `DOCUMENT_STORAGE_DIR=/var/data/lesson-documents`. Copy existing private files to the matching directories securely, retaining their UUID filenames. GitHub does not contain these files. Without a persistent disk, uploads can disappear on redeploy. External video links continue to depend on their own hosting.

## Vercel

Import this repository with root directory `.` and Framework Preset **Other**. The build command is configured in vercel.json.

Set the build environment variable `RENDER_API_URL` to the Render service's HTTPS origin, for example `https://your-service.onrender.com`. Redeploy after changing it. The build generates static pages and routes `/api/*` through Vercel to Render, keeping browser requests on the frontend origin.

In Supabase Auth URL settings, set the Site URL to the Vercel production origin and add the required password recovery redirect URL for `/student/html/reset-password.html`. Check your configured email templates and redirect allowlist.

## Verify

Open the Vercel URL and test student and admin sign-in, course browsing, enrollment, classroom playback, notes, uploads and password recovery. Production mode disables simulated payments. Configure a real payment provider separately if needed. Large media uploads and streaming should be checked through the deployed proxy; consider private object storage if the proxy or disk limits become a concern.
