# AOTMS landing page · Phase 7 QA report

15 December 2026 · [Local landing page](http://127.0.0.1:8001/student/html/index.html) · [Project record](AOTMS_LANDING_IMPLEMENTATION_PLAN.md)

**Final visual QA completed with limitations.** The eight sections passed the browser review after corrections to the course artwork and learning dashboard. Both paid courses reached checkout. No order, enrollment, account change or certificate lookup was submitted. The performance targets and external test gaps below remain open.

## Build and scope

The original server was stopped. Started FastAPI on 127.0.0.1 port 8001, verified gzip on the Three.js bundle, then restarted it after adding homepage revalidation. The final HTTP 200 response matched the workspace HTML byte for byte. All 41 local file and route checks returned 200 for HEAD. The page served eight sections. Only the public landing page and its navigation paths were reviewed.

Used the in-app browser on Windows with an existing signed-in session. Recorded CSS viewport sizes of 1440 × 900, 1024 × 768, 768 × 1024, 390 × 844 and 320 × 640, plus the available 992 × 901 viewport. Browser captures can differ in pixel dimensions from the emulated viewport. The evidence includes public cards and illustrative content. No learner profile or checkout data was captured.

## Corrections and retests

| Finding | Correction | Result |
| --- | --- | --- |
| Both paid cards displayed the generic book because the lazy artwork selector overrode the programming position. | Matched the selector specificity for the programming variant. Kept the existing artwork, API fields and custom image priority. | PASSED · Python shows the code image and Payment Checkout Test shows the book on both shelves. |
| Exam and achievement labels ran directly into their values at the base of the dashboard. | Added an inset two-column grid with a divider and a separate row for each item. | PASSED · Distinct rows at 1440 px. At 320 px the columns measured 76 and 151 px with no text overflow. [Small-screen evidence](docs/landing-phase-7/19-notes.jpg) |
| The first in-app visit showed an older homepage until reload. The HTML lacked an explicit freshness policy. | Required revalidation of the exact landing HTML and updated its stylesheet version. The original cache source was not independently identified. | PASSED · Checked no-cache on 200 and conditional 304. A normal reload served the current styles and markup. Previously cached copies may need one refresh. |

## Visual review

[Desktop contact sheet](docs/landing-phase-7/desktop-review.jpg) · [Tablet contact sheet](docs/landing-phase-7/tablet-review.jpg) · [Phone contact sheet](docs/landing-phase-7/mobile-review.jpg)

| Section and full capture | Result | Observations |
| --- | --- | --- |
| [1 · Hero](docs/landing-phase-7/01-hero.jpg) | PASSED | The opening settled into the WebGL laptop. The keyboard, trackpad, cool edge lighting and reflection were distinct. Text and the two actions stayed clear of the screen. The dashboard is illustrative. |
| [2 · Discover](docs/landing-phase-7/02-discover.jpg) | PASSED | Both paid cards finished their reveal. Titles, rupee prices, rating states and links were readable. The Python title includes punctuation from the feed, preserved as supplied. |
| [3 · Learn Your Way](docs/landing-phase-7/03-tour.jpg) | PASSED | WebM displayed inside the sticky lesson panel. Forward scrolling reached practice and progress. Reversing returned to the course-opening frame. Caption and progress followed the tour. |
| [4 · Practice](docs/landing-phase-7/04-practice.jpg) | PASSED | All four animated code lines finished at 100%, the sample output read 70 and the result was fully visible. This section is a demonstration. The compiler link opens a separate page. |
| [5 · Growth](docs/landing-phase-7/05-growth.jpg) | PASSED | The metric counters, progress bar, weekly chart and corrected notes settled without covering the copy. Figures are labeled illustrative. |
| [6 · Certificate](docs/landing-phase-7/06-certificate.jpg) | PASSED | The paper canvas rendered with restrained perspective, fine border, foil and shadow. The HTML sample label and certificate title remained readable. This sample is not an issued credential. |
| [7 · Catalogue](docs/landing-phase-7/07-catalogue.jpg) | PASSED | Both live cards appeared with the corrected artwork. The hero link reached the catalogue and the section remained 88 px below the top after reload. |
| [8 · Closing and footer](docs/landing-phase-7/08-closing.jpg) | PASSED | CTA, signed-in dashboard action, account and exploration links, configured support address and copyright were visible. No support email was sent. |

## Responsive and functional results

| Check | Status | Evidence and limits |
| --- | --- | --- |
| Layout and themes | PASSED | No horizontal page overflow at the sampled widths. Verified [landscape](docs/landing-phase-7/09-landscape.jpg), [portrait dark](docs/landing-phase-7/10-tablet.jpg), [portrait light](docs/landing-phase-7/11-tablet-light.jpg), [phone light](docs/landing-phase-7/13-phone-light.jpg), [phone dark](docs/landing-phase-7/15-phone-dark.jpg) and [small phone](docs/landing-phase-7/16-small.jpg). Restored dark theme and cleared the viewport override. |
| Media and resize | PASSED | Desktop and 1024 px landscape use the wide layout. Portrait tablet loaded [the smaller MP4](docs/landing-phase-7/12-tablet-tour.jpg). Switching to phone removed the video source and both canvases. [Phone strip](docs/landing-phase-7/17-phone-tour.jpg) advanced and reversed. [Phone certificate](docs/landing-phase-7/18-phone-award.jpg) remained readable. WebM byte range 0–99 returned 206 and 100 bytes. |
| Navigation | PASSED | [Phone menu](docs/landing-phase-7/14-phone-menu.jpg) opened and closed. The featured and catalogue sections settled at 88 px on normal reloads. A rapid reload immediately after opening the featured hash once returned to the hero. This did not recur after allowing navigation to settle. |
| Signed-in LMS | PASSED | Continue learning, Open compiler and All courses opened the dashboard, compiler and course list. Both paid cards reached their own detail and checkout routes. Proceed was disabled with no payment method selected. The certificate CTA opened the required ID field. No console errors or warnings appeared in the checked flows. |
| Guest login and registration | PASSED | The two HTML routes responded to anonymous requests. Interactive guest form and checkout-return tests are carried forward from Phase 6. The existing session was left signed in. |
| Live free enrollment and issued certificate lookup | BLOCKED | The feed has only two paid courses and there is no documented public test certificate ID. No fabricated records or private IDs were used. |
| Account creation, password submission, payment completion and email delivery | NOT TESTED | Entry checks only. No irreversible transactions were requested. |
| Real devices, Safari, Firefox, field INP and direct GPU memory profiling | NOT TESTED | Browser emulation cannot establish these results. Phase 6 simulated reduced motion, missing assets and WebGL loss and restoration. Those fault tests were not repeated in Phase 7. |

## Performance and remaining limitations

**FAILED · Earlier performance goals remain open.** No new Lighthouse run was taken for this visual pass. The [Phase 6 desktop](docs/landing-phase-6/final-desktop.html) and [mobile](docs/landing-phase-6/final-mobile.html) single runs scored 72 and 86 respectively against the 90 goal. Their LCP values were 1.22 and 4.21 seconds. Mobile missed the 2.5 second goal. Both reported zero CLS. The earlier four-cycle exercise returned to approximately 24 MiB of sampled JS heap, with one feed request, 21 desktop triggers and zero overlapping seeks. This is not a guarantee of long-session GPU behavior.

The current courses lack dedicated thumbnail images. The existing category artwork is the fallback. No missing required local model, film, poster, font or stylesheet was identified. A production review should prioritize mobile hero latency, frequent theme switching, wide tablet rendering on real hardware, and live verification with an authorized public test ID.

## Phase 7 files

- `frontend/student/css/landing.css` — corrected fallback artwork selection and dashboard note spacing.
- `frontend/student/html/index.html` — refreshed the landing stylesheet URL.
- `backend/main.py` — set revalidation on the landing HTML only. API, authentication, checkout and protected media behavior were unchanged.
- `docs/landing-phase-7/` — 19 browser captures and three contact sheets. A temporary local screenshot helper was removed and its URL returned 404.
- `AOTMS_LANDING_IMPLEMENTATION_PLAN.md` and `AOTMS_LANDING_QA_REPORT.md` — phase completion record and evidence.

The server was left running on port 8001. No deployment, database changes or new frontend dependencies were introduced.
