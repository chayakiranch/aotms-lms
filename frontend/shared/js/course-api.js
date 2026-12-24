const courseApi = {
  publicRequests: new Map(),

  publicCourses(path = 'courses') {
    const cached = this.publicRequests.get(path);
    if (cached && cached.until > Date.now()) return cached.request;
    // Keep slow in-flight reads shared. The reuse window starts after a successful response.
    const entry = { until: Infinity };
    entry.request = this.request(path).then(result => {
      entry.until = Date.now() + 5000;
      return result;
    }).catch(error => {
      if (this.publicRequests.get(path) === entry) this.publicRequests.delete(path);
      throw error;
    });
    this.publicRequests.set(path, entry);
    return entry.request;
  },
  async session() {
    const client = await window.studentAuthClient;
    if (!client) return null;
    const { data } = await client.auth.getSession();
    const context = window.studentPortalContext ? await window.studentPortalContext : null;
    if (context?.redirecting) throw Object.assign(new Error('Opening the administrator portal.'), {status: 403});
    if (data.session && context?.preview) {
      return { ...data.session, user: { ...data.session.user, id: context.demoProfile.id, email: 'preview@student.invalid' } };
    }
    if (data.session) {
      try { sessionStorage.setItem('aotmsStudentId', data.session.user.id); } catch { /* Optional browser progress. */ }
    }
    return data.session;
  },

  async request(path, { method = 'GET', body, signedIn = false, timeout = 15000, signal } = {}) {
    const headers = {};
    const context = signedIn && window.studentPortalContext ? await window.studentPortalContext : null;
    if (context?.redirecting) throw Object.assign(new Error('Opening the administrator portal.'), {status: 403});
    if (context?.preview) {
      const route = path.split('?')[0];
      if (route === 'me/account' && method === 'GET') return { ...context.demoProfile };
      if (route === 'me/dashboard/certificates') return { count: 0, typeCount: 0, latest: null, achievements: [] };
      if (route === 'me/dashboard/activity') return { totalMinutes: 0, days: [] };
      if (route === 'me/dashboard/streak') return { days: 0, activeToday: false };
      if (route === 'me/dashboard/goals') return { goals: [], completedCount: 0, totalCount: 0 };
      if (route === 'me/dashboard') return { account: { ...context.demoProfile }, courses: [], certificates: { count: 0, typeCount: 0, latest: null } };
      if (route === 'me/study-plans/next') return null;
      if (route === 'me/purchases' && method === 'GET') return { items: [], hasNext: false, summary: { all: 0, attention: 0, paid: 0, refunded: 0, totalPaid: 0, activeCourses: 0 } };
      if (['me/courses', 'me/dashboard/courses', 'me/results', 'me/certificates'].includes(route) && method === 'GET') return [];
      if (route === 'me/certificates/sync') return [];
      if (route.startsWith('me/') || (method !== 'GET' && !route.startsWith('admin/') && !route.startsWith('private-video/preview/') && !route.startsWith('private-video/documents/preview/'))) {
        throw Object.assign(new Error('This action is disabled in administrator preview.'), { status: 403 });
      }
    }
    if (signedIn) {
      const session = await this.session();
      if (!session) throw Object.assign(new Error('Log in to continue.'), { status: 401 });
      headers.Authorization = 'Bearer ' + session.access_token;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch('/api/v1/' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout)
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw Object.assign(new Error(typeof result.detail === 'string' ? result.detail : 'The course request failed.'), { status: response.status });
    }
    return response.json();
  },

  adminDirectory() {
    this.directoryRequest ??= this.request('admin/directory', { signedIn: true }).catch(error => {
      this.directoryRequest = undefined;
      throw error;
    });
    return this.directoryRequest;
  },

  enrollments() {
    if (window.StudentDashboardData) return StudentDashboardData.get();
    this.enrolledRequest ??= this.request('me/courses', { signedIn: true }).then(async courses => {
      await Promise.all(courses.filter(course => course.active).map(course => this.importBrowserProgress(course)));
      return courses;
    }).catch((error) => {
      this.enrolledRequest = undefined;
      throw error;
    });
    return this.enrolledRequest;
  },

  async importBrowserProgress(course) {
    try {
      const user = sessionStorage.getItem('aotmsStudentId');
      if (!user) return;
      const key = 'aotms-learning-v2:' + user + ':' + course.id;
      if (localStorage.getItem(key + ':cloud-imported')) return;
      const saved = JSON.parse(localStorage.getItem(key)) || {};
      const completed = (course.lessonIds || course.curriculum.flatMap(module => module.lessons.map(lesson => lesson.id)))
        .filter(id => saved[id]?.done === true);
      if (completed.length) {
        const result = await this.request('me/courses/' + encodeURIComponent(course.id) + '/progress/import',
          { method: 'POST', body: { completed }, signedIn: true });
        for (const id of result.imported) course.progress.lessons[id] = { done: true, passed: false };
      }
      localStorage.setItem(key + ':cloud-imported', '1');
    } catch {
      // Keep using saved cloud progress. Retry the import on a later visit.
    }
  },

  progress(course) {
    const completed = Number.isFinite(course.completedCount) ? course.completedCount : Object.values(course.progress?.lessons || {}).filter(lesson => lesson.done).length;
    return { completed, percent: course.lessonCount ? Math.floor(completed * 100 / course.lessonCount) : 0 };
  }
};

function prefetchPublicCourse(event) {
  const link = event.target.closest?.('a[href]');
  if (!link || link.origin !== location.origin) return;
  if (event.relatedTarget instanceof Node && link.contains(event.relatedTarget)) return;
  if (link.pathname.endsWith('/courses.html') && !link.pathname.includes('/admin/')) {
    if (document.querySelector('[data-catalogue]')) return;
    courseApi.publicCourses().catch(() => {});
  } else if (link.pathname.endsWith('/course.html')) {
    const slug = new URLSearchParams(link.search).get('course');
    if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug || '')) {
      courseApi.publicCourses('courses/' + encodeURIComponent(slug)).catch(() => {});
    }
  }
}

document.addEventListener('pointerover', prefetchPublicCourse);
document.addEventListener('focusin', prefetchPublicCourse);

document.addEventListener('click', async (event) => {
  if (!event.target.closest('#profileButton')) return;
  const list = document.querySelector('[data-profile-course-list]');
  if (!list || document.querySelector('#profilePanel').hidden) return;
  if (!list.childElementCount) list.textContent = 'Loading course progress…';
  try {
    const courses = await courseApi.enrollments();
    let completed = 0;
    const rows = courses.map(course => {
      const progress = courseApi.progress(course);
      completed += progress.completed;
      const row = document.createElement('div');
      row.className = 'profile-course-row';
      const meter = document.createElement('progress');
      meter.max = 100;
      meter.value = progress.percent;
      meter.setAttribute('aria-label', course.title + ' progress');
      row.append(Object.assign(document.createElement('span'), { textContent: course.title }),
        Object.assign(document.createElement('b'), { textContent: progress.percent + '%' }), meter);
      return row;
    });
    document.querySelector('[data-profile-course-total]').textContent = courses.length;
    document.querySelector('[data-profile-lesson-total]').textContent = completed;
    document.querySelector('[data-profile-active]').textContent = courses.filter(course => course.active).length + ' active';
    list.replaceChildren(...rows.slice(0, 3));
    if (!rows.length) list.textContent = 'No enrolled courses yet.';
  } catch {
    list.textContent = 'Course progress could not be loaded.';
  }
});

function mountCourseLists(event) {
  const featured = document.querySelector('[data-featured-courses]');
  const enrolled = document.querySelector('[data-dashboard-courses]');
  const list = featured || enrolled;
  if (!list) return;
  if (event?.type === 'student:dashboard-updated' && enrolled) list.replaceChildren();
  const status = document.querySelector(featured ? '[data-featured-status]' : '[data-dashboard-course-status]');
  if (featured && window.LandingCourses) {
    window.LandingCourses.mount(featured, status, courseApi);
    return;
  }
  (featured ? courseApi.publicCourses() : courseApi.enrollments()).then((courses) => {
    list.querySelector('.course-card-placeholder')?.remove();
    const visibleCourses = featured ? courses : courses.slice(0, 3);
    for (const course of visibleCourses) {
      const link = document.createElement('a');
      link.className = featured ? 'course-preview' : 'learning-item dashboard-course-card';
      const lessonParam = course.nextLessonId && course.active ? '&lessonId=' + encodeURIComponent(course.nextLessonId) : '';
      link.href = (featured || !course.active ? 'course.html?course=' : 'learning.html?course=') + encodeURIComponent(course.id) + lessonParam;
      const title = document.createElement('h3');
      title.textContent = course.title;
      const summary = document.createElement('p');
      summary.textContent = featured ? course.intro : course.lessonCount + ' lessons';
      if (featured) {
        const art = document.createElement('div');
        art.className = 'course-preview-panel';
        art.setAttribute('aria-hidden', 'true');
        link.append(art, title, summary);
      } else {
        const { completed, percent } = courseApi.progress(course);
        const python = /python/i.test(course.title);
        const art = document.createElement('div');
        art.className = 'course-art my-course-art';
        art.setAttribute('aria-hidden', 'true');
        if (course.cover || course.catalogueImage) {
          const img = new Image();
          img.className = 'course-cover-img';
          img.alt = '';
          img.loading = 'lazy';
          img.src = course.cover || course.catalogueImage;
          img.addEventListener('error', () => img.remove());
          art.append(img);
        } else {
          art.append(Object.assign(document.createElement('span'), { textContent: (course.title || 'Course').split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() }));
        }
        const info = document.createElement('div');
        info.className = 'learning-info';
        const meta = document.createElement('div');
        meta.className = 'learning-meta';
        const category = document.createElement('span');
        category.className = 'course-tag';
        category.textContent = completed > 0 && percent < 100 ? 'Continue learning' : 'Course';
        const state = document.createElement('span');
        state.textContent = !course.active ? 'Access expired' : percent >= 100 ? 'Completed' : completed || course.lastViewedLessonId ? 'In progress' : 'Not started';
        meta.append(category, state);
        const caption = document.createElement('p'); caption.className = 'my-course-progress-caption';
        caption.textContent = completed + ' of ' + course.lessonCount + ' lessons complete';
        const nextLine = document.createElement('p');
        nextLine.className = 'learning-next';
        nextLine.textContent = !course.active ? 'Renew enrollment to continue'
          : percent >= 100 ? 'Course completed'
          : course.nextLessonTitle ? 'Next lesson · ' + course.nextLessonTitle
          : 'Ready to start';
        const row = document.createElement('div');
        row.className = 'progress-row';
        const track = document.createElement('div');
        track.className = 'progress-track';
        track.setAttribute('role', 'progressbar');
        track.setAttribute('aria-label', course.title + ' progress');
        track.setAttribute('aria-valuenow', String(percent));
        const fill = document.createElement('span');
        fill.style.width = percent + '%';
        track.append(fill);
        row.append(track, Object.assign(document.createElement('b'), { textContent: percent + '%' }));
        const actionBtn = document.createElement('span');
        actionBtn.className = 'learning-resume-btn';
        actionBtn.setAttribute('aria-hidden', 'true');
        actionBtn.textContent = !course.active ? 'View access' : percent >= 100 ? 'Review course' : completed > 0 || course.lastViewedLessonId ? 'Continue learning' : 'Start learning';
        info.append(meta, title, caption, row, nextLine);
        link.append(art, info, actionBtn);
      }
      list.append(link);
    }
    status.textContent = courses.length ? '' : featured ? 'No courses are published yet.' : 'Enroll in a course to start learning.';
    if (enrolled) {
      const cta = document.querySelector('.welcome-cta');
      const candidates = courses.filter(course => course.active && course.lessonCount > 0 &&
        courseApi.progress(course).completed < course.lessonCount);
      const inProgress = candidates.find(course => course.lastViewedLessonId || course.completedCount > 0) || candidates[0];
      const completedCourse = courses.find(course => course.active && courseApi.progress(course).percent >= 100);
      const target = inProgress || completedCourse;
      if (cta) {
        if (inProgress) {
          const lp = inProgress.nextLessonId ? '&lessonId=' + encodeURIComponent(inProgress.nextLessonId) : '';
          cta.href = 'learning.html?course=' + encodeURIComponent(inProgress.id) + lp;
          cta.firstChild.textContent = 'Resume learning ';
        } else if (completedCourse) {
          cta.href = 'learning.html?course=' + encodeURIComponent(completedCourse.id);
          cta.firstChild.textContent = 'Review course ';
        } else {
          cta.href = 'courses.html';
          cta.firstChild.textContent = 'Browse courses ';
        }
      }
      const card = document.querySelector('[data-welcome-progress]');
      if (card) {
        if (target) {
          const { completed, percent } = courseApi.progress(target);
          const lp = inProgress && target.nextLessonId ? '&lessonId=' + encodeURIComponent(target.nextLessonId) : '';
          card.href = 'learning.html?course=' + encodeURIComponent(target.id) + lp;
          card.querySelector('[data-progress-title]').textContent = target.title;
          if (window.portalPolish) window.portalPolish.count(card.querySelector('[data-progress-percent]'), percent);
          else card.querySelector('[data-progress-percent]').textContent = percent;
          card.querySelector('[data-percent-unit]').hidden = false;
          card.querySelector('[data-progress-caption]').textContent = percent >= 100
            ? 'All ' + target.lessonCount + ' lessons completed'
            : target.nextLessonTitle
              ? 'Next: ' + target.nextLessonTitle + ' (' + completed + '/' + target.lessonCount + ')'
              : completed + ' of ' + target.lessonCount + ' lessons completed';
          const meter = card.querySelector('[role="progressbar"]');
          meter.setAttribute('aria-valuenow', String(percent));
          meter.setAttribute('aria-label', target.title + ' progress');
          meter.firstElementChild.style.width = percent + '%';
        } else {
          card.href = 'courses.html';
          card.querySelector('[data-progress-title]').textContent = 'No active course';
          card.querySelector('[data-progress-percent]').textContent = '0';
          card.querySelector('[data-percent-unit]').hidden = false;
          card.querySelector('[data-progress-caption]').textContent = 'Browse courses to get started';
          const meter = card.querySelector('[role="progressbar"]');
          meter.setAttribute('aria-valuenow', '0');
          meter.firstElementChild.style.width = '0%';
        }
      }
      const enrollmentCount = document.querySelector('#dashboardEnrollments');
      if (enrollmentCount) {
        const progress = courses.map(course => courseApi.progress(course));
        enrollmentCount.textContent = courses.length;
        document.querySelector('#dashboardActive').textContent =
          progress.filter((item, index) => courses[index].active && item.percent < 100 &&
            (item.completed > 0 || courses[index].lastViewedLessonId)).length + ' in progress';
        const welcomeCopy = document.querySelector('.welcome-panel .welcome-copy > p');
        if (welcomeCopy) welcomeCopy.textContent = inProgress
          ? 'Continue your next lesson and keep track of your learning.'
          : completedCourse ? 'Review your completed courses or explore something new.'
          : 'Explore the catalogue and choose your first course.';
        document.querySelector('#dashboardLessons').textContent = progress.reduce((total, item) => total + item.completed, 0);
      }
    }
  }).catch(() => {
    list.querySelector('.course-card-placeholder')?.remove();
    status.textContent = 'Courses could not be loaded. ';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-outline btn-sm';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => mountCourseLists());
    status.append(retry);
  });
}
document.addEventListener('DOMContentLoaded', mountCourseLists);
document.addEventListener('student:dashboard-updated', mountCourseLists);
