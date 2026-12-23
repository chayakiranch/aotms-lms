# Phase 1 · Euron-to-AOTMS admin route map

The replacement uses the Euron menu and workflows as a feature reference. This file records existing FastAPI capabilities for migration planning. Later phases will implement their own admin pages and admin workflows with AOTMS styling. Student-facing contracts stay stable.

| Euron area | Existing FastAPI coverage | Remaining Phase |
|---|---|---|
| Overview | New protected GET /api/v1/admin/overview with database totals and recently updated courses | 1 |
| Courses and Categories | Admin course list, details, and draft updates | 2 · build Course Information and add category CRUD, assignment, and ordering |
| Curriculum | Course draft payload, private-video upload and preview, and published learning reader | 3 · build the new curriculum editor against the current media and student contracts |
| Publish, Questions, and Grading | Course lifecycle routes, course discussions, and student assessment attempts | 4 · add question bank and admin grading queue and actions |
| Learners and Staff | Admin directory, student profiles, and lecturer directory | 5 · add course-scoped enrollment controls and map attribution to the single Admin role |
| Pricing and Orders | Admin test payments, order detail, refund, and refund request review | 6 · close pricing, order settlement, credit note, and production gateway gaps |
| Subscriptions, Plans, Bundles, and Coupons | No matching admin APIs identified | 7 · add models, operations, and compatible access rules |
| Certificates and Moderation | Certificate records, revoke and restore, course questions, and announcements | 8 · add the central moderation queue and moderation actions |
| Settings, Integrations, Audit, and Activity | General and branding settings, integration status, audit, and activity endpoints | 9 · add settings groups and workflows required by the AOTMS feature set |
| Final cutover | Existing login and server-side admin authorization | 10 · verify all routes and retire superseded admin-only runtime files |

Phase 1 navigation includes working Overview destinations. Additional destinations enter the menu as their phases deliver working pages.

