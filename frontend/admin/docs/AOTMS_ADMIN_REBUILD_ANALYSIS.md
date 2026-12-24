# AOTMS LMS — Complete Admin Portal Rebuild Analysis

## 1. Executive Summary & Scope

This document analyzes the entire **AOTMS LMS** codebase prior to completing and upgrading the rebuilt Admin Portal inside `frontend/admin/rebuild/`.

- **Role Model:** Strictly two roles — **Admin** (single platform owner defined by `ADMIN_USER_ID`) and **Student** (all other verified `auth.users` accounts). No instructor/teacher/staff portal roles are introduced; lecturer attribution continues to use `lms.lecturers` managed by Admin.
- **Location Constraint:** All rebuilt Admin UI work lives strictly inside `frontend/admin/rebuild/`. Legacy `frontend/admin/html/`, `frontend/admin/css/`, `frontend/admin/js/`, and all `frontend/student/` files remain untouched.
- **Backend Constraint:** Reuse existing FastAPI routes and PostgreSQL schema in `backend/`. Add dedicated `/api/v1/admin/dashboard/*` endpoints (and narrow non-breaking query enhancements where needed) without duplicating course, payment, or learner business logic.

---

## 2. Complete Project Architecture Analysis

### A. Frontend Architecture
1. **Shared Design System (`frontend/shared/`):**
   - `css/common-base.css` & `css/common.css`: Defines the AOTMS design tokens (`--ink`, `--ink-soft`, `--muted`, `--bg`, `--surface`, `--card`, `--line`, `--line-strong`, `--brand`, `--brand-fill`, `--brand-soft`, `--green`, `--amber`, `--red`, `--purple`, `--radius`, `--font-body: Inter`, `--font-head: Space Grotesk`), dark theme variables (`:root[data-theme="dark"]`), `.btn`, `.icon-btn`, and focus styles.
   - `css/dashboard.css`: Defines the Student Dashboard shell (`.student-shell`, collapsible pinned/hover `.student-sidebar`, sticky `.student-topbar`, `.welcome-panel`, `.stat-grid`, `.stat-card`, `.panel`, `.panel-heading`, `.section-kicker`, `.notification-panel`, `.profile-panel`, `.site-search-panel`, `.activity-chart`, and full dark-mode rules).
   - `js/portal-navigation.js`: Provides `PortalNavigation.mount()` (student) and `PortalNavigation.mountRebuiltAdmin()` (admin rebuild shell). Currently `mountRebuiltAdmin()` strips topbar search, notifications, and profile menu down to `[themeToggle, #logout]`.
   - `js/theme-init.js` & `js/theme-toggle.js`: System/light/dark theme switcher persisted in `localStorage.aotmsTheme`.
   - `js/platform-branding.js`: Fetches `/api/v1/platform/branding` and applies custom accent color, logo, and favicon.
   - `js/course-api.js`: Shared fetch wrapper using `window.studentAuthClient` Supabase JWT.
   - **Charting Library:** None installed. Existing dashboard charts use clean HTML/CSS/SVG.

2. **Existing Legacy Admin (`frontend/admin/html/`, `css/`, `js/`):**
   - Superseded multi-view portal (`admin.html`, `students.html`, `courses.html`, `lecturers.html`, `certificates.html`, `activity.html`, `payments.html`, `audit.html`, `settings.html`). Must remain untouched.

3. **Existing Rebuilt Admin (`frontend/admin/rebuild/`):**
   - Currently contains Phase 1–9 foundations (`index.html`, `courses.html`, `course.html`, `categories.html`, `grading.html`, `learners.html`, `learner-log.html`, `certificates.html`, `moderation.html`, `orders.html`, `plans.html`, `coupons.html`, `settings.html`, `audit.html`, `portal.css`, `shell.js`, `overview.js`, `authoring.js`, `course-workspace.js`, `learners.js`, `learner-log.js`, `learner-log-panel.js`, `commerce.js`, `review.js`, `remaining.js`).
   - **Current Gaps Across `frontend/admin/rebuild/`:**
     - **Shared Shell (`shell.js`):** Missing topbar Global Search, live Notifications dropdown (pending refunds, moderation reports, failed payments, publish-ready drafts), Admin Profile dropdown menu, and consistent Breadcrumbs across pages.
     - **Overview (`index.html`, `overview.js`):** Only shows 5 static counters and 8 recent courses. Missing welcome banner, date range filters (`Today`, `Last 7 days`, `Last 30 days`, `Custom`), refresh control, 7 KPI cards with period comparisons, Learning Analytics, interactive Learner Growth Chart, Revenue Analytics + Chart (Gross/Refunds/Net/Daily/Weekly/Monthly/Top-selling), Top Courses performance table, Recent Activity feed, Pending Actions panel, Quick Actions, and Platform Health widget.
     - **Courses (`courses.html`):** Missing breadcrumbs, category filter, and quick view/preview/publish shortcuts in the table.
     - **Categories (`categories.html`):** Missing breadcrumbs and live search filter.
     - **Grading (`grading.html`):** Missing pass/fail summary KPIs, learner/lesson search filter, and submission detail modal.
     - **Learners (`learners.html`):** Missing summary metrics/breadcrumbs and tabbed/card-structured learner profile detail view.
     - **Certificates (`certificates.html`):** Missing certificate preview/detail modal (PNG preview + audit history from `/api/v1/admin/certificate-records/{code}`) and status filter (`Issued` / `Revoked`).
     - **Moderation (`moderation.html`):** Missing breadcrumbs, content-type filter, and full report inspection modal.
     - **Orders (`orders.html`):** Missing live order summary KPIs (`orders`, `pending`, `attention`, `collected` already returned by backend), `Refund requests` filter tab, date range filter, and course filter.
     - **Plans & Bundles / Coupons (`plans.html`, `coupons.html`):** Missing breadcrumbs, search/status filtering, expired status badge on coupons, and bundle course count column.
     - **Settings (`settings.html`):** Missing breadcrumbs, live logo/favicon preview, and read-only Security & Environment posture summary (non-secret).
     - **Audit Log (`audit.html`):** Missing date range filter (already supported by backend), detail inspection dialog, and breadcrumbs.

---

### B. Backend & Database Mapping

| Admin Section | Existing Backend APIs Reused | Database Tables | Additional Backend Support Needed |
|---|---|---|---|
| **Overview** | `GET /api/v1/admin/overview` (preserved), `GET /api/v1/admin/settings/integrations` | `auth.users`, `lms.account_profiles`, `lms.courses`, `lms.enrollments`, `lms.lesson_progress`, `lms.assessment_attempts`, `lms.issued_certificates`, `lms.test_orders`, `lms.community_reports`, `lms.learner_events`, `lms.admin_events` | New `backend/admin_dashboard.py` (`/api/v1/admin/dashboard/bundle`, `/overview`, `/learner-analytics`, `/revenue-analytics`, `/course-analytics`, `/recent-activities`, `/pending-actions`, `/platform-health`) |
| **Courses** | `GET /api/v1/admin/authoring/courses`, `GET/PUT/POST/DELETE /api/v1/admin/courses/*`, `GET /api/v1/admin/courses/{id}` | `lms.courses`, `lms.course_categories`, `lms.enrollments`, `lms.course_reviews`, `lms.lecturers` | Optional `category` filter on `GET /api/v1/admin/authoring/courses` or client/endpoint support |
| **Categories** | `GET/POST/PUT/DELETE /api/v1/admin/authoring/categories*` | `lms.course_categories`, `lms.courses` | None — complete |
| **Grading** | `GET /api/v1/admin/grading`, `GET /api/v1/admin/authoring/courses` | `lms.assessment_attempts`, `lms.coding_submissions`, `lms.courses`, `auth.users` | Optional search/summary stats or detail endpoint in `admin_review.py` |
| **Learners** | `GET /api/v1/admin/learners`, `GET /api/v1/admin/students/{id}`, `GET /api/v1/admin/learners/{id}/orders`, `POST/DELETE /api/v1/admin/authoring/courses/{id}/learners`, `GET /api/v1/admin/learner-events` | `auth.users`, `lms.account_profiles`, `lms.enrollments`, `lms.lesson_progress`, `lms.assessment_attempts`, `lms.issued_certificates`, `lms.test_orders`, `lms.learner_events` | None — complete |
| **Certificates** | `GET /api/v1/admin/certificate-directory`, `GET /api/v1/admin/certificate-records/{code}`, `PATCH /api/v1/admin/certificates/{code}` | `lms.issued_certificates`, `lms.admin_events`, `auth.users` | Optional `status` filter on `certificate-directory` (or use `certificate-records`) |
| **Moderation** | `GET /api/v1/admin/moderation`, `POST /api/v1/admin/moderation/{id}` | `lms.community_reports`, `lms.community_hidden`, `lms.course_reviews`, `lms.course_questions`, `lms.course_question_replies` | None — complete |
| **Orders** | `GET /api/v1/admin/payments`, `GET /api/v1/admin/payments/courses`, `GET /api/v1/admin/payments/{id}`, `POST /api/v1/admin/payments/{id}/refund`, `POST /api/v1/admin/payments/{id}/reject-refund-request` | `lms.test_orders`, `lms.enrollments`, `lms.courses`, `auth.users` | None — backend already supports `search`, `status`, `access`, `course`, `refund_request`, `start`, `end`, `sort`, `direction`! |
| **Plans & Bundles** | `GET/POST/PUT /api/v1/admin/commerce/plan`, `GET/POST/PUT /api/v1/admin/commerce/bundle` | `lms.commerce_definitions`, `lms.courses` | None — complete |
| **Coupons** | `GET/POST/PUT /api/v1/admin/commerce/coupon` | `lms.commerce_definitions` | None — complete |
| **Settings** | `GET /api/v1/platform/settings`, `PUT /api/v1/admin/settings/general`, `GET /api/v1/platform/branding`, `PATCH /api/v1/admin/settings/branding`, `GET /api/v1/admin/settings/integrations` | `lms.platform_settings`, `lms.admin_events` | None — complete |
| **Audit Log** | `GET /api/v1/admin/audit`, `GET /api/v1/admin/audit/filters` | `lms.admin_events` | None — backend already supports `start`, `end`, `actor`, `category`, `action`, `target`, `search`, `page`! |

---

## 3. Security & Authorization Model

1. **Page-Level Gate:** `backend/main.py` `protect_admin_pages` middleware checks the `HttpOnly; SameSite=Strict` cookie `aotms_admin_session` against Supabase Auth and `ADMIN_USER_ID` before serving any static file under `/admin/*`. Unauthorized requests redirect to `/student/html/login.html?resume=admin`.
2. **API-Level Gate:** Every admin endpoint uses `Depends(require_admin)`, which validates the `Authorization: Bearer <jwt>` token via Supabase and checks `user["id"] == ADMIN_USER_ID`. Students receive `403 Admin access required.`; unauthenticated requests receive `401 Sign-in required.`.
3. **Data Protection:** No secrets, database URLs, Supabase keys, or Judge0 keys are returned in any API response or stored in frontend JS. All responses carry `Cache-Control: no-store`.

---

## 4. Implementation Plan (Inside `frontend/admin/rebuild/` & Backend Dashboard APIs)

1. **Shared Admin Application Shell (`rebuild/shell.js` + `rebuild/portal.css`):**
   - Enhance `shell.js` to upgrade the mounted topbar with:
     - Global Search (`Cmd/Ctrl+K` or click) searching admin pages, courses, learners, orders, and certificates.
     - Live Notifications bell & popover (fetching `/api/v1/admin/dashboard/pending-actions` once per session/refresh).
     - Admin Profile popover menu (displaying Admin identity, quick links to Overview/Courses/Learners/Settings, and `#logout`).
     - Breadcrumb & date helpers.
2. **Overview Dashboard (`rebuild/index.html`, `rebuild/overview.js`, `rebuild/dashboard-charts.js`):**
   - Full SaaS dashboard layout matching Student Dashboard aesthetics: Welcome card + current date, Date filter bar (`Today`, `Last 7 days`, `Last 30 days`, `Custom`) + Refresh, 7 KPI cards, Learning Analytics + SVG/CSS Learner Growth Chart, Revenue Analytics + SVG/CSS Revenue Chart + Top Selling Courses, Top Courses Performance Table, Pending Actions, Recent Activity (with links to Learners Log & Audit Log), Quick Actions, and Platform Health widget.
3. **Upgrade All 11 Management Pages in `frontend/admin/rebuild/`:**
   - **Courses (`courses.html`, `authoring.js`):** Add breadcrumbs, category filter, quick action links (Edit, Preview in Catalog), and clean empty/loading states.
   - **Categories (`categories.html`, `authoring.js`):** Add breadcrumbs and live search filter.
   - **Grading (`grading.html`, `review.js`):** Add breadcrumbs, summary stat cards, search input, and submission detail dialog.
   - **Learners (`learners.html`, `learner-log.html`, `learners.js`):** Add breadcrumbs, clean profile summary cards, and polished layout.
   - **Certificates (`certificates.html`, `commerce.js`):** Add breadcrumbs, status filter (`All` / `Issued` / `Revoked`), and Certificate Preview & Audit History modal.
   - **Moderation (`moderation.html`, `review.js`):** Add breadcrumbs, content kind filter (`All` / `Review` / `Question` / `Answer`), and full detail view.
   - **Orders (`orders.html`, `commerce.js`):** Add breadcrumbs, live summary KPIs (`Total Orders`, `Pending`, `Needs Attention`, `Month Collected`), `Refund Requests` tab, date range filter, and course filter.
   - **Plans & Bundles / Coupons (`plans.html`, `coupons.html`, `remaining.js`):** Add breadcrumbs, search/status filters, expired coupon indicator, and bundle course counts.
   - **Settings (`settings.html`, `remaining.js`):** Add breadcrumbs, live logo/favicon preview, and read-only Security & Access summary.
   - **Audit Log (`audit.html`, `review.js`):** Add breadcrumbs, date range filter (`From` / `Through`), and audit entry detail modal.
4. **Testing & Documentation:**
   - Unit + security tests in `backend/tests/test_admin_dashboard.py`.
   - End-to-end verification in browser + regression test run.
   - Create `AOTMS_ADMIN_REBUILD_IMPLEMENTATION.md` and `AOTMS_ADMIN_REBUILD_CHANGELOG.md` inside `frontend/admin/rebuild/` with a safe cutover/migration checklist.
