# Website QA audit

For the later real-account, read-only retest, see [QA_RETEST.md](QA_RETEST.md).

Audit date 24 December 2026. Target `http://127.0.0.1:8001`.

## Scope and limits

The workspace contains 32 HTML routes, including an admin legacy redirect. All 32 were opened in a real headless Microsoft Edge browser at each of the seven requested viewport sizes. The browser also exercised visible reversible controls, menus and tabs. Selected forms were checked with empty, invalid, long, special-character and valid synthetic values, including repeated submission, at 1366×768 and 390×844. A second set of checks covered populated synthetic views and selected dialogs. Direct navigation, refresh and back were checked on the public 404 page at all sizes.

The sandbox could not reliably reach the supplied port. A separate instance of the local backend was started on alternate localhost ports for safe HTTP and public-page checks. Authenticated UI checks used an isolated browser fixture serving the original frontend with synthetic API responses. No source files were edited. No real payments, emails, deletions, account changes or code submissions were performed.

The supplied credentials were placeholders. Real learner and administrator authentication, signup, password-reset delivery, checkout, privileged writes, uploads to storage and code execution remain unverified. External links and third-party services were not exercised. Browser interactions were bounded and destructive actions were skipped. Dynamic views requiring additional data or permissions may be missing from the inventory. The coverage table uses **Not tested** when the full requested acceptance scope could not be established, even if the page was opened and some controls were exercised. **Fail** denotes a confirmed finding in that viewport. **Pass** is limited to the direct public 404 page's tested navigation and refresh checks.

## Issues

### QA-001 · Medium · Course preview action disappears

- **Page and viewport** — `/student/html/course.html`, all seven sizes. Reproduced directly at 1366×768, 390×844 and 360×800 with synthetic enrolled-course data.
- **Steps** — Open a course with a free sample lesson while enrolled. Select **Preview this course**. Inspect the bottom of the preview and the browser console.
- **Expected** — The preview shows the applicable **Continue learning** action and can navigate to the classroom.
- **Actual** — The action is hidden. The console reports `TypeError: Cannot read properties of null (reading 'hidden')` from the preview synchronizer. This was reproduced in the isolated fixture. Actual media playback was not verified.
- **Screenshot** — [Mobile preview](qa-screenshots/target-student-course-390.png)
- **Likely file** — `frontend/shared/js/course-information-ui.js:403`, with the page insertion in `frontend/shared/js/course-page.js` also relevant.

### QA-002 · Medium · Unknown student route returns raw JSON

- **Page and viewport** — `/student/html/qa-missing-page.html`, 1366×768, local backend.
- **Steps** — Enter the missing URL directly in the browser.
- **Expected** — A branded HTML not-found page with a recovery link and HTTP 404.
- **Actual** — The server returns HTTP 404 with `application/json` and the browser displays `{"detail":"Not Found"}`. The existing `/student/html/404.html` works when opened directly.
- **Screenshot** — [Missing route](qa-screenshots/live-missing-route.png), [existing not-found page](qa-screenshots/live-404-page.png)
- **Likely file** — `backend/main.py` static route handling and `frontend/student/html/404.html`.

### QA-003 · Medium · Social sign-in is advertised but unavailable

- **Page and viewport** — `/student/html/login.html` and `/student/html/signup.html`, all seven sizes.
- **Steps** — Open either page and find the social sign-in options beneath the form. Attempt to select Google, GitHub or Facebook.
- **Expected** — Available providers work, or unavailable providers are clearly identified as unavailable.
- **Actual** — The page says users can sign in with these providers, but all three buttons are disabled without an explanation.
- **Screenshot** — [Login](qa-screenshots/target-student-login-360.png), [signup](qa-screenshots/target-student-signup-360.png)
- **Likely file** — `frontend/student/html/login.html` and `frontend/student/html/signup.html`, social sign-in sections.

### QA-004 · Medium · Navigation labels have low contrast

- **Page and viewport** — `/student/html/settings.html` and `/admin/html/settings.html`, 1366×768, light theme.
- **Steps** — Open each settings page in the light theme. Inspect the small sidebar or top-bar section labels and measure foreground against the rendered background.
- **Expected** — Normal-sized text reaches a 4.5:1 contrast ratio.
- **Actual** — Student **LEARNING** measured 2.60:1 on white. Admin **AOTMS ADMINISTRATION** measured approximately 2.94:1 on its light background. These labels are small text.
- **Screenshot** — [Student settings](qa-screenshots/target-student-settings-1366.png), [admin settings](qa-screenshots/target-admin-settings-1366.png)
- **Likely file** — `frontend/shared/css/dashboard.css`, especially `.student-nav-label` and `.topbar-overline`.

### QA-005 · Low · Public mobile controls are smaller than the requested tap target

- **Page and viewport** — `/student/html/login.html` and `/student/html/404.html`, 430×932, 390×844 and 360×800. Public navigation links were also below 44 px in height at tablet sizes.
- **Steps** — Open the page at mobile width. Inspect the theme toggle, navigation menu and password visibility control where present.
- **Expected** — Aim for at least 44×44 CSS-pixel interactive targets.
- **Actual** — At 360×800 the theme toggle measured 33×33 px, the menu 38×38 px and the password toggle 34×34 px. Controls remain usable with a pointer but are harder to tap.
- **Screenshot** — [Mobile login](qa-screenshots/target-student-login-360.png), [mobile 404](qa-screenshots/target-student-404-360.png)
- **Likely file** — `frontend/shared/css/common-base.css`, `frontend/shared/css/portal-polish.css` and `frontend/student/css/auth-providers.css`.

## Coverage

The sizes below are CSS pixels. Reasons in parentheses are defined here.

- **A** — Page and reversible controls exercised with synthetic role data. Full real authenticated or write flows remain unverified.
- **B** — Public page and controls exercised. Real authentication, email or external integration flows remain unverified.
- **C** — Page and visible controls exercised. Complete data-dependent states or external integrations remain unverified.
- **R** — Legacy redirect checked. The destination's complete role-based flows remain unverified.
- **N** — Mobile or tablet target sizing failure from QA-005. Only the direct page navigation checks passed.
- **P** — Direct 404 navigation, theme, refresh and back checks passed. This does not cover server handling of unknown routes.


| Page | 1920×1080 | 1366×768 | 1024×768 | 768×1024 | 430×932 | 390×844 | 360×800 |
|---|---|---|---|---|---|---|---|
| /admin/html/audit.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/categories.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/certificates.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/coupons.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/course.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/courses.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/grading.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/index.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/learner-log.html | Not tested (R) | Not tested (R) | Not tested (R) | Not tested (R) | Not tested (R) | Not tested (R) | Not tested (R) |
| /admin/html/learners.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/moderation.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/orders.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/plans.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /admin/html/settings.html | Not tested (A) | Fail (QA-004) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/404.html | Pass (P) | Pass (P) | Fail (N) | Fail (N) | Fail (N) | Fail (N) | Fail (N) |
| /student/html/certificates.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/checkout.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/compiler.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/course-discussion.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/course.html | Fail (QA-001) | Fail (QA-001) | Fail (QA-001) | Fail (QA-001) | Fail (QA-001) | Fail (QA-001) | Fail (QA-001) |
| /student/html/courses.html | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) |
| /student/html/dashboard.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/index.html | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) |
| /student/html/learning.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/login.html | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) |
| /student/html/my-courses.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/my-purchases.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/reset-password.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/settings.html | Not tested (A) | Fail (QA-004) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/signup.html | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) | Fail (QA-003) |
| /student/html/study-planner.html | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) | Not tested (A) |
| /student/html/verify.html | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) | Not tested (C) |

## Page and view inventory

Source-derived inventory. Views depend on authentication, role, course content and feature configuration. The browser exercised visible controls and selected synthetic populated states. Listing a view here does not mean its full workflow passed.

Shared UI includes navigation, mobile menu, search, theme, notifications, profile menu, sign-out and the unsaved-changes dialog where mounted. Admin-only views require an administrator. Classroom and enrolled-course actions require a learner with the relevant access. Public pages can be viewed signed out.

| Page | Views and controls | Static dialog IDs |
|---|---|---|
| /admin/html/audit.html | Everything, Learners and Admin logs, category and actor/action/entity/outcome/date filters, event details | Dynamic or shared, where applicable |
| /admin/html/categories.html | Category list and search, create/edit dialog, removal confirmation | category-dialog, remove-dialog |
| /admin/html/certificates.html | Certificate status filters, search, details and preview dialogs, revoke/restore actions | certificate-dialog, certificate-preview-dialog |
| /admin/html/coupons.html | Coupon list, filters, create/edit dialog and usage states | edit-dialog |
| /admin/html/course.html | Course authoring sections for details, information, pricing, curriculum, reviews, questions, announcements and learners, student preview and lesson editing | student-preview-dialog |
| /admin/html/courses.html | Course list, search, status filters, pagination, create and edit navigation | Dynamic or shared, where applicable |
| /admin/html/grading.html | Submission status, type, course and date filters, submission detail dialog | grading-dialog |
| /admin/html/index.html | Date range, learning analytics, learner growth and revenue interval tabs, activity filters, audit links and show-more controls | Dynamic or shared, where applicable |
| /admin/html/learner-log.html | Legacy redirect to the learner activity view | Dynamic or shared, where applicable |
| /admin/html/learners.html | Learner status and activity views, search and filters, learner detail tabs, account and enrollment actions | learner-detail-dialog |
| /admin/html/moderation.html | Report status and content filters, report detail dialog, moderation actions | review-dialog |
| /admin/html/orders.html | Order status and search, order detail and refund dialogs, export | order-dialog |
| /admin/html/plans.html | Plans and bundles, create/edit dialog | edit-dialog |
| /admin/html/settings.html | General, Landing Page, My Profile, Account Security, Payments, Tax Settings, Billing Details, Learning Settings, Certificate Settings, Analytics Settings and Integrations, tax rule dialog and session actions | taxRuleDialog |
| /student/html/404.html | Public navigation, theme toggle, mobile menu, home and course recovery links | Dynamic or shared, where applicable |
| /student/html/certificates.html | Certificate search and type filter, certificate preview, download and verification links | certificatePreview |
| /student/html/checkout.html | Order summary, coupon and checkout states, payment action | Dynamic or shared, where applicable |
| /student/html/compiler.html | Language selection, code editor, standard input, output, run/stop and reset | Dynamic or shared, where applicable |
| /student/html/course-discussion.html | Discussion list and thread, reply, follow and report views | Dynamic or shared, where applicable |
| /student/html/course.html | Course overview, curriculum accordion, requirements, reviews, course preview dialog, enrollment and learning actions | Dynamic or shared, where applicable |
| /student/html/courses.html | Search, sort, filter drawer, category, level, rating, duration and price filters, course cards and pagination | Dynamic or shared, where applicable |
| /student/html/dashboard.html | Continue learning, study activity interval tabs, goals show more, achievements and study-plan link | Dynamic or shared, where applicable |
| /student/html/index.html | Landing sections, featured courses, Explore courses, scrolling scenes, public navigation and theme | Dynamic or shared, where applicable |
| /student/html/learning.html | Reading, video, document, coding, quiz and exam lesson views, course content, overview, notes, Q&A, announcements, reviews and learning tools tabs, progress, discussion and review forms | Dynamic or shared, where applicable |
| /student/html/login.html | Login form, password visibility, password reset dialog, social sign-in options and signup link | passwordDialog |
| /student/html/my-courses.html | Course status tabs, search and course navigation | Dynamic or shared, where applicable |
| /student/html/my-purchases.html | Order status tabs, order details, receipt and refund request views | Dynamic or shared, where applicable |
| /student/html/reset-password.html | Reset-token states, password form and visibility controls | Dynamic or shared, where applicable |
| /student/html/settings.html | My Profile, Account Security and Preferences tabs, photo upload, password and active-session actions, theme choices | signOutOthersDialog |
| /student/html/signup.html | Student registration, password visibility, social sign-in options and login link | Dynamic or shared, where applicable |
| /student/html/study-planner.html | Study schedule, session settings dialog, weekly plan, rescheduling dialog and lesson navigation | planSettingsDialog, planMove |
| /student/html/verify.html | Certificate verification form, result and certificate preview states | Dynamic or shared, where applicable |


## Browser exercise evidence

These are observed control labels from the 1366×768 and 390×844 automated runs. They are samples of actions attempted, not proof of successful end-to-end flows. Repeated controls are deduplicated. Runs stopped after 120 attempts per page, and destructive, navigation and submit actions were generally skipped. The forms column names forms exercised in the additional synthetic form run at either size.

| Page | Desktop actions sampled | Mobile actions sampled | Forms sampled |
|---|---|---|---|
| /admin/html/audit.html | Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, ↻ Refresh, All events, Learner logs, Admin logs, Everything | Open dashboard menu, Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, ↻ Refresh, All events, Learner logs, Admin logs | None captured |
| /admin/html/categories.html | Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Refresh, ＋ New category | Open dashboard menu, Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Refresh, ＋ New category | None captured |
| /admin/html/certificates.html | Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Refresh, All, Issued, Filters, All courses | Open dashboard menu, Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Refresh, All, Issued, Filters | None captured |
| /admin/html/coupons.html | Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Filter status, Retry | Open dashboard menu, Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Filter status, Retry | None captured |
| /admin/html/course.html | Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Choose a level Beginner Intermediate Advanced All levels, Course language, Upload cover, checkbox, Discard changes | Open dashboard menu, Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Choose a level Beginner Intermediate Advanced All levels, Course language, Upload cover, checkbox | details |
| /admin/html/courses.html | Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, All, Draft, Filter by category | Open dashboard menu, Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, All, Draft, Filter by category | filters |
| /admin/html/grading.html | Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Refresh, All results, Passed, Failed, Timed out | Open dashboard menu, Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Refresh, All results, Passed, Failed | None captured |
| /admin/html/index.html | Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Today, Last 7 days, Last 30 days, Custom, ↻ Refresh | Open dashboard menu, Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Today, Last 7 days, Last 30 days, Custom | None captured |
| /admin/html/learner-log.html | Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Refresh, All, Active, Not verified, Suspended | Open dashboard menu, Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Refresh, All, Active, Not verified | None captured |
| /admin/html/learners.html | Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Refresh, All, Active, Not verified, Suspended | Open dashboard menu, Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Refresh, All, Active, Not verified | learner-filters |
| /admin/html/moderation.html | Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Refresh, Open, Resolved, Hidden content, Filters ⌄ | Open dashboard menu, Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Refresh, Open, Resolved, Hidden content | None captured |
| /admin/html/orders.html | Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, Refresh, ↓ Export CSV, All, Paid, Pending | Open dashboard menu, Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, Refresh, ↓ Export CSV, All, Paid | order-filters |
| /admin/html/plans.html | Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, plan, bundle, Filter status, Retry | Open dashboard menu, Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, plan, bundle, Filter status, Retry | None captured |
| /admin/html/settings.html | Search admin portal (Ctrl+K), Switch to light theme, Open notifications, Open administrator menu, General Settings, Landing Page, My Profile, Account Security, Tax Settings | Open dashboard menu, Search admin portal (Ctrl+K), Switch to dark theme, Open notifications, Open administrator menu, General Settings, Landing Page, My Profile, Account Security | None captured |
| /student/html/404.html | Switch to dark theme | Switch to light theme, Navigation menu | None captured |
| /student/html/certificates.html | Unpin sidebar, Search the website, Switch to dark theme, Open notifications, Open account menu, All course types | Open dashboard menu, Search the website, Switch to dark theme, Open notifications, Open account menu, All course types | certificate-filters |
| /student/html/checkout.html | Apply coupon, radio | Apply coupon, radio | checkoutMethodForm |
| /student/html/compiler.html | Search the website, Switch to light theme, Open notifications, Open account menu, Python JavaScript C C++ Java | Open dashboard menu, Search the website, Switch to light theme, Open notifications, Open account menu, Python JavaScript C C++ Java | None captured |
| /student/html/course-discussion.html | Search the website, Switch to dark theme, Open notifications, Open account menu | Open dashboard menu, Search the website, Switch to dark theme, Open notifications, Open account menu | None captured |
| /student/html/course.html | Search the website, Switch to light theme, Open notifications, Open account menu, ▶ Preview this course, Share course, Collapse all, Test section 3 lessons · 40 min, Preview | Open dashboard menu, Search the website, Switch to light theme, Open notifications, Open account menu, ▶ Preview this course, Share course, Collapse all, Test section 3 lessons · 40 min | None captured |
| /student/html/courses.html | Switch to dark theme, Filters, Clear all, Newest Name A–Z Most popular Highest rated Price: low to high Pri, Ratings, Topic, Level, checkbox | Switch to dark theme, Navigation menu, Filters, Clear all, Newest Name A–Z Most popular Highest rated Price: low to high Pri, Ratings, Topic, Level, checkbox | catalogue-filters |
| /student/html/dashboard.html | Search the website, Switch to light theme, Open notifications, Open account menu, This week, Last week, This month | Open dashboard menu, Search the website, Switch to light theme, Open notifications, Open account menu, This week, Last week, This month | None captured |
| /student/html/index.html | Switch to dark theme | Switch to dark theme, Navigation menu | None captured |
| /student/html/learning.html | Search the website, Switch to light theme, Open notifications, Open account menu, Your progress, 0% complete, View detailed progress, Collapse course content, Next, Retry video | Open dashboard menu, Search the website, Switch to light theme, Open notifications, Open account menu, Your progress, 0% complete, View detailed progress, Next, Retry video | None captured |
| /student/html/login.html | Switch to dark theme, Show password, Forgot password? | Switch to dark theme, Navigation menu, Show password, Forgot password? | None captured |
| /student/html/my-courses.html | Search the website, Switch to light theme, Open notifications, Open account menu, All courses, Not started, In progress, Completed, Recently active Title A–Z Highest progress | Open dashboard menu, Search the website, Switch to light theme, Open notifications, Open account menu, All courses, Not started, In progress, Completed | None captured |
| /student/html/my-purchases.html | Search the website, Switch to dark theme, Open notifications, Open account menu, All, Needs action, Paid, Retry | Open dashboard menu, Search the website, Switch to dark theme, Open notifications, Open account menu, All, Needs action, Paid, Retry | None captured |
| /student/html/reset-password.html | No reversible action captured | No reversible action captured | None captured |
| /student/html/settings.html | Search the website, Switch to light theme, Open notifications, Open account menu, My Profile, Account Security, Preferences, radio | Open dashboard menu, Search the website, Switch to light theme, Open notifications, Open account menu, My Profile, Account Security, Preferences, radio | None captured |
| /student/html/signup.html | Switch to light theme, Show password | Switch to light theme, Navigation menu, Show password | None captured |
| /student/html/study-planner.html | Search the website, Switch to dark theme, Open notifications, Open account menu, QA Test Course | Open dashboard menu, Search the website, Switch to dark theme, Open notifications, Open account menu, QA Test Course | planSettings |
| /student/html/verify.html | Switch to light theme, Verify demo certificate | Switch to light theme, Navigation menu, Verify demo certificate | certificateForm |

The classroom fixture repeatedly exposed a video retry action because it had no playable media. That fixture limitation is not reported as a product defect. Selected course editor, settings and classroom tabs were also probed using synthetic data. Real media, assessment grading and persistence still need an integration environment.
