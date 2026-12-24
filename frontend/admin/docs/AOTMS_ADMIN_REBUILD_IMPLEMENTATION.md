# AOTMS LMS — Admin Portal Rebuild Implementation Report

## 1. Overview of What Was Built

The Admin Portal inside `frontend/admin/rebuild/` has been rebuilt into a cohesive, database-backed SaaS administration portal sharing the AOTMS Student Dashboard design system (`Inter`, `Space Grotesk`, `common.css`, `dashboard.css`, light/dark theme tokens, and responsive sidebar/topbar shell). Legacy `frontend/admin/html/`, `frontend/admin/css/`, `frontend/admin/js/`, and all `frontend/student/` files were left untouched.

---

## 2. Pages Developed & Upgraded (All 12 Admin Sections)

| Section | Files | Key Capabilities |
|---|---|---|
| **Overview Dashboard** | [`index.html`](index.html), [`overview.js`](overview.js), [`dashboard-charts.js`](dashboard-charts.js) | Welcome header, current date, date range filters (`Today`, `Last 7 days`, `Last 30 days`, `Custom`), refresh, 7 KPI cards with period deltas & drill-down links, Learning Analytics, interactive Learner Growth SVG chart, Revenue Analytics (Gross/Refunds/Net, Daily/Weekly/Monthly, top-selling courses) + Revenue chart, Top Courses table, Pending Actions, Recent Activity (with Learners Log & Audit Log links), Quick Actions, and Platform Health telemetry. |
| **Courses** | [`courses.html`](courses.html), [`course.html`](course.html), [`authoring.js`](authoring.js), [`course-workspace.js`](course-workspace.js) | Status tabs (`All`, `Draft`, `Published`, `Archived`), live Category filter dropdown, search, sortable columns, pagination, Edit & Catalog Preview actions, and full Course Editor (`Details`, `Pricing`, `Curriculum`, `Questions`, `Learners`). |
| **Categories** | [`categories.html`](categories.html), [`authoring.js`](authoring.js) | Create/edit/remove categories with dependency cleanup, drag-and-drop & keyboard reordering, live search filter, and course counts. |
| **Grading & Exams** | [`grading.html`](grading.html), [`review.js`](review.js) | Summary strip (`Total submissions`, `Passed`, `Failed / Timed out`, `Pass rate`), status tabs, course filter, search, score column, and submission inspection dialog. |
| **Learners & Log** | [`learners.html`](learners.html), [`learner-log.html`](learner-log.html), [`learners.js`](learners.js), [`learner-log.js`](learner-log.js), [`learner-log-panel.js`](learner-log-panel.js) | Status tabs (`All`, `Active`, `Not verified`, `Suspended`, `Learners log`), search, Learner Detail view with summary KPIs, course access grant/revoke, orders, results, certificates, and activity history. |
| **Certificates** | [`certificates.html`](certificates.html), [`commerce.js`](commerce.js) | Status tabs (`All`, `Issued`, `Revoked`), search, issued date sorting, public verification links, Certificate PNG Preview & Audit History modal, and revoke/restore dialog. |
| **Moderation** | [`moderation.html`](moderation.html), [`review.js`](review.js) | `Open` / `Resolved` queue, content-type filter (`Review`, `Question`, `Answer`), full report inspection modal, and `Hide` / `Dismiss` resolution actions. |
| **Orders & Payments** | [`orders.html`](orders.html), [`commerce.js`](commerce.js) | Live summary strip (`Total orders`, `Pending checkouts`, `Needs attention`, `Collected this month`), status tabs including `Refund requests`, course filter, date range filter, search, total sorting, CSV export, and Order Detail modal with refund & rejection actions. |
| **Plans & Bundles** | [`plans.html`](plans.html), [`remaining.js`](remaining.js) | Create/edit plans and multi-course bundles, status & search filters, bundle course counts, and billing interval/trial configuration. |
| **Coupons** | [`coupons.html`](coupons.html), [`remaining.js`](remaining.js) | Create/edit discount codes, active/inactive/expired status filtering, expiry badges, and percentage validation. |
| **Settings** | [`settings.html`](settings.html), [`remaining.js`](remaining.js) | Academy general info, Branding (accent color, live logo/favicon previews), live Integrations status table, and read-only Security & Access Control summary. |
| **Audit Log** | [`audit.html`](audit.html), [`review.js`](review.js) | Category tabs, search, target filter, action dropdown, date range (`From` / `Through`), pagination, and Audit Entry inspection dialog. |

---

## 3. Shared Components & Frontend Files

- [`frontend/admin/rebuild/shell.js`](shell.js): Reusable Admin application shell wrapping `PortalNavigation.mountRebuiltAdmin()`. Injects:
  - Consistent **Breadcrumbs** across subpages
  - **Global Search** (`Ctrl/Cmd+K` or button) querying sections + live `/api/v1/admin/dashboard/search` across Courses, Learners, Orders, Certificates, and Categories
  - **Live Notifications** bell & dropdown synced with `/api/v1/admin/dashboard/pending-actions`
  - **Admin Profile Menu** with Admin identity, quick links, Settings, and `#logout` sign-out
  - Shared `window.AdminRebuildShell` formatting and API helpers (`api`, `formatMoney`, `formatDate`, `formatDateTime`, `formatRelative`, `syncNotifications`, `setAdminIdentity`)
- [`frontend/admin/rebuild/dashboard-charts.js`](dashboard-charts.js): Zero-dependency, theme-aware, keyboard-accessible SVG charts (`renderLearnerGrowthChart`, `renderRevenueChart`) with interactive hover/focus tooltips and empty states.
- [`frontend/admin/rebuild/portal.css`](portal.css): Extended with Admin shell, KPI grid, filter bar, quick actions, pending queue, platform health grid, chart, activity stream, skeleton, and management-page filter/modal styles, supporting both light and dark modes.

---

## 4. Backend Files Created or Modified

### Created
- [`backend/admin_dashboard.py`](../../../backend/admin_dashboard.py): Dedicated Admin Dashboard analytics module implementing UTC period resolution (`today`, `7d`, `30d`, `custom`), single-cursor `/bundle`, modular endpoints, global search, and non-secret platform health checks.
- [`backend/tests/test_admin_dashboard.py`](../../../backend/tests/test_admin_dashboard.py): Unit, math, authorization (`401`/`403`/redirect), mocked-database aggregation, search, and secret-redaction tests.

### Modified
- [`backend/main.py`](../../../backend/main.py): Registered `register_admin_dashboard(app, require_admin, course_cursor)`.
- [`backend/admin_authoring.py`](../../../backend/admin_authoring.py): Added optional `category` query filter on `GET /api/v1/admin/authoring/courses`.
- [`backend/admin_review.py`](../../../backend/admin_review.py): Added optional `search` filter, `score` field, and `summary` object (`total`, `passed`, `failed`, `timedOut`, `canceled`, `passRate`) on `GET /api/v1/admin/grading`; added optional `kind` filter on `GET /api/v1/admin/moderation`.
- [`backend/course_certificates.py`](../../../backend/course_certificates.py): Added optional `status` filter (`all`, `issued`, `revoked`) on `GET /api/v1/admin/certificate-directory`.

---

## 5. APIs Reused & Created

### New Endpoints (All Protected by `Depends(require_admin)` + `Cache-Control: no-store`)
- `GET /api/v1/admin/dashboard/bundle` — Single-connection consolidated payload for Overview, Learner Analytics, Revenue Analytics, Top Courses, Recent Activities, and Pending Actions.
- `GET /api/v1/admin/dashboard/overview` — 7 KPI summary metrics, period metadata, and admin identity.
- `GET /api/v1/admin/dashboard/learner-analytics` — Registrations, enrollments, completion rate, quiz/exam pass rate, certificates issued, and `growthSeries`.
- `GET /api/v1/admin/dashboard/revenue-analytics` — Gross/refunds/net revenue, daily/weekly/monthly net benchmarks, failed/pending counts, time series, and top-selling courses.
- `GET /api/v1/admin/dashboard/course-analytics` & `GET /api/v1/admin/dashboard/top-courses` — Course performance table & most popular courses.
- `GET /api/v1/admin/dashboard/enrollment-analytics` — Enrollment trends, completion rate, and popular courses.
- `GET /api/v1/admin/dashboard/recent-activities` — Filtered milestone stream from `lms.learner_events` + `lms.admin_events` preview.
- `GET /api/v1/admin/dashboard/pending-actions` — Publish-ready draft validation (`publication_data`), pending refund requests, open moderation reports, and failed/attention-needed orders.
- `GET /api/v1/admin/dashboard/platform-health` — Live checks for Backend API, PostgreSQL (`select 1, to_regclass('lms.courses') is not null` with latency), Private Storage (read/write access on `video_directory()`), Video Delivery, Payment Gateway / Test Mode, and Judge0 (`/languages` 1.5s probe). Distinguishes `Operational`, `Degraded`, `Not configured`, `Disconnected`, and `Unknown`.
- `GET /api/v1/admin/dashboard/search` — Unified Admin search across Courses, Learners, Orders, Certificates, and Categories.

### Existing Endpoints Reused
- `GET /api/v1/admin/overview` (preserved intact for backward compatibility)
- `/api/v1/admin/authoring/*`, `/api/v1/admin/courses/*`, `/api/v1/admin/learners*`, `/api/v1/admin/students/{id}`, `/api/v1/admin/learner-events`, `/api/v1/admin/grading`, `/api/v1/admin/moderation*`, `/api/v1/admin/payments*`, `/api/v1/admin/certificate-*`, `/api/v1/admin/certificates/*`, `/api/v1/admin/commerce/*`, `/api/v1/admin/audit*`, `/api/v1/admin/settings/*`, `/api/v1/platform/*`.

---

## 6. Dashboard Metrics & Calculation Logic

- **Timezone Convention:** All period boundaries and `generate_series` buckets use **UTC** (`timezone.utc`, `at time zone 'UTC'`), matching `payments.py`, `course_certificates.py`, `final_exams.py`, and `study_planner.py`.
- **Previous-Period Comparisons:** Each date range (`today` = 1d, `7d` = 7d, `30d` = 30d, `custom` = `N`d up to 366d) compares against the immediately preceding contiguous `N`-day window. When the previous baseline is `0` and current `> 0`, `changePercent` is `null` (rendered as `"New in selected period"` rather than fabricating a percentage).
- **Revenue & Refunds:**
  - **Gross Revenue:** `SUM(amount_minor)` where `status IN ('paid', 'refunded')` and `paid_at` falls in the selected period.
  - **Refunds:** `SUM(amount_minor)` where `status = 'refunded'` and `closed_at` falls in the selected period.
  - **Net Revenue:** `Gross Revenue - Refunds`.
  - **Exclusions:** `failed`, `pending`, and `expired` orders are never counted as revenue; aggregates select directly over `lms.test_orders` (PK `id`) without fan-out joins.
- **Course Completion Rate:** Ratio of enrollments where completed published lessons (`lp.done = true`) `>=` total published lessons in that course's curriculum.
- **Quiz & Exam Pass Rate:** Ratio of `Passed` attempts to finished attempts (`state IN ('Passed', 'Failed', 'Timed out')`) in `lms.assessment_attempts` within the selected period.
- **Courses Ready for Publishing:** Unpublished, non-archived drafts (`published is null and archived_at is null`) validated through `courses.publication_data(draft)`.

---

## 7. Authentication & Security Measures

- Every `/api/v1/admin/dashboard/*` route requires `Depends(require_admin)` (Supabase bearer JWT + confirmed email + UUID match against `ADMIN_USER_ID`) and emits `Cache-Control: no-store`.
- All `/admin/*` static pages remain guarded by `protect_admin_pages` middleware checking the `HttpOnly; SameSite=Strict` `aotms_admin_session` cookie.
- All SQL queries use parameterized `%s` placeholders (`pg8000`) — zero string interpolation of user inputs.
- All frontend DOM rendering uses `document.createElement` + `textContent` — zero raw HTML injection.
- `/api/v1/admin/dashboard/platform-health` exposes only service status labels without database URLs, credentials, tokens, or filesystem paths.

---

## 8. Verification & Test Results

### Refinement & QA Pass (2026-12-17)
- **Live DB Data & Health Audit:** Validated `/api/v1/admin/dashboard/bundle` and `/platform-health` directly against the configured Supabase PostgreSQL database (`4` learners, `3` courses, `1` paid order `₹1,499`, `0` refunds, `0` failed payments). Fixed a `pg8000` tuple-vs-list check (`cursor.fetchone() == (1,)` -> `row[0] == 1`) in `check_platform_health` so PostgreSQL accurately reports `Operational` with measured latency, and aligned all 6 services to report `Operational`, `Degraded`, `Not configured`, `Disconnected`, or `Unknown` honestly.
- **UI/UX & Responsive Grid Refinements:** Updated `.admin-kpi-grid` in `portal.css` and `index.html` to a balanced 4-column desktop grid (with the Net Revenue card spanning 2 columns so all 7 KPI cards align into two full rows with zero orphan slots), 2-column tablet/laptop grid, and 1-column mobile stack; replaced absolute-positioned KPI labels with flex `.kpi-card-head` rows; added active sidebar icon accenting and `#dashboardBody[data-loading="true"]` transition feedback during filter/refresh updates.
- **Backend Unit Tests:** `30 passed, 0 failed` (`tests/test_admin_dashboard.py`, `tests/test_course_lifecycle.py`, `tests/test_course_certificates.py`, `tests/test_lesson_videos.py`, `tests/test_study_planner.py`), including mocked cache hit, `?refresh=true` bypass, and `clear_dashboard_cache()` verification.
- **JavaScript Syntax & Asset Verification:** `node --check` passed on all 11 `.js` files in `frontend/admin/rebuild/`, and `verify_rebuild.py` confirmed all HTML asset paths and DOM `#id` bindings.
- **Live Supabase Performance Benchmark (`30d` range, `TestClient` + `main.app`):**
  - Baseline DB query sum (sequential before consolidation): `11393.5 ms` cold (`overview=3320.2`, `learners=3544.8`, `revenue=1932.5`, `courses=818.9`, `activities=781.9`, `pending=995.2`).
  - Post-optimization warm DB query sum (after CTE consolidation): `6008.8 ms` (`overview=604.1`, `learners=946.3`, `revenue=1920.0`, `courses=1129.1`, `activities=1021.7`, `pending=387.6`).
  - Priority 1 parallel HTTP wall-clock (`overview` + `pending-actions`, warm DB): `1036.4 ms`.
  - All 6 dashboard endpoints in parallel HTTP (`?refresh=true`, warm DB): `2876.6 ms` wall-clock.
  - 30s In-Memory Cache hit across all 7 endpoints sequentially: `61.7 ms` total (`8.1–10.0 ms` per endpoint), preserving `Cache-Control: no-store`.

---

## 9. Known Limitations & Safe Migration Plan

### Known Limitations
- **Simulated Payments Only:** Commerce endpoints (`lms.test_orders`, `payments.py`) run in test-mode INR (`PAYMENT_TEST_COURSES` when `APP_ENV=development`); live Razorpay/payment gateway callbacks are not connected yet.
- **No Manual Essay Grading:** Grading displays automated quiz, final exam, and Judge0 coding results; manual rubric grading for open-ended assignments is not part of the existing backend schema.
- **Remaining Network RTT Bottleneck:** Because Supabase PostgreSQL runs remotely (~220–330ms network RTT per SQL statement), first-time cold connection (`~1270 ms`) and uncached multi-query analytics (`revenue-analytics` ~1920ms DB time) still dominate cold load latency until co-located or warmed.
- **Playwright Browser Run in Sandbox:** Automated Playwright launch in the Windows sandbox terminated with `TransactNamedPipe: The pipe has been ended`; frontend rendering was verified via static DOM/ID checks, JS syntax checks, and live FastAPI `TestClient` benchmarks.

### Safe Cutover & Migration Plan
1. **Stage 1 (Current State):** `/admin` redirects to `/admin/rebuild/index.html`, while legacy `/admin/html/*` remains intact on disk as an instant rollback target.
2. **Stage 2 (Staging Verification):** Start FastAPI against staging Supabase (`uvicorn main:app --port 8001`), sign in as `ADMIN_USER_ID` and as a Student test account, and walk through all 12 rebuild pages (including creating/publishing a draft, granting/revoking learner access, processing a test refund, revoking/restoring a certificate, and resolving a moderation report) in light/dark themes across desktop (1280px) and mobile (390px) viewports.
3. **Stage 3 (Production Cutover & Cleanup):** Keep legacy `frontend/admin/html/`, `css/`, `js/` archived or tagged in Git for one release cycle before removal, ensuring `APP_ENV=production` disables `PAYMENT_TEST_COURSES` simulation and sets `Secure` admin cookies over HTTPS.
