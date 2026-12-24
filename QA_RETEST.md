# Authenticated QA retest

The supplied administrator and student accounts both completed real Supabase sign-in and reached their respective portals. Credentials and tokens are excluded from this report.

## Coverage

- Ran the workspace backend on a separate local port because the audit environment could not reach port 8001.
- Opened all 14 admin and 18 student HTML routes in Microsoft Edge with the real authenticated sessions.
- Resized each loaded page to all seven requested sizes, for 224 layout samples. All routes loaded, including the legacy admin redirect.
- Checked document overflow, visible headings, uncaught JavaScript exceptions and observed local HTTP errors. This was a read-only smoke test, with non-GET requests blocked after login. It does not establish that every form, modal or write workflow passes.
- Real sign-ins can create authentication sessions and login audit entries. No payments, emails, deletions, enrollments or account edits were submitted.

## Previous findings

| ID | Retest result |
|---|---|
| QA-001 | **Confirmed with real data.** An enrolled course with a video sample opened its preview, but the action was hidden and a TypeError occurred. The original [preview screenshot](qa-screenshots/target-student-course-390.png) used synthetic data. |
| QA-002 | **Confirmed.** An unknown student URL returned HTTP 404 with JSON. The existing 404 HTML page returned HTTP 200 when opened directly. [Original screenshot](qa-screenshots/live-missing-route.png). |
| QA-003 | **Excluded from retest** at the owner's request. |
| QA-004 | **Confirmed with real data.** At 1366×768 in the light theme, the student sidebar label measured 2.60:1 and the admin top-bar label 2.94:1. |
| QA-005 | **Not remeasured.** The earlier public-page touch-target measurements remain in the original report. |

## QA-006 · High · Intermittent student session rejection

- **Page** — `/student/html/login.html` and `POST /api/v1/auth/session`.
- **Steps** — Sign in using the supplied valid student account. Repeat only if the issue does not occur.
- **Expected** — A successful Supabase sign-in is accepted by the portal and opens the student dashboard.
- **Actual** — On multiple runs Supabase returned 200, then the app's session creation returned 401 and the login page displayed “Sign-in is unavailable right now. Please try again.” A later session check accepted the existing token, and a separate normal login succeeded.
- **Screenshot** — [Masked login error](qa-screenshots/live-student-session-error.png).
- **Likely files** — `backend/main.py` session verification, `backend/fast_auth.py` token verification and `frontend/student/js/login.js` error handling.
- **Uncertainty** — The rejection was intermittent. The precise server-side cause was not established. A diagnostic run with successful login reported successful token verification.

## Additional layout observation

The checkout route without a selected course measured 2 CSS pixels of document overflow at 430×932. The coupon controls extended beyond the document client width. This was a single measurement, so the visual impact and behavior with a real order remain unverified.

## Limits

The original audit remains in [ISSUES.md](ISSUES.md). This retest used real accounts with read-only page checks. It did not verify password-reset delivery, checkout, uploads, grading, code execution or other state-changing flows. The preview test used a real published course with a sample and an active enrollment. No source code was changed.
