const coursePageLayout = document.createElement('template');
coursePageLayout.innerHTML = `  <main class="dashboard-content" id="courseFallback">
    <section class="panel" aria-labelledby="courseTitle">
      <a class="text-link" href="my-courses.html">← Back to My Courses</a>
      <h1 id="courseTitle">Loading course…</h1>
      <p id="courseStatus" role="status">Getting the course details.</p>
      <div class="portal-layout-skeleton" data-skeleton-kind="course-info" aria-hidden="true"></div>
    </section>
  </main>
  <template id="courseShell">
    <div class="course-page">
      <a class="skip-link" href="#view">Skip to content</a>
      <div data-student-navigation="public" data-current="courses.html"></div>
      <div data-course-slot></div>
    </div>
  </template>
  <template id="pythonCourse">
    <main class="python-course" id="view">
      <div class="python-grid">
        <header class="python-intro">
          <nav aria-label="Breadcrumb"><a href="courses.html">Browse Courses</a><span aria-hidden="true"> / </span><span aria-current="page">Python for Beginners</span></nav>
          <h1>Python for Beginners</h1>
          <p>Write your first Python program, practice with small exercises, and build a number-guessing game.</p>
          <ul class="python-facts"><li>Beginner</li><li>Self-paced outline</li><li>Coding exercises</li></ul>

        </header>
        <aside class="python-access" aria-labelledby="pythonAccess">
          <div class="python-cover">
            <span>Python example</span>
            <pre><code><b>for</b> step <b>in</b> range(1, 4):
    print(f"Step {step}")</code></pre>
            <button class="python-video-trigger" type="button" data-python-video data-python-only aria-haspopup="dialog"><span class="python-play" aria-hidden="true">▶</span><span>Preview this course</span></button>
          </div>
          <div class="python-access-body">
            <h2 id="pythonAccess">Paid course</h2>
            <p id="courseAccessPrice" aria-label="Catalog price"><strong></strong></p>
            <a class="btn btn-primary" id="courseStart" href="#pythonCurriculum" hidden>Go to course</a>
            <button class="btn btn-primary" id="courseBuy" type="button" aria-haspopup="dialog" hidden>Buy now</button>
            <a href="#pythonCurriculum" data-shared-curriculum-link>View curriculum <span aria-hidden="true">↓</span></a>
            <section class="python-includes" data-python-only aria-labelledby="pythonAsideIncludes">
              <h3 id="pythonAsideIncludes">This course includes</h3>
              <ul data-python-includes></ul>
            </section>
            <p class="course-lifetime-access" id="courseLifetimeAccess" hidden><span aria-hidden="true">∞</span> Full lifetime access</p>
            <div class="course-share-row">
              <button class="icon-btn" id="courseShare" type="button" aria-label="Share course" title="Share course">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m8.6 10.4 6.8-3.8m-6.8 7 6.8 3.8"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/></svg>
              </button>
            </div>
          </div>
        </aside>
        <div class="python-content">
          <div class="python-stats" data-python-only>
            <a href="#pythonRatings"><strong>Course rating</strong><span>No ratings available</span></a>
            <div><strong>Learners</strong><span>Count unavailable</span></div>
          </div>
          <nav data-course-section="jumps" class="python-jumps" aria-label="On this page"><a href="#pythonOutcomes">Outcomes</a><a href="#pythonCurriculum">Curriculum</a><a href="#pythonRequirements">Requirements</a><a href="#pythonResources" data-python-only>Resources</a></nav>
          <section data-course-section="outcomes" class="python-outcomes" id="pythonOutcomes">
            <h2>What you’ll learn</h2>
            <ul>
              <li>Use variables to store numbers and text.</li>
              <li>Make decisions with conditions and repeat work with loops.</li>
              <li>Organize items in lists and look up values in dictionaries.</li>
              <li>Write reusable functions and combine them in a small game.</li>
            </ul>
            <div class="python-more" data-python-only>
              <div id="pythonMoreOutcomes" hidden><ul><li>Use input validation to handle unexpected guesses.</li><li>Read simple error messages and test edge cases.</li></ul></div>
              <button type="button" class="disclosure-link" id="pythonToggleOutcomes" aria-expanded="false" aria-controls="pythonMoreOutcomes">More</button>
            </div>
          </section>
          <section data-course-section="topics" data-python-only>
            <h2>Explore related topics</h2>
            <div class="python-topic-links"><a href="#pythonCurriculum">Python fundamentals</a><a href="course.html?course=data-structures">Data structures</a></div>
          </section>
          <section id="courseIncluded" data-course-section="includes" class="python-includes" data-python-only>
            <h2>This course includes</h2>
            <ul data-python-includes></ul>
          </section>
          <section id="pythonCurriculum" data-course-section="curriculum">
            <div class="python-section-heading">
              <div><h2>Course content</h2><p></p></div>
              <button class="btn btn-outline btn-sm" type="button" id="pythonToggleModules">Expand all</button>
            </div>
            <div class="python-modules"></div>
          </section>
          <section id="pythonRequirements" data-course-section="requirements">
            <h2>Requirements</h2>
            <p data-python-only>Access to a computer with an internet connection.</p>
            <p>No prior programming experience is needed. Use Python 3 on your computer or a browser-based Python editor for the exercises.</p>
          </section>
          <section id="courseDescription" data-course-section="description">
            <h2 data-shared-description-heading>About the course</h2>
            <p data-course-description>Start with short programs you can read in one sitting. Each module builds toward a game that accepts input, responds to guesses, and keeps running until the player wins.</p>
          </section>
          <section id="pythonAudience" data-course-section="audience" data-python-only>
            <h2>Who this course is for</h2>
            <ul class="python-resource-links"><li>Beginners writing their first Python program.</li><li>Learners who want structured practice with loops, functions, and basic data structures.</li><li>Anyone who wants to build and test a small command-line game.</li></ul>
          </section>
          <section id="pythonResources" data-course-section="resources" data-python-only>
            <h2>Learning resources</h2>
            <ul class="python-resource-links">
              <li><a href="https://cs50.harvard.edu/python/notes/0/">Harvard CS50 notes on functions and variables</a></li>
              <li><a href="https://docs.python.org/3/tutorial/">Official Python tutorial</a></li>
              <li><a href="https://www.python.org/downloads/">Download Python 3</a></li>
              <li><a href="../../shared/assets/python/guessing-game-starter.py" download>Download the guessing-game starter file (.py)</a></li>
              <li><a href="../../shared/assets/python/python-notebook-resources.ipynb" download>Download Notebook Resources (.ipynb)</a></li>
            </ul>
          </section>
          <section id="courseRelated" data-course-section="related" data-python-only>
            <h2>Courses to take next</h2>
            <div class="python-next">
            </div>
          </section>
          <section id="pythonRatings" data-python-only>
            <h2>Course rating</h2>
            <p>No course ratings or learner reviews are available yet.</p>
          </section>
        </div>
      </div>
      <dialog class="python-dialog" id="courseShareDialog" aria-labelledby="courseShareTitle">
        <form method="dialog" class="python-section-heading">
          <h2 id="courseShareTitle">Share this course</h2>
          <button class="icon-btn" aria-label="Close share dialog" autofocus>×</button>
        </form>
        <div class="course-share-row">
          <label class="sr-only" for="courseShareLink">Course link</label>
          <input id="courseShareLink" type="url" readonly>
          <button class="btn btn-primary" id="courseShareCopy" type="button">Copy link</button>
        </div>
        <div class="course-share-actions">
          <a class="btn btn-outline btn-sm" id="courseShareEmail"><span aria-hidden="true">✉</span> Email</a>
        </div>
        <p id="courseShareStatus" role="status"></p>
      </dialog>
      <dialog class="python-dialog" id="courseCheckout" aria-labelledby="courseCheckoutTitle">
        <form method="dialog" class="python-section-heading">
          <h2 id="courseCheckoutTitle">Checkout unavailable</h2>
          <button class="btn btn-outline btn-sm" autofocus>Close</button>
        </form>
        <p>Online purchases are currently unavailable for this course.</p>
      </dialog>
      <dialog class="python-dialog" id="pythonPreview" aria-labelledby="pythonPreviewTitle">
        <form method="dialog" class="python-section-heading">
          <h2 id="pythonPreviewTitle">Your first Python program</h2>
          <button class="btn btn-outline btn-sm" aria-label="Close lesson preview" autofocus>×</button>
        </form>
        <p data-preview-intro>Assign a number to a variable and use <code>print()</code> to display a result.</p>
        <pre><code>points = 3
print(points + 2)</code></pre>
        <p data-preview-question>What will this program print?</p>
        <details><summary>Reveal the answer</summary><p data-preview-answer>It prints <code>5</code>. Python adds <code>2</code> to the value stored in <code>points</code>.</p></details>
      </dialog>
      <dialog class="python-dialog python-video-dialog" id="pythonVideo" aria-labelledby="pythonVideoTitle" data-python-only>
        <form method="dialog" class="python-section-heading">
          <h2 id="pythonVideoTitle">Introduction to the Course</h2>
          <button class="btn btn-outline btn-sm" aria-label="Close video preview" autofocus>×</button>
        </form>
        <p>This preview uses Harvard CS50’s supplementary lesson on Python functions and variables.</p>
        <div class="python-player"></div>
        <a href="https://video.cs50.io/JP7ITIXGpHk" target="_blank" rel="noopener noreferrer">Open in the CS50 video player ↗</a>
        <section class="python-preview-curriculum" aria-labelledby="pythonPreviewCurriculumTitle">
          <h3 id="pythonPreviewCurriculumTitle">Course content</h3>
          <p data-preview-access></p>
          <div class="python-modules" data-preview-modules></div>
        </section>
      </dialog>
    </main>
  </template>`;
document.querySelector('[data-course-layout]').replaceWith(coursePageLayout.content);
