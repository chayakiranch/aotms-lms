# Euron Open LMS admin rebuild

Use Euron's admin as the functional reference for navigation, pages, components, and workflows. Build new admin HTML, CSS, JavaScript, and FastAPI admin workflows from scratch with AOTMS visuals, including a new course editor. Integrate with the existing authentication boundary and student-facing data contracts. Keep the existing Admin and Student account roles. Euron staff actions that require distinct roles must be mapped to the single Admin role. Instructor or lecturer attribution can use the existing lecturer directory.

The course template in this plan is the **admin course editor**. Existing student classroom files and behavior are protected, including video playback, task completion, quizzes, exams, progress, and certificates. Use the existing student view for preview. Keep existing course data and media. Work on one phase per session, demo it, and stop at the review point before starting the next.

## Phase 1 · Shell and Overview
- [x] [Map Euron routes and actions to FastAPI and record remaining gaps by phase](ADMIN_PHASE_1_ROUTE_MAP.md).
- [x] Establish a baseline using an isolated enrolled test student for playback, progress, task completion, and results.
- [x] Build the replacement sidebar, top bar, breadcrumbs, table and form styles, and common loading, empty, error, and access-denied states.
- [x] Build Overview with real counts and links. Use the current Supabase session and enforce admin access server-side.
- [x] Review: open Overview as Admin and verify a Student cannot open admin pages or use admin APIs.

Phase 1 verification: headless Chrome passed desktop and mobile Overview, section navigation, retry, and real empty catalog data using simulated sessions. Student and signed-out API requests were denied and FastAPI redirected protected pages to sign-in. The unchanged student classroom played an isolated fixture video, persisted lesson completion after reload, resumed a saved exam, and displayed My Results. The isolated database transaction was rolled back.

## Phase 2 · Courses, Categories, and Course Information (Details)
- [x] Build the Courses list, search, filters, statuses, and New course action.
- [x] Build Categories with create, rename, reorder, and removal. Link categories to courses and show course counts.
- [x] Build the Euron-style course editor header and tab layout. Rebuild the Course Information page in the Details tab with fields for title, slug, summary, description, cover, categories, and access-related settings.
- [x] Preserve course IDs, revisions, and published snapshots when mapping the existing model.
- [x] Review: create a draft, assign a category, save Details, and reopen the same draft by link.

Phase 2 verification: headless Chrome with simulated admin authentication exercised course search and status filtering, category creation, rename, reordering and removal, and Course Information draft creation, category assignment, saving and reopening by direct link. The API preserved the published snapshot and curriculum and rejected stale revisions. All fixtures used a rolled-back Supabase transaction. The configured database was verified afterward with zero courses, drafts and categories. Phase 3 remains unchecked.

### Screenshot comparison · Course Information

- [x] Cover follows the reference workflow. Verified generated fallback, upload and preview, save and reopen, replacement, and removal in Chrome with a rolled-back draft.
- [x] Rebuilt the Details interior layout from screenshot 14 with a multi-column status panel, editor tab strip, Basics, Cover, Description, learner outcomes, prerequisites, and Access sections. Added Level/Language, description preview, and outcome/prerequisite add, remove, and reorder controls backed by the existing draft JSON fields.
- [x] Compare the revised Details page with screenshot 14 in the authenticated 8001 browser. The page renders with no console errors; outcome and prerequisite add controls and description preview work. Fixed repeat-row class text and replaced full text controls with compact accessible icon buttons. Added certificate completion and Featured controls; featured courses sort first in the catalogue. Subscription inclusion and offline downloads are shown as unavailable because those systems do not exist yet. No QA course was saved, so the catalog stays empty. This layout pass does not complete the separate Pricing or Publishing phases. Saved courses now support publish, archive, restore, and catalog navigation through the course editor.
- [ ] After each page is rebuilt, compare its screenshot with the corresponding Euron reference and test the workflow before beginning the next page.

## Course editor completion

- [x] Details, pricing, curriculum, questions, staff, and learners tabs connected to FastAPI.
- [x] Draft saving, revision checks, publishing, unpublishing, archiving, restoring, and eligible draft deletion.
- [x] Curriculum sections and lessons, media upload and links, preview, assessments, resources, and ordering.
- [x] Question bank, lecturer assignments, learner access and progress.
- [x] Reviewed editor tabs in an isolated browser preview and exercised course lifecycle and enrollment endpoints in a rolled-back database transaction.
- [ ] Expand payments beyond INR and add subscription, offline download, and advanced question support when the underlying student and payment contracts support them.

## Phase 3 · Curriculum and Preview
- [ ] Build the ordered section and lesson outline, add and move actions, and lesson editor panel.
- [ ] Support the existing video upload or URL, article, document, coding exercise, assessment, resource, and sample-preview data.
- [ ] Show media readiness and validation beside the affected lesson. Keep the existing uploaded media references readable.
- [ ] Open the existing student course and lesson renderers in preview mode without writing progress.
- [ ] Review: add, reorder, edit, and preview a sample lesson. Verify an enrolled student can still watch, seek, and complete an existing lesson.

## Phase 4 · Publish, Questions, and Grading
- [ ] Build the persistent status panel and Before publishing checklist. Link blockers to the exact tab or lesson and use FastAPI validation as the source of truth.
- [ ] Implement save draft, publish, unpublish, archive, and eligible draft deletion using revision checks. Document the user-visible effect of each action.
- [ ] Build the course question bank and connect quiz selection. Retain existing final exam data and grading contracts.
- [ ] Build the Grading queue and submission detail with the appropriate review actions. Check compatibility with the existing student submission flow before enabling assignment types.
- [ ] Review: publish a valid draft, reject an invalid draft, verify a published course stays stable while its draft is edited, and inspect a recorded grading result.

## Phase 5 · Learners, Course Learners, and Staff
- [ ] Build Learners search and profile views with enrollments, progress, results, orders, and certificates.
- [ ] Build the course Learners tab and grant or revoke access with audit entries.
- [ ] Build Staff and the course Staff tab around the single Admin role and existing lecturer attribution. Show who teaches each course and allow assignments.
- [ ] Review: grant one test enrollment, open the lesson as the student, revoke access, and confirm the access outcome and audit entry.

## Phase 6 · Pricing, Orders, and Refunds
- [ ] Build course Pricing, Orders, Order detail, and the refund form, including full and partial refunds where supported.
- [ ] Display payment and refund states, credit notes, and access effects using real records. Add missing FastAPI support as needed.
- [ ] Exercise the existing test payment flow first. Record which payment-provider capabilities still require configuration.
- [ ] Review: run one test order and refund. Verify the order timeline, student purchase record, and course access outcome.

## Phase 7 · Subscriptions, Plans, Bundles, and Coupons
- [ ] Build subscription list and details, plans, course bundles, and coupons with real state and validation.
- [ ] Add the required FastAPI models and endpoints. Verify compatibility with the existing student purchase and access contracts before enabling a feature.
- [ ] Review: create a test plan, bundle, and coupon, verify eligibility and discounts, and check a test subscription's status changes.

## Phase 8 · Certificates and Moderation
- [ ] Build Certificates search, detail, public verification links, and revoke or restore actions. Put certificate eligibility in the course editor and academy-wide signatory settings in Settings.
- [ ] Preserve access to previously issued certificates and support existing course template data.
- [ ] Build Moderation for reports, reviews, and course discussions with action history.
- [ ] Review: verify a test certificate before and after revocation and restoration. Moderate one test discussion or review and verify its visibility.

## Phase 9 · Settings, Integrations, Audit, and Activity
- [ ] Build Settings sections for academy, registration, learning, certificates, currency, payments, tax, seller details, analytics, mobile, and offline policy as applicable.
- [ ] Build Integrations with real provider status and connection tests. Keep credentials on the server.
- [ ] Build Audit filters and detail, and carry forward existing Activity reporting with real records.
- [ ] Review: save a setting, observe its intended effect, verify an audit entry, and exercise configured and unconfigured integration states.

## Phase 10 · Final Regression and Cutover
- [ ] Check every navigation link, deep link, action, and permission in the replacement. Verify desktop and narrow layouts and keyboard operation.
- [ ] Repeat the student baseline for enrollment, video playback, tasks, quizzes, exams, progress, and certificates using existing content.
- [ ] Review each phase's demo and evidence. Keep unfinished features off the active navigation until their workflows work end to end.
- [ ] Switch the admin entry point to the reviewed replacement. Recycle superseded admin-only runtime files after a rollback point is available.
- [ ] Review: confirm the final pages use real FastAPI data, the student regression passes, and the live admin routes open the replacement.

