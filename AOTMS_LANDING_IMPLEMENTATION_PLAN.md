# AOTMS landing page implementation plan

**Phase 7 final visual QA complete with limitations · 15 December 2026 · [QA report](AOTMS_LANDING_QA_REPORT.md)**

This is the shared record for the public landing page. Each phase starts by reading this file and inspecting the affected code. Change only what the phase needs, run the relevant checks, serve and inspect visual changes, fix regressions, record results and limitations here, then stop for authorization. Keep the existing HTML, CSS and vanilla JavaScript architecture.

## Current architecture and contracts

Paths below are relative to the project root. The Dockerfile packages the frontend with the Python FastAPI application. No frontend package manifest or build step was found. `backend/main.py` mounts `/student`, `/shared` and `/admin`. **Open /student/html/index.html directly.** Both / and /student/html/admin-login.html redirect to /student/html/login.html. Preserve these routes.

`frontend/student/html/index.html` contains a split loader, skip link to #view, public navigation mount, hero with an HTML dashboard mockup, dynamic #courses grid, #about feature grid, signup banner and footer. The mockup contains example values. Keep illustrative interfaces separate from published course data and private student records.

| Existing dependency under frontend/ | Behavior to preserve |
|---|---|
| shared/js/platform-info.js | GET /api/v1/platform/settings updates site name, title, accessible brand labels and the data-platform-support mail link. Retain default support@aotms.in and the title suffix. |
| shared/js/theme-init.js and theme-toggle.js | Early root data-theme and data-theme-preference, aotmsTheme storage, system changes, body dark-theme, toggle labels and browser theme color. Respect both themes and saved preferences. |
| shared/js/platform-branding.js | GET /api/v1/platform/branding applies custom accent and contrast variables, logo and favicon. Keep .brand img.brand-wordmark, icon link and portal events intact. |
| shared/js/portal-navigation.js and student/js/navigation.js | Keep data-student-navigation="public", data-current="index.html" and one PortalNavigation.mount() after markup, before deferred handlers. Preserve desktop links, character spans with accessible labels, mobile details menu, Escape focus return and navigateWithTransition. |
| student/js/index.js | Initial and hashchange handling of #verify redirects to verify.html. Preserve #about, #courses, skip target and browser history behavior. |
| student/js/page-loader.js and shared/css/common.css | Inline landing-loading and #siteLoader use window load, then 220 ms opening and 1280 ms dismissal, with reduced-motion bypass. Avoid blocking dismissal on media or layering a second intro. |
| shared/js/course-api.js | Classic script defines courseApi, public request cache, link prefetch, featured and dashboard rendering. Preserve its order, profile, progress and enrollment code. |

The shared stylesheet imports DM Sans and Manrope from Google Fonts and provides tokens, buttons, navigation, loader and theme rules. `frontend/student/css/index.css` adds gradients, grid texture, floating dashboard, card interactions, feature grid, CTA and footer with 1120, 980 and 720 px breakpoints. **courses.html and verify.html also import index.css.** Keep their rules stable. Scope new styles to the landing page and check the cascade against dark and custom accent selectors.

### Course, account and certificate flow

- `backend/courses.py` serves GET /api/v1/courses in descending publication order with ID tie-breaker. Default limit 25, maximum 100, offset starts at 0. The server caches public results for 30 seconds. `courseApi.publicCourses()` shares requests by path for 5 seconds and evicts failures. Focus and pointer hover can prefetch catalogue and detail paths.
- On DOMContentLoaded the shared script selects one [data-featured-courses] grid and [data-featured-status]. It removes .course-card-placeholder, appends .course-preview links with title, intro and blank art panels, and reports empty or error states. It currently displays every returned item. No separate featured flag or ranking was found.
- Use one initial public result for both sections. Keep the existing featured hooks. Extend the featured branch narrowly to pass its result to a landing renderer, retaining the original fallback and dashboard branch. Give section 7 distinct selectors and a live status. Avoid duplicate DOM writers, a second initial request or a second featured hook. Preserve the complete initial result in section 7 and progressively load more via limit/offset, deduplicating by ID. Keep loaded cards on a later error and allow retry.
- Summary fields include id, title, intro, lessonCount, facts, catalogueImage (falls back to featuredImage), access, enrollment, price, publishedAt, reviewCount and averageRating. Student courses.js uses facts[0] for level and facts[2] for category. facts[1] is delivery format. Duration and instructor may appear on GET /api/v1/courses/{id}. Omit absent fields and avoid per-card detail requests. Render text safely and reserve artwork space on missing or broken images.
- Reuse the catalogue pattern in `student/js/courses.js` under frontend. Its shared `decorateCourseCard` in course-cards.js expects .course-type, .course-preview-panel, card data attributes and courseImageSource from course-authoring.js. Isolate the reusable image helper if needed to avoid loading the entire authoring bundle. Keep courses.html filters, search, session handling and pricing intact.
- Link each course to course.html?course= with encoded ID. Leave access checks, enrollment, payment and learning navigation to course-access.js, course-page.js and existing downstream pages. Preserve login.html and signup.html, which use Supabase JS v2, auth-client.js and /api/v1/auth/config. Keep the public landing page independent of an authenticated session.
- Keep verify.html and student/js/verify.js handling ID validation and GET /api/v1/certificates/{id} through courseApi.request. Keep footer home, all courses, verification, how it works, login, registration, support and copyright.

## Proposed files and design

| Path | Responsibility |
|---|---|
| frontend/student/html/index.html | Update in place with semantic sections, one h1, accessible heading order, media slots and existing shared hooks. |
| frontend/student/css/landing.css | New scoped tokens, layouts, static fallbacks and responsive motion rules. Reuse common.css and applicable index.css rules. |
| frontend/student/js/index.js | Retain redirect and coordinate page-specific initialization. Keep page-loader.js as the single loader owner. |
| frontend/student/js/landing-courses.js | Bind both views to real results, card composition, pagination and status handling. Keep any shared course-api.js change confined to the featured path. |
| frontend/student/js/landing-motion.js, landing-scenes.js, landing-media.js | Add only in phases 2, 3 and 4 respectively. Expose cleanup and use one scroll controller. |
| frontend/student/assets/landing/ | Proposed fonts, posters, models, lighting, video and asset license record. Add only used files. |
| frontend/student/vendor/ | Version-pinned browser builds and license notices when required. Keep Three.js and addons on the same release with browser-resolvable imports. |

Dark art direction with backgrounds #080B12 and #101522, surfaces #151D2B, blue #397BFF, cyan #35D9F5, violet #8858F6, text #F5F7FF and secondary #A1AEC2. Retain configured branding and provide light equivalents. Use Space Grotesk headings and Inter interface/body text with clamp(), generous spacing, restrained highlights and visible focus. Prefer licensed local WOFF2 with swap and metric-compatible fallbacks. Check actual font requests because common.css imports existing families.

## Eight-section storyboard

1. **Learn Without Limits.** “Discover new skills, master your potential, and turn knowledge into real-world achievements with AOTMS.” Explore Courses targets #courses, Start Learning uses signup.html and Log in remains available. Compose crisp HTML over a dark workstation poster, later enhanced with a realistic laptop, staggered headline, camera travel and subtle dashboard movement.
2. **Discover What You Can Become.** Present a compact selection from the published feed, initially the first three in existing order. Show image, category, title, intro, available metadata and course links. Use staggered depth and restrained hover/focus treatment. Keep the full feed accessible below.
3. **Learning That Moves With You.** Anchor #about here to explain the learning workflow. Show lesson video preview, list, notes, resources, progress and completion. Later scrub a dedicated promotional asset within this section only.
4. **Don't Just Learn. Build Something.** Label the exercise as a demonstration. Show instructions, syntax-highlighted editor, terminal, output and tests. Reveal code, cursor and results without executing code or contacting the compiler.
5. **Every Step Forward Matters.** Clearly label example dashboard figures. Include progress, completed lessons, activity, assessments, exams and achievements. Animate bars, counts, charts and panels with accessible final values.
6. **Turn Your Effort Into Achievement.** Use a clearly marked sample certificate, paper texture, soft lighting, sharp HTML type and badge. Link to verify.html. Never imply a sample has been issued or validated.
7. **Your Next Skill Starts Here.** Retain #courses for the complete public catalogue with real links, loading, empty, error and retry states. Keep an All courses link to courses.html.
8. **Your Next Chapter Starts Here.** “Start learning today. Build skills that take you further.” Explore Courses links to courses.html and Create Your Account to signup.html. Close with a restrained composition and the functional footer.

## Libraries, assets and fallback decisions

- Found `frontend/shared/assets/aotms-logo.png`, logo-icon.png and three certificate PNG/PDF pairs. Treat certificate files as potentially personal and unapproved for promotion. The MP4 in backend/private-lesson-videos is private lesson content and excluded from the redesign.
- No suitable workstation GLB/GLTF, environment HDR/EXR, promotional clip, poster, sequence or local font files found in the frontend. No GSAP, ScrollTrigger or Three.js integration found. No external assets selected or downloaded in Phase 0.
- Before use, check source, redistribution and modification rights, attribution, file size and provenance. Seek a detailed licensed laptop with separate display surface, PBR textures, studio lighting map and optimized responsive stills. Use an approved dashboard capture without personal data. If unavailable, use a polished HTML dashboard with licensed imagery when available. Avoid primitive substitutes.
- Phase 2 requires GSAP and ScrollTrigger with matchMedia and native scrolling. Omit Lenis and Flip unless a specific need emerges. Phase 3 uses lazy Three.js, GLTFLoader and only required environment or compression loaders. Use physically plausible materials, reflections, soft contact shadows and deliberate camera angles. Keep certificate typography in HTML and use a lit paper still if a 3D treatment adds little.
- Phase 4 needs an approved, silent lesson walkthrough with frequent keyframes for seeking, a matching responsive poster and mobile still. Consider a bounded image sequence only if measured seeking warrants it. Keep a static lesson preview when media is missing or playback fails. Record any unavailable asset in this log and final QA.

## Performance and verification

Serve from the project root with `backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --port 8001` after checking local configuration. Visit `http://127.0.0.1:8001/student/html/index.html`. Use an authorized test environment for account and enrollment changes. Never expose environment secrets. Check related backend tests before running them, especially live suites.

- Reserve aspect ratios, prioritize the hero still, lazy-load below-fold images and defer heavy libraries and media. Keep content visible on enhancement failure. Refresh scroll measurements after fonts and dynamic cards settle. Coordinate entrance timing with loader dismissal.
- Use one animation clock, reversible timelines and minimal pinning. Render on demand, pause offscreen and on hidden tabs, cap pixel ratio, simplify tablet lighting and prefer stills on mobile or reduced motion. Dispose textures, geometry, materials, renderer, observers, listeners and triggers on teardown. Handle context loss. Coalesce media seeks after metadata loads.
- Test at 360/390, 768, 1024, 1366 and 1920 px plus landscape and zoom. Verify keyboard, skip link, Escape, focus visibility, contrast, headings, live status, touch, system theme changes and custom branding. Check Chromium, Firefox and Safari where available. Log unavailable coverage.
- Compare baseline and final loading, LCP, CLS, INP where measurable, request counts, transferred bytes, frame timing and memory over repeated scroll and resize. Target LCP ≤2.5 s, CLS ≤0.1 and INP ≤200 ms. Distinguish lab observations from field data.

## Phase log and stop points

| Phase | Scope and exit check | Status |
|---|---|---|
| 0 · Audit | Inspect page, dependencies, assets, routing and public API contracts. Write this plan only. | Complete |
| 1 · Design foundation | Build all eight responsive sections and static previews with live course wiring preserved. Inspect desktop/mobile, both themes, links, loading states and shared CSS regressions. No complex scenes or scrubbed video. | Complete |
| 2 · Animation | Add GSAP timelines and responsive cleanup. Test forward/reverse, anchors, resize, late cards and reduced motion. | Complete |
| 3 · Realistic 3D | Prioritize hero, then certificate. Test asset failure, WebGL disabled, resource cleanup and visual quality. | Complete |
| 4 · Cinematic video | Synchronize the lesson promotion. Test reverse, fast scrolling, slow loading, mobile, reduced motion and actual lesson playback isolation. | Complete |
| 5 · LMS integration | Verify guest and signed-in journeys, login/signup, navigation, published/empty/failing catalogue, free/paid links, verification, theme, branding and support. Fix integration gaps. | Implemented · see blocked checks below |
| 6 · Optimization | Run device, accessibility, browser and performance matrix. Fix issues and retest. | Complete with limitations recorded below |
| 7 · Final QA | Inspect every section and transition, capture key scroll positions, fix significant issues and create AOTMS_LANDING_QA_REPORT.md with files, features, tests, results, remaining issues, missing assets, performance and limitations. | Complete with limitations |

**Phase 0 checks.** Resolved all 18 distinct local file references in landing markup and passed Node syntax checks on all nine directly referenced external scripts. Source inspection only. No browser, live API, authentication, backend suite or performance tests ran. No visual changes. No Git repository detected at the workspace root. Future phases should append changed files, checks, results, decisions and open issues before stopping.

### Phase 1 record · 15 December 2026

- Updated frontend/student/html/index.html and added frontend/student/css/landing.css. All eight sections are present. The landing page defaults to dark when no preference is saved. Existing light, dark and system selections take priority. Public navigation, loader, footer links, branding, theme and legacy redirect remain connected. Lesson, exercise, statistics and certificate previews are illustrative. No real learner information or protected lesson media was used.
- Added frontend/student/js/landing-courses.js and a guarded featured-grid handoff in frontend/shared/js/course-api.js. Both shelves share the public response and reuse course-cards.js and course-authoring.js for images and pricing. Kept both existing helpers intact to avoid splitting shared dependencies in this phase. The first three published courses are eligible for the featured shelf. The complete shelf uses 25-row pages, deduplication and retry. Course details continue to handle enrollment.
- Added frontend/student/assets/landing/workstation.jpg and covers.jpg, original AI-generated stills encoded as JPEG. The latter provides two fallback covers for missing or broken images. Local Inter and Space Grotesk variable Latin WOFF2 files came from Fontsource variable packages v5 via jsDelivr. Their OFL licenses are included alongside them. No 3D, scroll media or new animation libraries were introduced. A licensed workstation model, lighting map and approved promotional recording remain outstanding.
- Runtime correction for this checkout: backend/.venv contains recovery-deps without Scripts/python.exe. From the root in PowerShell, set `$env:PYTHONPATH="backend/.venv/recovery-deps"` and run `py -B -m uvicorn main:app --app-dir backend --port 8001`. The installed Python 3.14 runtime served the page and actual API successfully.
- Checked 23 distinct local markup references, all 12 linked scripts with node --check and eight section elements. In-memory isolated renderer tests covered initial failure, empty results, the featured limit, subsequent load failure, retry and duplicate IDs. The live feed returned two paid courses, including Payment Checkout Test, both without catalogue images. Both appeared on each shelf with fallback covers and encoded detail links. No records were changed.
- Inspected the running site in the in-app browser, including both themes, navigation, mobile Escape focus return, About, scroll cue, course links, previews, CTA and footer. Confirmed no page or header horizontal overflow at 320, 360, 390, 721, 768, 1024, 1366 and 1920 CSS pixels. Verified courses.html and the #verify redirect to verify.html loaded without landing.css. Fixed hidden retry controls displaying after success, singular lesson counts, repetitive cover placeholders and the light-theme image overlap. No landing console warnings or errors observed during the check.
- Remaining coverage includes real account creation, sign-in, payments, enrollment, valid certificate submission, live multipage results, cross-browser testing and performance profiling. The existing shared Google Fonts import remains. Preserve the HTML fallback and native navigation when adding motion. Stop here until Phase 2 is authorized.

### Phase 2 record · 15 December 2026

- Added frontend/student/js/landing-motion.js and the two local browser builds under frontend/student/vendor/gsap-3.13.0/ (gsap.min.js and ScrollTrigger.min.js, about 114 KiB combined). Sourced from npm gsap@3.13.0 with the original copyright and [license notices](https://gsap.com/standard-license) retained. No framework, build step or additional scrolling library.
- Updated frontend/student/html/index.html with deferred script tags and headline and code line spans. The original eight sections, routes and course integrations remain in place. Updated frontend/student/js/page-loader.js to announce landing:opening when its existing panels start opening. Updated frontend/student/css/landing.css for the headline, hover and keyboard focus, code cursor, chart origins and reduced motion.
- The opening event starts the staggered intro once on a fresh visit at the top. Native scrolling drives reversible hero parallax, section and text reveals, card depth and stagger, lesson progress, code typing, output and test results, dashboard counts and chart bars, certificate reveal and closing transition. The dashboard keeps final values available to assistive technology. No pinning, scroll interception or independent rendering loop.
- gsap.matchMedia applies desktop motion above 900 px, removes parallax on smaller screens and simplifies entrances and retains static code and metric values at 720 px and below. Reduced motion skips the timelines. Media changes and pagehide revert effects and disconnect observers. Dynamic cards register on insertion, and font or layout changes refresh measurements. The static page remains usable if the animation libraries are unavailable.
- Browser checks ran on the local FastAPI site. Verified loader and headline states, real delayed course inserts in both grids, the #courses jump, mobile traversal, desktop parallax reversal, exercise steps, counters, chart and final CTA. At 1280 × 800 the exercise returned to the same partial third line at scroll position 1799 and metrics to 53%, 13/24 and 65% at position 2274 when revisiting those positions. The completed metrics read 75%, 18/24 and 92%.
- Fixed a mid-scroll resize issue where later sections were already revealed. Trigger boundaries now use document layout coordinates on refresh. Repeated the desktop-to-768 × 1024 tablet switch, checked offscreen sections and returned to the top. Also inspected phone widths 320 and 390. No console errors or warnings observed. All 26 distinct local markup references resolved and all 15 linked scripts passed Node syntax checks.
- A temporary browser fixture simulated the JavaScript reduced-motion media query at startup and during scrolling. Confirmed static cards, original statistics, full code and cleanup after switching motion on and off. Removed the fixture. Native OS preference changes, cross-browser coverage, real multipage feeds and authenticated workflows were not tested in this phase.
- Stop before Phase 3. The workstation still and HTML certificate remain the visual fallbacks. No Three.js scenes or scroll-controlled video were added.

### Phase 3 record · 15 December 2026

#### Assets and licensing

- Rechecked the local assets. The existing workstation.jpg and HTML certificate serve as fallbacks. There was no local laptop mesh or studio light map. No private media or issued certificate files were used.
- Selected [tevy Laptop](https://tevy.dev/models/laptop), [version 1 LOD0 GLB](https://tevy.dev/models/laptop/v1/lod0.glb). The source page and embedded metadata specify [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), allowing commercial reuse and adaptation without mandatory attribution. The model has a detailed aluminium body, keys, trackpad, hinge, ports, a separate screen and 22,122 triangles. Original SHA-256 is `6FA81683F2C21D0956D186A45C5B8A038BD26E94FD8A2AAA7194E10BF1ECFE29`.
- Created frontend/student/assets/landing/laptop.glb. Decoded the Meshopt geometry and Basis textures offline with the Three.js distribution's decoders and encoded embedded WebP maps with sharp 0.34.3. Kept quantized geometry and all triangles. The base color is lossless 2048 px and normal and roughness/metal maps are 1024 px at quality 94. Size decreased from 2,878,480 to 550,172 bytes. No decoder workers or WASM downloads at runtime. Optimized SHA-256 is `A7FE14D82F8AE60556B36D43BA7DBB7A8449B25A13A771A05CEEFEB95E847A91`.
- Created frontend/student/vendor/three-r180/studio.js and LICENSE.txt. The 569,165-byte local ESM bundle comes from three@0.180.0 including GLTFLoader under the [Three.js MIT license](https://github.com/mrdoob/three.js/blob/r180/LICENSE). Bundled with esbuild 0.25.10 outside the project. No application build step or third-party CDN requests are needed for the scenes.
- The dashboard texture, studio radiance map, floor shading and paper surface are original procedural work. No additional HDRI, paper scan or external attribution is required for these elements.

#### Implementation and performance

- Created frontend/student/js/landing-scenes.js. GLTFLoader reads the local laptop and assigns UVs to the blank screen. A mipmapped AOTMS dashboard preview is drawn once at 1920 × 1200 on desktop or 1280 × 800 on tablet. It uses illustrative content and does not request an account. The product keeps its authored PBR maps under a prefiltered high dynamic range studio environment with blue, cyan and violet strip lighting. A soft footprint shadow and a 384 × 256 mirrored camera pass ground the laptop on the desktop surface.
- The desktop certificate uses a shallow curved WebGL paper surface with procedural fibers, engraved corners, foil and a moving highlight. GSAP applies the same perspective to paper and readable HTML. The sample label and real verify.html link remain in place.
- Updated frontend/student/js/landing-motion.js for dynamic imports, the one-time camera entrance, reversible camera travel and paper rotation. Updated frontend/student/css/landing.css for canvas layering, the fallback and natural paper shadows. Updated frontend/student/html/index.html only for cache versions. No shared LMS scripts, endpoints or routes changed.
- Scene preparation waits for window load and intersection. GSAP schedules one draw when a view changes. No second continuous animation loop. Offscreen and hidden views stop drawing. Desktop pixel ratios are capped at 1.65 for the hero and 1.75 for paper. Tablet widths 721–900 use a 1× hero without the reflection pass or scroll camera and retain the HTML certificate. Widths through 720, reduced motion and supported Save-Data mode retain static artwork. WebGL2 or model failure also preserves the original content.
- Cleanup aborts pending requests, disconnects observers and listeners, removes canvases, releases geometry, materials, textures, image bitmaps, reflection and lighting targets and disposes renderers. Context loss switches to fallback until a fresh mount or reload. A media change or pagehide releases contexts. Offscreen scenes retain resources for immediate reverse scrolling.

#### Checks and remaining limits

- Ran FastAPI on 127.0.0.1:8001 and inspected the rendered page in the in-app browser. Checked desktop, 768 × 1024 tablet, 390 × 844 mobile, light/dark switching, the live course grids and forward/reverse scrolling. Adjusted the camera to keep the front edge visible, raised keyboard contrast, reduced an overexposed reflection and fixed certificate entrance overflow by holding perspective at 1450 px. The final paper transform repeated at the same scroll position in both directions without widening the page.
- Saved [desktop](docs/landing-phase-3/desktop.jpg), [camera movement](docs/landing-phase-3/scroll.jpg), [certificate](docs/landing-phase-3/certificate.jpg) and [mobile](docs/landing-phase-3/mobile.jpg) screenshots. All four JPEGs were read back and their dimensions checked.
- A temporary browser fixture simulated an unavailable WebGL2 context, a missing GLB response and the reduced-motion media preference. The poster remained visible and reduced motion made zero WebGL requests. Tested actual context loss with WEBGL_lose_context. The still returned correctly. No console errors were observed. The deliberate 404 emitted the expected fallback warning.
- Instrumented test contexts showed unchanged draw counts while idle and zero live contexts after switching to mobile. Checked disposal and reinitialization across breakpoints. These checks do not establish long-session heap stability or GPU memory usage on other devices. Temporary fixtures were removed. Node syntax checks passed for both scene scripts and the local Three.js bundle.
- No missing Phase 3 asset remains. The desk shadow and reflected blur are real-time approximations. Fine details on the angled dashboard are decorative. Physical handset, Safari, Firefox and extended performance testing remain pending. No promotional video work was started. Stop until Phase 4 is authorized.

### Phase 4 · Scroll-controlled learning tour · Completed 15 December 2026

#### Film and rights

- The only existing video found was a private lesson. It was excluded. The external search found no suitable AOTMS walkthrough with permission to reuse it. Created an original silent motion graphic specifically for the public page. No external footage, soundtrack, student information or private lesson media was used.
- The artwork uses the project's original Phase 1 covers.jpg and the illustrative Python essentials example. Inter and Space Grotesk retain their SIL Open Font License files in frontend/student/assets/landing. System lettering in the graphics is rasterized. No additional fonts or third-party video licenses are required for the page.
- The six two-second scenes move from discovery to course selection, a lesson with notes and resources, a Python exercise, progress and a clearly marked sample certificate. All results and names are illustrative. The demonstration is independent of the live catalogue, compiler, verification and course player.
- Rendered offline with Canvas and FFmpeg. No runtime package or build step was added. All three encodes are 12 seconds, 288 frames, 24 fps, 4:2:0 with keyframes at most six frames apart. MP4 uses fast-start metadata and no B-frames. Keep the frame rate and equal scene durations when replacing the film or update the timing in landing-media.js.

| New asset in frontend/student/assets/landing | Format | Bytes | Use |
| --- | --- | ---: | --- |
| tour.webm | VP9 1280 × 720 | 4,594,251 | First choice above 900 px when supported |
| tour.mp4 | H.264 1280 × 720 | 4,864,522 | Desktop alternative |
| tour-small.mp4 | H.264 768 × 432 | 2,116,556 | First choice from 721 to 900 px, with WebM backup |
| tour-poster.webp | WebP 1280 × 720 | 58,940 | Initial frame and static alternative |
| tour-steps.webp | WebP 768 × 2592 | 124,370 | Six stills at 720 px and below or if video fails |

#### Integration

- Changed frontend/student/html/index.html and frontend/student/css/landing.css only around the tour and asset references. The #about panel reserves a 16:9 frame, presents a readable stage label and includes a text description. Its lazy image remains behind the video until a frame is ready. Reduced motion, data saving or missing animation support leave a static preview without extra scroll distance.
- Added frontend/student/js/landing-media.js and connected it to the existing GSAP matchMedia lifecycle in frontend/student/js/landing-motion.js. Replaced the old illustrative progress reveal. One ScrollTrigger uses 0.18-second smoothing and a native sticky container. Refresh measures the original layout position independently of the sticky offset. No scroll interception, additional animation loop or changes to the Three.js scenes.
- Video starts without a source. IntersectionObserver assigns one supported source within 320 px of the film. The original wider threshold could fetch while the featured grid was loading. Metadata defines the final seekable frame. The paused player coalesces scroll updates into one pending target and schedules at most one seek per animation frame, waiting for seek completion before sending another. Captions and progress follow the presented time.
- A pending load or seek shows a loading message after 400 ms. An error, invalid duration or another eight seconds without completion advances to the alternate source, then the stills. If the strip also fails, the poster remains and the sticky hold is removed. Breakpoint changes and page teardown remove listeners, cancel timers and pending frames, disconnect observation and release the media source.

#### Verification and limits

- Served the application through FastAPI on 127.0.0.1:8001. Inspected the real WebM in the in-app browser at 1440 × 900 and Chrome at 2560 × 1185. Returning to the same scroll position reproduced 5.417 seconds and 6.500 seconds respectively. Checked the About anchor, direction changes, slow steps, fast skips past the tour, and the final 11.958-second frame. No production console warnings or errors were observed.
- A temporary instrumented page recorded zero initial media loads, 51 completed seeks, zero overlaps and a maximum measured seek of 35 ms in one local run. Counts stayed fixed when idle. Switching to 768 × 1024 selected the small MP4. Switching to 390 × 844 emptied the player and removed its source. Reversing through the mobile sequence and returning to desktop worked.
- Simulated reduced motion yielded a static poster and zero video loads. Simulated unavailable codecs selected the strip. Deliberate missing WebM and MP4 URLs produced two expected media errors and the strip appeared. With only WebM missing, the full MP4 sought forward and back from 2.958 to 8.625 to 2.958 seconds. Removed temporary test and screenshot pages.
- Both changed scripts passed Node syntax checks. FFmpeg decoded all 288 frames of each encode. Saved and checked [discovery](docs/landing-phase-4/start.jpg), [lesson](docs/landing-phase-4/lesson.jpg), [practice](docs/landing-phase-4/practice.jpg), [progress](docs/landing-phase-4/progress.jpg), [certificate](docs/landing-phase-4/end.jpg) and [mobile](docs/landing-phase-4/mobile.jpg) screenshots.
- No required promotional asset remains missing. The film illustrates the workflow and does not capture a live student session. Both tested browsers use Chromium. Safari, Firefox, physical mobile devices, prolonged heap profiling and throttled network timeouts remain untested. Local timings are observations, not production guarantees. Phase 5 has not started.

### Phase 5 · Pre-change audit and integration checklist

Read the plan, landing markup, styles, motion and shared dependencies, Supabase session handling, FastAPI publishing, enrollment, test checkout, compiler and certificate routes. Both course shelves already share a public source. Platform settings, branding, public links and verification are real. The laptop, film, exercise output, progress and paper are examples.

- [x] Check header, anchors, authentication links, mobile menu, CTA, footer and configured contact. Keep saved themes and dark default.
- [x] Reuse the session client for returning learners. Check protected destinations, compiler and dashboard navigation.
- [x] Check public metadata, pricing, thumbnail fallback, empty/error/retry and GSAP card insertion. Count requests and guard against duplicate binding.
- [x] Resolve course access once. Check both paid courses and the guest and signed-in handoffs.
- [x] Check the verification form, API contract and isolated backend tests. Keep the sample separate.
- [x] Verify scroll behavior, scenes, responsive views, motion preference, console output and safe screenshots.
- [ ] BLOCKED · Live free enrollment, issued/revoked verification, real thumbnails and additional pages require suitable test data.

Risks identified before implementation include double access configuration in course-page.js, overlapping checkout reads and multiple listeners on free courses. The public header currently offers registration even to returning students. Session storage alone is insufficient evidence of authentication. The verifier currently treats any non-revoked successful payload as issued. Shared handlers also serve admin previews and other pages. Preserve those callers. The live feed has two paid courses, no supplied thumbnails and no open free offering. Checkout is a development simulation. Existing live suites write to the configured database, so they are unsuitable for read-only checks.

### Phase 5 · Completion report · 15 December 2026

#### Changes and integration boundaries

| Changed files relative to frontend/ | Result |
| --- | --- |
| student/html/index.html and student/js/index.js | Reused the existing Supabase client after page load. A matching server session changes public header, mobile, hero, practice, dashboard, closing and footer destinations. Sign-out restores guest links. The default remains dark even if storage is unavailable. No personal profile fields appear on the landing page. |
| student/js/landing-courses.js and shared/js/course-api.js | Guarded against repeated mounts and overlapping loads. Validated the list before insertion, handled optional lesson counts, enrollment availability and fallback artwork. Shared reads now stay deduplicated until settlement. Failed requests can retry immediately. Skipped redundant list prefetch on the landing page and repeated pointer transitions within a card. |
| student/html/course.html and shared/js/course-page.js | Deferred public access binding until the entitlement result. The editor keeps its preview path. A failed check leaves purchase and enrollment actions unavailable. Removed a misleading free-enrollment message in the paid course preview. |
| student/html/login.html and student/js/login.js | Added the fixed compiler return destination. Existing validated course and checkout returns and admin selection retain priority. No arbitrary redirect URL is accepted. |
| student/html/verify.html and student/js/verify.js | Prevented concurrent submissions, cleared stale results and required the submitted ID, issued-record shape and a valid completion date before a verified state. Preserved revoked and 404 handling. |

Also updated this plan and added six JPEGs under docs/landing-phase-5. Temporary instrumentation and export pages were removed. No CSS, scene, film, private lesson, backend, database schema, payment implementation or course record changes.

#### Data sources and authorization

All routes below use the existing /api/v1 prefix. Public GETs have no student authorization header. Protected calls use the existing Bearer session. No custom authentication or payment service was added.

| Routes inspected | Use and result |
| --- | --- |
| GET /platform/settings and /platform/branding | Site identity, support mail link, accent, logo and favicon. Both returned 200. |
| GET /auth/config and GET /auth/session | The existing client reads browser configuration. Only a session whose ID matches the server response switches account links. Unavailable authentication retains public navigation. POST /auth/session remains the login page's portal selection. |
| GET /courses and /courses/{id} | One published feed supplies both shelves. First three are eligible for featured placement in server order. Full grid uses 25-row limit/offset and ID deduplication. Both detail IDs matched. Summaries supply actual title, intro, facts, prices, lesson and review data. Both live entries lacked catalogue images and used existing decorative covers. |
| GET /me/courses and POST /courses/{id}/enroll | Detail page resolves active access. The server accepts new self-enrollment only for open free courses. Guest enrollment was rejected. No enrollment was submitted with a student session. |
| GET and POST /courses/{id}/checkout and POST /me/purchases/{id}/simulate | Public GET returned testMode for both published items. The existing checkout requires an explicit submission to start an order and uses the server response to determine access. Stopped before submission. No purchase, simulated success or charge was created. |
| GET /certificates/{code} | Public verifier accepts an issued record or the explicit revoked response. Missing records return 404. The sample paper has no live identifier. Existing account library uses its normal signed-in sync route. No private certificate was used as test data. |
| GET /me/account, /me/certificates and /compiler/languages | Guest calls returned 401, as did /me/courses and /auth/session. The standalone compiler runs the existing browser worker. Its public preview never calls the judge or lesson progress APIs. |

#### Test results

Served FastAPI at 127.0.0.1:8001. Used the signed-out in-app browser and an existing signed-in Chrome session. Viewport checks used 1366 × 900, 768 × 1024 and 390 × 844. No passwords or session material were collected for testing.

| Status | Check | Evidence and limits |
| --- | --- | --- |
| PASSED | Page, routes and CTA | All 17 tested page/anchor combinations resolved in the FastAPI test client. Inspected live header, logo, hero, footer and configured support mail link. Followed the catalogue, signup, login, compiler, dashboard and verification destinations. No email sent. |
| PASSED | Guest and student navigation | Login and registration forms loaded with enabled submit buttons. Guest dashboard, compiler and My courses visits redirected to login. Existing Chrome session switched to Dashboard, My courses and Continue learning. Dashboard opened after its session check. Ran the compiler's default Python print example and compared the output successfully. |
| PASSED | Two published paid courses | Python for Beginners at ₹10 and Payment Checkout Test at ₹99 each reached its matching detail page, guest login with course and checkout return parameters, and signed-in test checkout. Proceed was disabled until method selection. Checked method selection on the ₹99 screen without submitting. Guest POSTs to enrollment and checkout returned 401. |
| PASSED | Course loading, empty and retry | Delayed the actual read to inspect both loading states. A real high-offset request returned an empty array and both shelves reported no publications. Aborted the first network request on a temporary page. Each retry control recovered both shelves independently with one additional real read. No fake response was used. |
| PASSED | Requests, listeners and animations | One settings, branding, auth config and course list request each in the guest trace. Each load/retry button had one click binding through breakpoint changes. One checkout config read per instrumented course view. No scrolling-related feed polling. Delayed cards moved from partial opacity to fully visible. No console warnings or errors observed on the checked pages. |
| PASSED | Themes, mobile and visual regressions | The sticky mobile menu opened, Escape restored summary focus and About closed the menu. Switched dark to light and back. Checked both desktop studio-ready states, paper transform, demo counters and code completion. Slow and fast reverse scrubbing returned to 2.833 seconds at the same scroll position. Tablet selected the small MP4 and phone used stills. A simulated reduced-motion preference produced a loaded poster, no video source, zero canvases and no extra sticky distance. |
| PASSED | Verification negative cases | The CTA and legacy #verify redirect opened verify.html. Empty input was required, incomplete input gave a format error and a negative lookup returned the expected no-match response. No issued identity was asserted. |
| PASSED | Isolated automated checks | 30 local scripts parsed with Node. Checked local markup references on four pages. Existing test_course_certificates.py and test_course_lifecycle.py passed, including isolated issued, revoked and restored responses. FastAPI TestClient emitted a dependency deprecation warning about httpx. These tests do not establish live verification. |
| BLOCKED | Free enrollment and additional catalogue data | Both live courses are paid. No available free course, additional page or real thumbnail. No course was created or modified. |
| BLOCKED | Live certificate verification | No documented public test ID was found. No private learner record was submitted or included in evidence. |
| BLOCKED | Fresh password login, new registration and completed checkout | Used existing sessions and tested entry points. No test credentials, new account, confirmation email or enrollment-changing order. Post-login return behavior was inspected in code only. |
| NOT IMPLEMENTED | Production payment provider and optional links | This checkout exposes a development-only simulator. No configured public social, policy or terms destinations were found. No replacement destinations were added. |
| DEMONSTRATION ONLY | Promotional content | Hero dashboard and milestone, six-scene lesson tour, editor/output/tests, dashboard metrics and sample certificate. Real compiler, dashboard and verification links remain separate. |

No unresolved FAILED result among the executed checks. The public test course is visible because the backend publishes it. Review its publication status before launch. The public page uses the portal's existing Supabase CDN dependency and falls back to guest links if unavailable. Protected data and access decisions remain on their existing authenticated paths. The signed-in screenshot shows only public navigation, without a name or account records.

#### Screenshots and stop point

[Returning learner](docs/landing-phase-5/returning.jpg) · [Live catalogue](docs/landing-phase-5/courses.jpg) · [Guest paid detail](docs/landing-phase-5/detail.jpg) · [Compiler handoff](docs/landing-phase-5/practice.jpg) · [Light tablet tour](docs/landing-phase-5/tablet.jpg) · [Mobile menu](docs/landing-phase-5/mobile.jpg)

Before retesting blocked paths, use a separate development dataset with an open free course and a documented public test certificate. No Phase 6 optimization or Phase 7 QA work was started. Wait for explicit authorization.

### Phase 6 · Performance audit and completion · 15 December 2026

**Complete with outstanding targets and blocked checks.** Phase 7 requires separate authorization. All eight sections, both themes, original model, promotional film and LMS flows remain in place.

#### Load measurements

Windows, local FastAPI, Lighthouse 13.0.1 performance category, headless Chrome 159 with SwiftShader enabled, cold guest loads. Simulated desktop at 1350 × 940, DPR 1, 40 ms RTT, 10,240 Kbps and 1× CPU. Simulated mobile at 412 × 823, DPR 1.75, 150 ms RTT, 1,638.4 Kbps and 4× CPU slowdown. Baseline on port 8001 and optimized build on 8002. The first two columns per device reuse three-run medians per metric from the previous session. The last column per device is one new run after the fragment navigation fix. The single runs show variability and do not replace the earlier samples.

| Metric | Desktop baseline | Optimized median | Desktop final | Mobile baseline | Optimized median | Mobile final |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Lighthouse performance / 100 | 71 | 80 | 72 | 70 | 85 | 86 |
| FCP, ms | 814 | 281 | 295 | 3,030 | 945 | 971 |
| LCP, ms | 1,068 | 743 | 1,223 | 7,134 | 4,308 | 4,215 |
| CLS | 0.0008 | 0 | 0 | 0.0017 | 0 | 0 |
| Total blocking time, ms | 629 | 417 | 571 | 16 | 13 | 31 |
| JS boot-up, ms | 1,300 | 907 | 963 | 367 | 365 | 436 |
| Main thread, ms | 1,915 | 1,286 | 1,493 | 1,551 | 1,433 | 1,760 |
| Speed Index, ms | 1,663 | 1,149 | 1,426 | 3,353 | 2,148 | 2,167 |
| Observed load event, ms | 487 | 224 | 362 | 416 | 214 | 262 |
| HTTP(S) requests | 37 | 35 | 35 | 34 | 31 | 31 |
| Transferred bytes | 2,342,907 | 911,299 | 911,072 | 1,207,936 | 312,786 | 312,561 |

**Interpretation.** Transfer fell 61% on desktop and 74% on mobile. Both final runs had zero CLS, zero repeated HTTP URLs, one public catalogue request, no non-200 HTTP responses and no initial tour media. Desktop LCP stayed within 2.5 seconds but rose by 155 ms versus baseline in the final run. The two largest desktop tasks (354 and 294 ms) were unattributed by Lighthouse. Mobile LCP improved by 2.92 seconds but missed 2.5 seconds. The hero image was the LCP element in both final reports. Final mobile JS, main-thread and blocking times rose versus baseline despite earlier median improvements. Neither final score reached 90. Local observed LCP was 471 and 517 ms respectively. These are lab observations. No field INP or population-level Core Web Vitals were collected. During earlier rapid keyboard and theme checks, the largest recorded Event Timing duration reached 808 ms in emulation. This is a responsiveness concern, not a measured INP.

#### Implementation and audit findings from the previous session

- The original synchronous scripts, shared Google font import, uncompressed assets and large images contributed to the initial load. Deferred navigation, platform info and course API setup retain the shared mounting order. The header placeholder reserves 80 or 68 px. The landing page preloads local Inter and Space Grotesk with swap and uses the shared base rules directly. Other pages retain the existing font import through the common stylesheet, which now also imports the base file. That adds a stylesheet dependency to those pages.
- Supplied hero JPEG (240,658 bytes) now has AVIF choices of 35,873 and 94,539 bytes. The 234,452-byte cover JPEG has a 55,325-byte AVIF alternative. Both JPEGs remain available. The new 64 px default favicon is 7,668 bytes versus 172,075. Custom branding remains supported. The poster and fallback covers load near their sections. Desktop and mobile requested one hero variant each.
- The original 550,172-byte GLB has 22,122 triangles across base, lid and screen, two materials and three embedded WebP maps (2048² colour, 1024² normal and ORM). Retained full detail, reflection and dashboard resolution. The three source maps alone would use about 32 MiB as RGBA8 with full mip chains, excluding browser copies and render targets. This is an estimate. Lighting now computes column distances once and skips inactive strips. The isolated HDR buffer hash matched, with a first call of 64.19 vs 19.89 ms in Node. Shader preparation and texture uploads yield where supported. The laptop DPR cap stays 1.65 on desktop and 1 on tablet, with no tablet reflection. Paper stays capped at 1.75.
- Deferred hero GPU setup to the opening and intersection, kept static art until a complete draw, and moved per-frame dimensions into ResizeObserver. Cancelable GSAP ticks, per-attempt aborts and restoration on the original canvas allow teardown and recovery. ScrollTrigger reuses layout offsets within refresh, avoids a redundant initial resize pass and skips unchanged dashboard digits. Existing responsive reversion and page history lifecycle remain.
- Preserved the 12-second, 24 fps tour, 1280 × 720 VP9 WebM and H.264 MP4, 768 × 432 tablet MP4, six-step WebP and poster. See Phase 4 for exact sizes. Video selection waits for visibility. The paused decoder uses one outstanding seek, suppresses repeated frame targets and stops scheduling seeks and stall timers outside the viewport or in a hidden tab. Responsive teardown releases the source. Retaining a selected file for reverse scroll can allow browser buffering to continue. Below 721 px the strip replaces video. Above 900 px the desktop path also applies to wide landscape tablets.
- The public feed was already shared between shelves. No new polling, private data fetch, API cache, authentication change or payment change was needed. FastAPI static compression is intentional. The final Three.js bundle transferred 150,715 bytes and the GLB 326,838 bytes versus 569,418 and 550,412 originally. Only student/shared static mounts use this wrapper. Range responses skip gzip. Landing assets have one-day freshness and versioned vendor directories one year immutable. Change the asset URL on urgent replacement and bump vendor paths for new versions. API, admin and protected media routes remain separate. The earlier header checks returned gzip, ETag 304 and exact 90-byte 206 media ranges. Running servers need a restart to pick up the Python change.

#### Regression and memory checks

| Session | Status | Evidence |
| --- | --- | --- |
| Previous | PASSED | Chrome CSS viewport checks at 1920 × 1080, 1368 × 900, 1024 × 768, 768 × 1024, 428 × 926, 392 × 844 and 320 × 640. Zero horizontal overflow in sampled states. Dark and light switching and six keyboard menu toggles worked. |
| Previous | PASSED | Four forward and reverse cycles through all sections at 1368 × 900. Both 3D surfaces rendered. 21 desktop triggers, one feed request, 86 seeks and zero overlaps. WebM moved from 3.79 to 9.63 to 11.96 and back through 3.83 to 0 seconds. The tablet MP4 stayed at 6 seconds through an offscreen jump and returned to 2.63. Phone strip reversed with no video. |
| Previous | PASSED | Heap samples during the four cycles stayed at 24–25 MiB and ended at 24 MiB. After both scenes loaded, the instrumented texture balance stayed at 14. Offscreen and idle draw counts stayed flat at sampled pauses. Cumulative long-task duration held at 73 ms across those cycles. On phone resize both contexts were released, canvases and video source disappeared, triggers fell to 18 and buffer/program balances reached zero. No growing allocation trend identified in this exercise. |
| Previous | PASSED | Simulated WebGL loss and restoration returned a complete frame. Missing model, unavailable WebGL and simulated reduced motion retained artwork. Reduced motion selected the poster and zero triggers. WebM failure fell back to desktop MP4. Missing codecs plus missing strip removed the sticky distance and kept the poster. |
| Previous | PASSED | Real public feed populated two featured and two catalogue cards. Two induced request failures followed by retries from both shelves made three attempts and recovered the real data. Both paid courses reached matching details, guest checkout return parameters and signed-in checkout with Proceed disabled. No payment or enrollment submitted. |
| Previous | PASSED | Login, signup and verification forms opened. Required empty certificate input received focus. Guest compiler and dashboard links reached login. Existing authorized session on 127.0.0.1 port 8001 reached the dashboard and compiler. Returning retained eight sections, four cards and one tour. No ordinary runtime errors observed. |
| Resumed | PASSED | Confirmed the previous implementation and report files, including image sources and static server scope. Git status unavailable because the workspace has no Git repository. All four modified JS files passed Node syntax checks. |
| Resumed | PASSED | Rechecked missing media in the in-app browser with both URLs set to missing files before deferred scripts ran. The real film source was absent, the video had no src, the 2592 px strip and 720 px poster loaded, and the fixture recorded zero seeks and zero JS errors. Removed the temporary diagnostic page. |
| Resumed | PASSED | Fixed an earlier direct #about load that could stop at the hero during ScrollTrigger setup. Native instant positioning applies during the loader only. The real About section settled at 87 px with a WebM frame. The catalogue settled at 88 px before and after reload, with two cards, eight sections, no overflow and no console warnings or errors reported. |
| Resumed | FAILED | Performance goals of 90+ on both profiles and mobile LCP ≤ 2.5 seconds were missed. Desktop LCP and both CLS checks passed. |
| Both | BLOCKED | No available free course or documented public certificate ID. No invented data, learner certificate, credential entry or account creation. |
| Both | NOT TESTED | Physical hardware matrix, Safari and Firefox, field INP, precise GPU memory reclamation, exhaustive listener counts and a multi-hour soak. Some internal texture/framebuffer handles remained in raw create/delete counts at forced context teardown. Those counters cannot measure driver reclamation. Heap samples across separate navigations include browser caching and collection delays. |
| Both | NOT APPLICABLE | Real payment submission and production data changes were outside the permitted checks. Dashboard figures, coding animation and sample certificate are demonstrations. |

#### Files and evidence

- Modified in the previous session — `backend/main.py`, `frontend/shared/css/common.css`, `frontend/student/html/index.html`, `frontend/student/css/landing.css`, and `frontend/student/js/` files `navigation.js`, `landing-motion.js`, `landing-scenes.js` and `landing-media.js`.
- Added — `frontend/shared/css/common-base.css` and `frontend/student/assets/landing/` files `workstation-768.avif`, `workstation-1536.avif`, `covers-960.avif` and `favicon.png`. No original art, film, model or texture was removed.
- Resumed — updated `frontend/student/css/landing.css` and this plan, removed temporary `frontend/student/html/phase6-check.html`, and added final reports. No production dependency added.
- [Previous runs and resources](docs/landing-phase-6/measurements.json) · [Baseline desktop](docs/landing-phase-6/before-desktop.html) · [Baseline mobile](docs/landing-phase-6/before-mobile.html) · [Previous optimized desktop](docs/landing-phase-6/after-desktop.html) · [Previous optimized mobile](docs/landing-phase-6/after-mobile.html)
- [Final desktop](docs/landing-phase-6/final-desktop.html) · [Final mobile](docs/landing-phase-6/final-mobile.html) · [Final metrics and network entries](docs/landing-phase-6/final.json). Reports include captured filmstrips. Previous screenshots are [desktop before](docs/landing-phase-6/before-desktop.jpg), [desktop after](docs/landing-phase-6/after-desktop.jpg), [mobile before](docs/landing-phase-6/before-mobile.jpg) and [mobile after](docs/landing-phase-6/after-mobile.jpg). Preview JPEGs are in the same directory.

**Stop after Phase 6.** When authorized, prioritize real-device hero load and interaction latency, wide tablet media choice, context teardown on hardware GPUs, deep links and cross-browser verification in Phase 7.

### Phase 7 · Final visual QA · 15 December 2026

Started the stopped FastAPI server on port 8001. Reviewed all eight sections in the browser, including forward and reverse tour scrolling, both themes, mobile navigation, the real paid cards and signed-in LMS destinations. Corrected a category artwork override and the dashboard notes in `frontend/student/css/landing.css`, versioned the stylesheet in `frontend/student/html/index.html` and required homepage revalidation in `backend/main.py`. Restarted the server and verified 200, 304 and video 206 responses. All 41 local reference checks passed. The temporary screenshot helper was removed.

See the [final QA report](AOTMS_LANDING_QA_REPORT.md) for the [desktop](docs/landing-phase-7/desktop-review.jpg), [tablet](docs/landing-phase-7/tablet-review.jpg) and [mobile](docs/landing-phase-7/mobile-review.jpg) evidence, files and remaining limitations. Free enrollment and live certificate verification remain blocked by missing safe test data. Physical devices, additional browser engines and field performance remain unverified. The Phase 6 performance goals remain open. No order, account, enrollment or production course data was changed.

**End of authorized landing page phases.** The local site remains available at [AOTMS](http://127.0.0.1:8001/student/html/index.html).

### Follow-up · Laptop opening and My lessons · 15 December 2026

On a fresh visit at the top of the page, the camera turns around the closed laptop, the existing GLB lid opens on its hinge and the screen wakes to a labeled My lessons sample. The completion badge follows. The preview uses a local texture and reads no learner information. The existing LMS links remain unchanged.

Updated `frontend/student/js/landing-scenes.js`, `frontend/student/js/landing-motion.js`, `frontend/student/css/landing.css` and the asset versions in `frontend/student/html/index.html`. The GSAP entrance lasts 2.5 seconds on desktop and 1.9 seconds on tablet. Leaving the scene ends the entrance, so reverse scrolling returns to the open laptop. A three-second startup limit skips the turn on slow loads. Phones, reduced motion, data saver and unavailable WebGL retain the existing still.

Both scripts passed syntax checks. Inspected [three desktop frames](docs/landing-hero-opening.jpg) at 992 × 901, the tablet entrance at 820 × 1060 and the mobile still at 390 × 844 in the in-app browser. Adjusted the camera to keep the rising lid clear of the upper fade. Confirmed that scrolling away during the entrance and returning restores the open view. No console warnings or errors appeared. One reload went directly to the open view. Reduced motion, data saver and WebGL loss were not separately simulated in this follow-up.
