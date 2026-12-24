# AOTMS LMS — Admin Portal Rebuild Changelog

All changes made during the complete Admin Portal rebuild inside `frontend/admin/rebuild/` and supporting dashboard backend APIs. Previous project documentation and legacy admin files were preserved intact.

## [2026-12-17] — Complete Admin Portal Rebuild (`frontend/admin/rebuild/`)

### Added
- **`frontend/admin/rebuild/AOTMS_ADMIN_REBUILD_ANALYSIS.md`**: Full architectural, frontend, backend, database, security, and integration analysis prior to rebuild completion.
- **`frontend/admin/rebuild/AOTMS_ADMIN_REBUILD_IMPLEMENTATION.md`**: Implementation report, metrics definitions, security summary, test results, and staged migration plan.
- **`frontend/admin/rebuild/AOTMS_ADMIN_REBUILD_CHANGELOG.md`**: Rebuild changelog.
- **`frontend/admin/rebuild/dashboard-charts.js`**: Interactive, keyboard-accessible, theme-aware SVG charts for Learner Growth (with previous-period comparison) and Revenue Analytics (Net revenue + Refunds).
- **`backend/admin_dashboard.py`**: New FastAPI router (`/api/v1/admin/dashboard/*`) providing:
  - `GET /bundle`, `/overview`, `/learner-analytics`, `/revenue-analytics`, `/course-analytics`, `/top-courses`, `/enrollment-analytics`, `/recent-activities`, `/pending-actions`, `/platform-health`, and `/search`.
- **`backend/tests/test_admin_dashboard.py`**: Unit, security (`401`/`403`/redirect), SQL aggregation, and secret-redaction tests for the Admin Dashboard APIs.

### Changed
- **`backend/main.py`**: Registered `register_admin_dashboard(app, require_admin, course_cursor)`.
- **`backend/admin_authoring.py`**: Added optional `category` query parameter filtering to `GET /api/v1/admin/authoring/courses`.
- **`backend/admin_review.py`**: Added `search`, `score`, and `summary` statistics to `GET /api/v1/admin/grading`, and `kind` filtering to `GET /api/v1/admin/moderation`.
- **`backend/course_certificates.py`**: Added optional `status` filter (`all`, `issued`, `revoked`) to `GET /api/v1/admin/certificate-directory`.
- **`frontend/admin/rebuild/shell.js`**: Upgraded the shared Admin topbar shell with Breadcrumbs, Global Search (`Ctrl/Cmd+K`), Live Notifications dropdown synced with pending actions, Today's Date indicator, Admin Profile dropdown menu, and shared formatting/API utilities (`window.AdminRebuildShell`).
- **`frontend/admin/rebuild/index.html` & `overview.js`**: Rebuilt the Overview Dashboard with welcome hero, date range filters (`Today`, `Last 7 days`, `Last 30 days`, `Custom`), refresh button, 7 KPI cards with period deltas, Quick Actions, Pending Actions, Platform Health widget, Learning Analytics & Learner Growth chart, Revenue Analytics & Revenue chart, Top Courses performance table, and filtered Recent Activity + Audit preview.
- **`frontend/admin/rebuild/courses.html` & `authoring.js`**: Added category filter dropdown, row Edit/Catalog Preview actions, and category search filtering (`categories.html`).
- **`frontend/admin/rebuild/grading.html`, `moderation.html`, `audit.html`, & `review.js`**: Added grading summary KPI strip, search, score column, and inspection modals for Grading, Moderation (with content-type filter), and Audit Log (with date range filters).
- **`frontend/admin/rebuild/orders.html`, `certificates.html`, & `commerce.js`**: Added live Order summary KPI strip, `Refund requests` tab, course & date range filters on Orders; added `All`/`Issued`/`Revoked` tabs and Certificate PNG Preview & History modal on Certificates.
- **`frontend/admin/rebuild/learners.js`**: Preserved breadcrumbs and added learner profile summary KPI cards.
- **`frontend/admin/rebuild/remaining.js`**: Added search & status filters on Plans/Bundles & Coupons, expired coupon badges, bundle course counts, live branding logo/favicon previews, and read-only Security & Access overview in Settings.
- **`frontend/admin/rebuild/portal.css`**: Added responsive light/dark styles for the upgraded Admin topbar, Overview dashboard, charts, skeletons, and management page strips/modals.

## [2026-12-17] — Admin Dashboard UI/UX Refinement & Live Data/Health Validation

### Fixed
- **`backend/admin_dashboard.py`**:
  - Fixed `generate_series` parameter casting (`interval %s` → `%s::interval`) in `fetch_learner_analytics` and `fetch_revenue_analytics`, resolving `503 Service Unavailable` on `/api/v1/admin/dashboard/bundle`.
  - Fixed `pg8000` `fetchone()` list-vs-tuple comparison in `check_platform_health` (`row[0] == 1` + `to_regclass('lms.courses') is not null` + round-trip latency) so PostgreSQL no longer falsely reports `Degraded` when connected.
  - Standardized all 6 Platform Health services (`Backend API`, `PostgreSQL`, `Storage service`, `Video delivery`, `Payment gateway`, `Compiler / Judge0`) to distinguish `Operational`, `Degraded`, `Not configured`, `Disconnected`, and `Unknown`.

### Refined
- **`frontend/admin/rebuild/index.html`, `overview.js`, & `portal.css`**:
  - Balanced the 7-card `.admin-kpi-grid` into a 4-column desktop grid (Net Revenue spanning 2 columns so rows are 4+4 with no orphan slot), 2-column laptop/tablet grid, and 1-column mobile layout.
  - Replaced absolute-positioned `.stat-label` inside `.admin-kpi-card` with flex `.kpi-card-head` rows (icon + label + directional arrow) and added Gross/Refunds breakdown to the Revenue KPI card.
  - Added active sidebar icon accenting (`.student-nav-link[aria-current="page"] .nav-icon`) and `#dashboardBody[data-loading="true"]` visual feedback during filter/refresh transitions.
- **`backend/tests/test_admin_dashboard.py`**: Updated health ping mock to match `select 1, to_regclass('lms.courses') is not null`; all 29 backend unit tests pass.

## [2026-12-17] — Admin Portal Performance Optimization

### Optimized
- **`backend/database.py`**: Increased `course_connections = LifoQueue(maxsize=8)` (from `4`) to support parallel dashboard section requests without pool starvation.
- **`backend/admin_dashboard.py` & `backend/main.py`**:
  - Consolidated sequential queries via `_has_tables()` and unified CTEs in `fetch_overview_data` (7→2 queries), `fetch_learner_analytics` (8→3 queries), and `fetch_pending_actions` (5→3 queries), cutting warm DB query sum from `11393.5 ms` (cold baseline) / `6008.8 ms` (warm optimized).
  - Added thread-safe 30s in-memory `_DASHBOARD_CACHE` (15s for platform health) keyed by `(admin["id"], endpoint, params)` with `?refresh=true` bypass, `clear_dashboard_cache()` wired into `end_admin_session`, and `Cache-Control: no-store` preserved.
- **`frontend/admin/rebuild/index.html`, `overview.js`, `portal.css`**:
  - Replaced monolithic dashboard loading with 3-tier priority loading: Priority 1 (`overview` + `pending-actions` immediately), Priority 2 (`learner-analytics` + `revenue-analytics` concurrently), Priority 3 (`course-analytics` + `recent-activities` lazy-loaded via `IntersectionObserver` with `260px` rootMargin).
  - Added independent per-section `Promise.allSettled` state, dimension-matched loading skeletons (`.dash-skel-*`), `@media (prefers-reduced-motion: reduce)`, inline error banners with Retry buttons, and `AbortController` + generation guards per section; Platform Health no longer re-fetches on date filter changes.
- **`frontend/admin/rebuild/shell.js`**: Added 30s user-keyed client `READ_CACHE`, automatic cache invalidation on mutations/logout/`401`, `AbortSignal.any` merging, and `sessionStorage` caching (`aotmsAdminPendingCache`) for non-overview pending-actions badges.
- **`frontend/admin/rebuild/remaining.js`, `learners.js`, `authoring.js`, `commerce.js`, `review.js`**: Eliminated sequential waterfalls in `plans.html` (`Promise.all([reload(), coursesPromise])`) and `learners.html?id=...`, and added `AbortController` request cancellation across courses, certificates, orders, grading, moderation, and audit log filters.
- **`backend/tests/test_admin_dashboard.py`**: Updated `FakeCursor` for consolidated CTEs and added `test_dashboard_cache_hit_bypass_and_clear` (30/30 backend tests passing).
