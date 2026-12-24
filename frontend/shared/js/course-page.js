const slug = new URLSearchParams(location.search).get('course');
const studentPreview = new URLSearchParams(location.search).get('adminPreview') === '1';
const details = courseDetails.get(slug);
const isPython = slug === 'python-for-beginners';

function renderCourseInformation(authored, editing = false, adminView = false) {
  if (!isPython && !details && !authored) return;
  if (!authored && (isPython || details)) {
    const defaults = defaultCourseInformation(slug);
    authored = { ...defaults, access: defaults.price > 0 ? 'paid' : defaults.price === 0 ? 'free' : '', enrollment: 'open' };
  }
  document.title = (authored?.title || details?.title || (isPython ? 'Python for Beginners' : 'Untitled course')) + ' | AOTMS';
  const existingPortal = !adminView && document.querySelector('#studentShell #courseFallback');
  if (!existingPortal) document.body.classList.remove('dashboard-body');
  const shell = document.querySelector('#courseShell').content.cloneNode(true);
  if (adminView) shell.querySelector('[data-student-navigation]').remove();
  else PortalNavigation.mount(shell);
  const page = document.querySelector('#pythonCourse').content.cloneNode(true);
  if (!adminView && Number.isInteger(authored?.learnerCount)) {
    const number = new Intl.NumberFormat();
    const summary = courseNode('section', '', 'course-audience-summary');
    summary.setAttribute('aria-label', 'Course ratings and enrollment');
    const ratings = courseNode('div', '', 'course-rating-summary');
    const rating = Number(authored.averageRating);
    ratings.append(courseNode('strong', authored.reviewCount ? rating.toFixed(1) : '—'));
    if (authored.reviewCount) {
      const stars = courseNode('span', '★★★★★', 'course-rating-stars');
      stars.style.setProperty('--rating-fill', rating / 5 * 100 + '%');
      stars.setAttribute('aria-hidden', 'true');
      ratings.append(stars);
    }
    ratings.append(courseNode('span', number.format(authored.reviewCount) + (authored.reviewCount === 1 ? ' review' : ' reviews')));
    const learners = courseNode('div', '', 'course-learner-summary');
    learners.append(courseNode('strong', number.format(authored.learnerCount)),
      courseNode('span', authored.learnerCount === 1 ? 'Learner enrolled' : 'Learners enrolled'));
    summary.append(ratings, learners);
    const intro = page.querySelector('.python-intro');
    const container = courseNode('div', '', 'course-intro-with-summary');
    intro.replaceWith(container);
    container.append(intro, summary);
    if (authored.reviewCount) ratings.setAttribute('aria-label', rating.toFixed(1) + ' out of 5 from ' + authored.reviewCount + ' reviews');
  }
  page.querySelector('main').classList.add('python-video-course');
  page.querySelector('[data-shared-curriculum-link]').remove();
  page.querySelector('[data-course-compare]')?.parentElement.remove();
  page.querySelector('[data-shared-description-heading]').textContent = 'Description';
  if (details) {
    populateCourseDetails(page, details, slug);
  } else if (isPython) {
    populatePythonCurriculum(page);
  } else {

    page.querySelector('#pythonResources ul').replaceChildren();
    page.querySelector('.python-next').replaceChildren();
    page.querySelector('.python-topic-links').replaceChildren();
    for (const selector of ['#pythonVideo',
      '.python-stats', '#pythonRatings', '.python-video-trigger',
      '.python-jumps a[href="#pythonCurriculum"]', '.python-jumps a[href="#pythonResources"]']) {
      const element = page.querySelector(selector);
      element.remove();
    }
  }
  const informationSource = authored;
  if (authored) {
    authored = normalizeCourseInformation(authored);
    applyAuthoredCourseInformation(page, authored);
    renderCourseExtras(page, authored, editing, slug);
  }
  page.querySelectorAll('.python-next article').forEach(decorateCourseCard);
  const start = page.querySelector('#courseStart');
  // Only the editor has no pending entitlement check. Bind student actions once below.
  if (adminView) {
    configureCourseAccess(page, slug, authored?.price, authored?.enrollment, false, false, true);
    if (!details && !isPython && !authored?.curriculum?.length) start.hidden = true;
  } else {
    start.hidden = true;
    page.querySelector('#courseAccessPrice').hidden = true;
    page.querySelector('#pythonAccess').textContent = 'Checking course access…';
  }
  if (authored) renderCourseSectionSettings(page, authored, slug, isPython);
  if (authored && typeof enhanceInformationPage === "function") enhanceInformationPage(page, authored, adminView || studentPreview, informationSource);
  if (start.getAttribute('href') === '#pythonCurriculum' && page.querySelector('#pythonCurriculum')?.hidden) start.hidden = true;
  if (adminView) {
    const buy = page.querySelector('#courseBuy');
    buy.addEventListener('click', (event) => event.preventDefault(), true);
    buy.inert = true;
    start.addEventListener('click', (event) => event.preventDefault());
    page.querySelector('#courseShare').inert = true;
  } else {
    configureCourseShare(page, slug);
  }
  // FIX: QA-001 — inserting the fragment moves its children into the shell.
  shell.querySelector('[data-course-slot]').replaceWith(page);
  const root = shell.querySelector('.course-page');
  if (adminView) {
    for (const anchor of root.querySelectorAll('a[href^="#"]')) {
      anchor.href = new URL(anchor.getAttribute('href'), location.href);
    }
  }
  root.id = 'courseInformationPage';
  if (existingPortal) {
    root.querySelector('.site-header')?.remove();
    existingPortal.replaceWith(root);
  } else {
    (document.querySelector('#courseInformationPage') || document.querySelector('#courseFallback')).replaceWith(shell);
  }

  if (isPython) {
    document.querySelector('.python-next')?.replaceChildren();
    const video = document.querySelector('#pythonVideo');
    const player = video.querySelector('.python-player');
    const sample = authored?.curriculum?.flatMap(module => module.lessons).find(lesson => lesson.sample && lesson.video);
    const openPreview = () => {
      if (!sample && !adminView) return;
      const frame = document.createElement('iframe');
      frame.title = 'Harvard CS50 Python lecture on functions and variables';
      frame.src = (sample?.video || pythonPreviewVideo.embed) + '?autoplay=1';
      frame.allow = 'autoplay; encrypted-media; picture-in-picture';
      frame.allowFullscreen = true;
      player.replaceChildren(frame);
      video.showModal();
    };
    const previewModules = video.querySelector('[data-preview-modules]');
    video.querySelector('[data-preview-access]').textContent = 'This introduction is a preview of the course.';
    video.querySelector(':scope > a').href = pythonPreviewVideo.link;
    pythonLearningSections.forEach(([name, lessons], sectionIndex) => {
      const module = document.createElement('details');
      module.open = sectionIndex === 0;
      const summary = document.createElement('summary');
      summary.textContent = name;
      const list = document.createElement('ul');
      list.className = 'python-lesson-list';
      lessons.forEach(([title, , minutes], lessonIndex) => {
        const item = document.createElement('li');
        const lessonId = `${sectionIndex}-${lessonIndex}`;
        const duration = document.createElement('small');
        duration.textContent = `${minutes} min`;
        if (lessonId === pythonPreviewVideo.lessonId) {
          item.textContent = title + ' · Free preview ';
        } else {
          item.textContent = title + ' · 🔒 Locked ';
        }
        item.append(duration);
        list.append(item);
      });
      module.append(summary, list);
      previewModules.append(module);
    });
    for (const button of document.querySelectorAll('[data-python-video]')) {
      button.addEventListener('click', openPreview);
    }
    video.addEventListener('close', () => player.replaceChildren());
    if (!adminView && location.hash === '#intro-preview') openPreview();
  }

  const preview = document.querySelector('#pythonPreview');
  for (const button of document.querySelectorAll('[data-python-preview]')) {
    button.addEventListener('click', () => preview.showModal());
  }
  const modules = [...document.querySelectorAll('.python-modules details')];
  const toggle = document.querySelector('#pythonToggleModules');
  const syncToggle = () => {
    toggle.textContent = modules.every((module) => module.open) ? 'Collapse all' : 'Expand all';
  };
  toggle?.addEventListener('click', () => {
    const expand = modules.some((module) => !module.open);
    modules.forEach((module) => { module.open = expand; });
    syncToggle();
  });
  modules.forEach((module) => module.addEventListener('toggle', syncToggle));
  return root;
}

const publicCourse = !studentPreview && !document.body.hasAttribute('data-admin-course-editor') && slug
  ? courseApi.publicCourses('courses/' + encodeURIComponent(slug)).then(course => ({ course }), error => ({ error }))
  : null;

document.addEventListener('DOMContentLoaded', async () => {
  const admin = document.body.hasAttribute('data-admin-course-editor');
  if (studentPreview && !admin) {
    try {
      const record = await courseApi.request('admin/courses/' + encodeURIComponent(slug), {signedIn: true});
      const draft = record.draft;
      const root = renderCourseInformation(draft);
      mountCataloguePortal(root.querySelector('#view'), 'Student view');
      configureCourseAccess(root, slug, draft.price, draft.enrollment, true, false, true);
      const start = root.querySelector('#courseStart');
      if (draft.price > 0 && draft.enrollment === 'open') {
        start.hidden = false;
        start.textContent = 'Buy course';
      }
      start.removeAttribute('href');
      start.setAttribute('aria-disabled', 'true');
      start.title = 'Purchase and enrollment are disabled in student preview.';
      root.querySelector('#courseBuy').inert = true;
      root.querySelector('#courseShare').inert = true;
      const notice = courseNode('p', 'Student preview · Saved draft · Purchases and enrollments are disabled.');
      notice.setAttribute('role', 'status');
      const classroom = courseNode('a', 'Preview classroom ↗', 'btn btn-primary');
      classroom.href = 'learning.html?course=' + encodeURIComponent(slug) + '&adminPreview=1';
      notice.append(document.createTextNode(' '), classroom);
      root.querySelector('#view').prepend(notice);
    } catch (error) {
      document.querySelector('#courseTitle').textContent = 'Student preview unavailable';
      document.querySelector('#courseStatus').textContent = error.status === 403 || error.status === 401 ?
        'Administrator access is required.' : 'Could not load the saved course.';
    }
    return;
  }
  if (admin) {
    try {
      await courseAuthoring.load(slug);
      if (startCourseInlineEditor(slug, renderCourseInformation)) {
        document.dispatchEvent(new Event('admin:editor-mounted'));
        return;
      }
    } catch (error) {
      document.querySelector('#courseStatus').textContent = error.message;
      return;
    }
    const shell = document.createElement('div');
    shell.className = 'admin-shell';
    const fallback = document.querySelector('#courseFallback');
    fallback.querySelector('a').href = PortalNavigation.adminUrl('courses');
    fallback.querySelector('a').textContent = 'Back to admin courses';
    fallback.querySelector('#courseTitle').textContent = 'Open a course to edit';
    fallback.querySelector('#courseStatus').textContent = 'Choose Edit beside a course in the admin catalogue.';
    fallback.before(shell);
    const main = document.createElement('div');
    main.className = 'admin-main';
    main.append(PortalNavigation.createAdminTopbar('Edit course'), fallback);
    shell.append(PortalNavigation.createAdminSidebar('courses'), main);
    document.body.classList.add('admin-body');
    document.dispatchEvent(new Event('admin:editor-mounted'));
  } else {
    try {
      const sessionRequest = courseApi.session().catch(() => null);
      const access = sessionRequest.then(async (session) => {
        if (!session) return { signedIn: false, enrolled: false };
        const courses = await courseApi.request('me/courses', { signedIn: true });
        return { signedIn: true, enrolled: courses.some(course => course.id === slug && course.active) };
      }).catch(() => ({ failed: true }));
      const [{ course, error }, session] = await Promise.all([
        publicCourse || { error: { status: 404 } }, sessionRequest
      ]);
      if (error) throw error;
      const root = renderCourseInformation(course);
      if (session) {
        try {
          const name = session.user.email?.split('@')[0].replace(/[._+-]+/g, ' ')
            .replace(/\b\w/g, letter => letter.toUpperCase());
          if (name) sessionStorage.setItem('aotmsStudentName', name);
        } catch { /* The session can still be used without browser storage. */ }
        mountCataloguePortal(root.querySelector('#view'), 'Course details');
      }
      const state = await access;
      if (state.failed) {
        root.querySelector('#pythonAccess').textContent = 'Could not check enrollment. Refresh to try again.';
        return;
      }
      const portal = window.studentPortalContext ? await window.studentPortalContext.catch(() => null) : null;
      configureCourseAccess(root, slug, course.price, course.enrollment, state.signedIn, state.enrolled, Boolean(portal?.preview));
      if (portal?.preview) {
        const start = root.querySelector('#courseStart');
        start.hidden = false;
        start.textContent = course.price > 0 ? 'Buy course' : 'Enroll for free';
        start.removeAttribute('href');
        start.setAttribute('aria-disabled', 'true');
        start.title = 'Purchases and enrollment are disabled in administrator preview.';
      }
      loadInformationReviews(root, course, portal?.preview ? { ...state, signedIn: false } : state);
      const previewStatus = root.querySelector('[data-preview-access]');
      if (state.enrolled && previewStatus) previewStatus.textContent = 'Continue learning from your course outline.';
    } catch (error) {
      const status = document.querySelector('#courseStatus');
      if (status) {
        document.querySelector('#courseFallback .course-detail-placeholder')?.remove();
        document.querySelector('#courseTitle').textContent = error.status === 404 ? 'Course unavailable' : 'Could not load course';
        status.textContent = error.status === 404 ? 'Browse courses to find a published course.' : 'Try again in a moment.';
      }
    }
  }
});
