# Production readiness audit

## Status

Local regression checks passed. Production acceptance remains open. No staging deployment or live payment was performed.

## Changes

- Blocked public access to legacy certificate files in the backend and excluded them from Vercel static output and the Docker build context. Existing local files were preserved.
- Added security response headers to the backend and Vercel output. The content security policy restricts objects, base URLs and framing; a full script policy remains to be evaluated.
- Enforced current account confirmation and suspension checks on the legacy authentication path for administrators as well as students.
- Restricted simulated checkout to explicit development mode.
- Included the database CA certificate in the Docker image build.
- Reduced catalogue loading layout shift by matching skeleton rows to screen width and retaining space for the unavailable state.

## Verification

- Backend tests: 60 passed, 4 skipped. The skipped tests require configured database environments.
- JavaScript regression tests: 16 passed, including an isolated static-build privacy test.
- Static responsive audit: zero findings across five widths and two themes. This checks markup, skeletons and native dialogs without application data.
- Browser checks passed for selection, keyboard interaction, landing spotlight, magnetic CTA and reduced motion.
- Local public-page performance checks covered four pages at two widths. Catalogue mobile CLS changed from 0.1863 to 0.0053 in the isolated test. External services and WebGL were disabled, so these results do not represent production performance.
- The local admin dashboard and public course details loaded in the browser. The student-only page redirected to login without a student session.

## Before release

1. Restart the backend and rebuild the static deployment and Docker image to apply the changes. Verify the deployed certificate paths return 404. If legacy certificates were previously public, assess exposure and purge cached copies.
2. Deploy to an explicitly designated staging environment. Verify authentication and full student/admin workflows with dedicated test accounts and data.
3. Run the four skipped database tests against an isolated test database.
4. Configure and validate the intended payment provider, webhook signatures, code execution service, email and storage in staging. The local admin overview reported payment test mode and no configured Judge0 service.
5. Measure real-device performance with production-like data and external services enabled. Verify CSP compatibility and test accessibility with assistive technology.

The audit did not include a penetration test, live payment processing, or complete authenticated end-to-end acceptance testing.
