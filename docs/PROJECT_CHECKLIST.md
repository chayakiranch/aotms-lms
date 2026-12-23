# AOTMS LMS project checklist

Use this file to track the FastAPI, Supabase, and student portal work. A checked item means the feature is implemented. Live checks and unfinished integrations have their own boxes.

## What to do next

Use this section as the working queue. The earlier milestone history below records completed work and previous test evidence. Public publishing is deferred. The first release scope used here is the free Python pilot.

### 1. Finish the local pilot

- [ ] **Student pilot walkthrough.** From a fresh student session, browse, enroll, resume a lesson, finish a quiz and final exam, review My Results, meet the certificate requirements, and verify the certificate while signed out. Include mobile navigation, progress after refresh, and expired or missing access.
- [ ] **Supabase-only email.** Test confirmation and recovery with an eligible mailbox under the current Supabase configuration. Before a public launch, verify that the chosen Supabase Auth email setup can deliver to the intended audience. Keep the existing link-based flow unless the product decision changes.
- [ ] **Coding workspace decision.** Choose an isolated browser practice sandbox, a managed runner for server-graded exercises, or both. Define languages, persistence, resource limits, and which exercises need trusted grading. Verify the selected live runner end to end, or make runner-dependent exercises unavailable for the pilot until verified.

### 2. Admin rebuild — see [Admin rebuild checklist](ADMIN_REBUILD_CHECKLIST.md).

### 3. Student portal and shared experience

- [ ] **Lifecycle and recovery states.** Verify clear messages and next actions for confirmation, expired reset links, expired enrollment, unpublished courses, unavailable videos, exam timeout, exhausted attempts, and revoked certificates.
- [ ] **Navigation and accessibility.** Review student and admin pages in both themes and at narrow widths. Check keyboard navigation, focus visibility and return from dialogs, labels, error announcements, contrast, and wide tables.
- [ ] **Consistent shared UI.** Reuse common form, table, pagination, status, and dialog patterns where behavior matches. Review course cards, course/lesson navigation, signed-out redirects, and stale local data after logout.
- [ ] **Content readiness.** Review the full pilot course for lesson order, broken links, video captions or transcripts, quiz feedback, final exam instructions, certificate requirements, and support contact information.
- [ ] **Resilience and performance.** Measure page load and large lists, test slow and failed requests, and check retry during uploads or saves. Confirm a double submit does not create duplicate attempts, enrollments, or certificates.

### 4. Backend, data, and release

- [ ] **Repeatable regression checks.** Document local and isolated Supabase test commands. Add repeatable browser smoke coverage for the main student and admin workflows and run it before a release. Baseline from this review: 25 backend tests passed and 3 live Supabase tests were skipped by default.
- [ ] **Access and data review.** Verify public, signed-out, unenrolled, enrolled, other-student, and admin access for APIs and downloads. Review Supabase permissions, secret handling, production cookies and redirects, and protection against excessive requests on sensitive endpoints.
- [ ] **Release operations.** When publishing resumes, choose the host and HTTPS domain, set production secrets and Supabase redirects, confirm email delivery and the coding decision, and set up persistent private video storage or the selected provider.
- [ ] **Recovery and monitoring.** Test database and video backups together in an isolated restore, verify applied migrations, document rollback, and confirm that production health checks and error logs surface failures without exposing student data.
- [ ] **Hosted acceptance.** Run the role-by-role smoke test on the chosen HTTPS deployment and record the URL, date, and results. See the [publishing runbook](PUBLISHING.md).

### 5. Add after the pilot or when the product needs them

- [x] **Test payments.** Added My Purchases and admin Payments with simulated checkout, enrollment, receipts, and full refunds. The local simulator is limited to explicitly configured test courses. It uses no payment provider and moves no money.
- [x] **Test payment browser walkthrough.** Verified the ₹99 test purchase in both portals, opened the protected lesson before the refund, issued the test refund in Admin Payments, and confirmed that My Purchases showed Refunded with access Ended and the lesson was locked.
- [x] **Dedicated student checkout.** Added an AOTMS-branded checkout with a course review, order summary, test payment actions, and a return link to My Purchases. Verified the layout at 1280 px and 390 px and the success screen with an existing test order.
- [ ] **Live payments.** Select a provider and verify its signed callbacks, supported currency, reconciliation, receipts, and refund rules. Recheck access and certificate policy before accepting real payments.
- [ ] **Support workflow.** Decide between a simple contact route and a ticket queue. Add ticket assignment and history if the queue is needed.

## Already built

- [x] **Accounts** — Supabase student signup and login, protected student pages, and access checks for the separate admin portal.
- [x] **Link-based password recovery** — Supabase Auth handles confirmation and reset email. Chrome fixtures verified the reset request, expired-link screen, and password update. Live delivery verification is tracked under Accounts.
- [x] **Course publishing** — save a private draft, edit modules and lessons, publish or unpublish, and serve the published catalogue from Supabase. Python for Beginners is the free pilot.
- [x] **Enrollment and learning** — free enrollment, My Courses, enrollment-protected lessons, saved lesson progress, and backend-graded practice quizzes.
- [x] **Course community** — saved private lesson notes, course reviews, Q&A with reply threads and helpful votes, and admin announcement posting. Student learning tabs are in place.
- [x] **Study Plan** — course-based weekly planning, study preferences, rescheduling, and review sessions with backend storage.
- [x] **Compiler** — standalone practice workspace and Judge0 integration for course exercises. Admins can set sample and hidden tests. Graded submission totals are saved.
- [x] **Certificate pilot** — admin requirement settings and per-course template, automatic issuance, certificate preview and PDF/PNG downloads, and public verification. The Supabase migration is applied. The Python pilot requires all 30 items, including passing its 3 quizzes.

## Work through these in order

### 1. Verify the certificate pilot and finish admin certificate management

- [x] **Live check** — enrolled an isolated test student against the configured Supabase database, completed the 30 requirements and passed the 3 quizzes. Confirmed no certificate while progress was pending and exactly one after completion. The test transaction was rolled back.
- [x] **Frontend** — tested Your progress, My Certificates, PDF/PNG downloads, public verification, and the dashboard count in Chrome at desktop and mobile widths using fixture responses. Verified actual file generation and certificate records in the live database test.
- [x] **Backend and admin frontend** — connected Admin Certificates to issued Supabase records with search, status filtering, revoke, and restore. Public verification reports revoked certificates, and the student library and download endpoints exclude them until restored.

### 2. Build server-graded final exams and real results

- [x] **Backend** — store attempts and grades, enforce the exam timer and attempt limits, and verify certificate eligibility from the saved pass.
- [x] **Frontend** — connect the exam player and My Results to saved attempts, scores, remaining attempts, and pass status.
- [x] **Live API check** — verified passing, failing, timeout, saved-answer resume, attempt limits, and certificate eligibility against Supabase in a rolled-back test course.
- [x] **Browser check** — verified in Chrome with a test student session and a rolled-back Supabase course. A full-page refresh preserved the saved answer, deadline, and attempt count. Fullscreen resume, submission, and the saved My Results entry passed.

Migration `014_assessment_attempts.sql` is applied on the configured Supabase database.

### 3. Build private lesson video uploads

- [x] **Backend** — store uploaded files outside the public web root and save their IDs on the lessons. Enforce active enrollment for student playback and support byte ranges for seeking.
- [x] **Frontend** — upload real MP4/WebM files with progress and retry, preview a draft upload, and play published private videos in the student lesson. YouTube remains optional.
- [x] **Local end-to-end check** — uploaded a short MP4 through the editor in Chrome, reloaded the saved lesson and previewed it, then played and sought the published video as an enrolled test student. Non-enrolled and signed-out requests were blocked. This test used an isolated course fixture and temporary file storage.
- [ ] **Before hosted launch** — if Cloudflare Stream is selected, connect the production provider and repeat the upload and enrollment checks with one clip.

### 4. Replace remaining demo account and admin data

- [x] **Backend and admin frontend** — Students reads real user and enrollment records, while Admin Settings lists the configured administrator separately. Supabase Auth remains the account management surface for verification and access changes.
- [x] **Backend and student frontend** — profile name, photo, and mobile number are saved in Supabase. Chrome checks confirmed profile and navigation updates after reload. A rolled-back Supabase test confirmed newly issued certificates use the saved profile name.
- [x] **Admin frontend** — Activity shows recorded enrollments, last sign-ins, and lesson views. Audit shows new course lifecycle and certificate status events stored in Supabase. Paid checkout is tracked separately.

### 5. Finish frontend integration and verify existing workflows

- [x] **Course pages** — checked catalogue cards, loading, and the course content layout in Chrome at 390 px and 1280 px. Verified learner and review counts against Supabase.
- [x] **Community** — verified private note persistence, review edits, admin announcements, and replies and votes from a second enrolled student in a rolled-back Supabase test.
- [x] **Study Plan and dashboard** — verified saved progress against Supabase, planner rescheduling and reload in Chrome with fixture responses, and dashboard task and empty states. Fixed the dashboard’s authentication script order. Shared navigation was untouched.
- [ ] **Compiler** — all five languages passed fixture checks for standard input and output, sample and hidden grading, compile errors, and timeouts. The unconfigured-runner response passed locally. If Judge0 stays in scope, configure it and verify live execution. Track the sandbox decision in the working queue above.
- [ ] **Accounts** — signed-out session protection, the admin redirect, and admin logout passed locally. Student and admin routing, email confirmation, link-based recovery, logout, and protected pages still need a check on the deployed HTTPS address. Built-in Supabase email delivery is limited to team addresses and two emails per project per hour.

### 6. Prepare to publish

Publishing is deferred. See the [publishing runbook](PUBLISHING.md).

- [x] Prepare the deployment files and record the HTTPS configuration, backup and restore steps, and launch smoke test.
- [x] Verify local launch entry points in a fresh Chrome browser and check signed-out API protection and production admin cookie settings. All 28 backend tests passed, including the isolated Supabase exam, certificate, and community checks.
- [ ] Deploy FastAPI and the frontend on HTTPS. Set the production origin and Supabase redirect URLs. Verify Supabase Auth email delivery, the selected coding workspace configuration if in scope, and persistent private video storage. Build and verify the container on the chosen host.
- [ ] Verify the production database and private video backups with a test restore, then apply pending migrations. Migration 014 is applied on the configured Supabase database. Review access as a visitor, student, enrolled student, and admin on the deployed site.
- [ ] Run the launch smoke test from a fresh browser on the deployed HTTPS site, including email confirmation, enrollment, a lesson and quiz, and certificate verification.

## Later

- [ ] Email-code password reset if you decide to replace the current link flow.
- [ ] Paid checkout and payment records if you begin selling courses.
