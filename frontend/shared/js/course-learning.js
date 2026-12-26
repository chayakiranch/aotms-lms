/* [NEW] One learning-page template for students and inline admin authoring. */
function courseLearningModules(id, version) {
  if (version.curriculum !== null && version.curriculum !== undefined) return normalizeCourseCurriculum(version.curriculum);
  const details = courseDetails.get(id);
  const source = id === 'python-for-beginners' ? pythonLearningSections : (details?.modules || []).map(([title, ...items]) => [title, items.map((name) => [name, 'article', 0])]);
  return normalizeCourseCurriculum(source.map(([title, lessons], mi) => ({
    id: 'builtin-module-' + mi, title, lessons: lessons.map(([name, type, minutes], li) => {
      const key = mi + '-' + li;
      const article = typeof pythonLessonArticles !== 'undefined' && id === 'python-for-beginners' ? pythonLessonArticles[key] : null;
      const quiz = typeof pythonLessonQuizzes !== 'undefined' && id === 'python-for-beginners' ? pythonLessonQuizzes[key] : null;
      return { id: 'builtin-lesson-' + key, title: name, minutes: minutes || 0, type: quiz ? 'quiz' : type === 'video' ? 'video' : 'article',
        text: article ? article.map(([h,p]) => h + '\n' + p).join('\n\n') : mi === 0 && li === 0 ? details?.preview?.intro || '' : '',
        sample: mi === 0 && li === 0,
        video: id === 'python-for-beginners' && mi === 0 && li === 0 ? pythonPreviewVideo.embed : '',
        assessment: quiz ? { questions: quiz.map(([text, choices, correct]) => ({ text, choices, correct })), count: 0 } : undefined };
    })
  })));
}

/* Render the course information using the same saved fields as the course page. */
function renderClassroomOverview(host, version, modules, progress, metadata = {}) {
  host.className = 'classroom-overview';
  const lessons = modules.flatMap(module => module.lessons);
  const header = courseNode('header', '', 'classroom-overview-heading');
  // FIX: CLASSROOM-OVERVIEW — give the course title and summary distinct hierarchy.
  header.append(courseNode('h2', version.title || 'Course overview'));
  if (version.intro && version.intro.trim() !== version.title?.trim()) {
    header.append(courseNode('p', version.intro, 'classroom-overview-summary'));
  }
  host.append(header);
  const metrics = courseNode('div', '', 'classroom-overview-metrics');
  host.append(metrics);
  const metric = (value, label, kind = '') => {
    const item = courseNode('div', '', 'classroom-overview-metric ' + kind);
    item.append(courseNode('strong', value), courseNode('span', label));
    metrics.append(item);
  };
  const minutes = lessons.reduce((sum, lesson) => sum + (Number(lesson.minutes) || 0), 0);
  const duration = minutes >= 60 ? (minutes / 60).toLocaleString(undefined, { maximumFractionDigits: 1 }) + (minutes === 60 ? ' hour' : ' hours') : minutes + ' min';
  const fillMetrics = stats => {
    metrics.replaceChildren();
    if (Number(stats?.reviewCount) > 0 && stats.averageRating != null)
      metric(Number(stats.averageRating).toFixed(1) + ' ★', Number(stats.reviewCount).toLocaleString() + ' ratings', 'is-rating');
    else if (stats?.reviewCount === 0) metric('Not yet rated', 'Ratings', 'is-rating');
    if (stats?.learnerCount != null) metric(Number(stats.learnerCount).toLocaleString(), 'Students');
    if (minutes) metric(duration, 'Total duration');
    metrics.hidden = !metrics.childElementCount;
    if (stats?.learnerCount != null) {
      studentValue.textContent = Number(stats.learnerCount).toLocaleString();
      studentRow.hidden = false;
    }
  };
  const expanded = courseNode('div', '', 'classroom-overview-expanded');
  expanded.id = 'classroomOverviewDetails' + (renderClassroomOverview.counter = (renderClassroomOverview.counter || 0) + 1);
  expanded.hidden = true;
  const meta = courseNode('div', '', 'classroom-overview-meta');
  if (metadata.publishedAt) {
    const date = new Date(metadata.publishedAt);
    if (!Number.isNaN(date.valueOf())) meta.append(courseNode('p', '◷  Last updated ' +
      date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })));
  }
  if (version.language) {
    let language = version.language;
    try {
      if (/^[a-z]{2}(-[a-z]{2})?$/i.test(language)) language = new Intl.DisplayNames(['en'], { type: 'language' }).of(language) || language;
    } catch {}
    meta.append(courseNode('p', '◎  ' + language));
  }
  host.append(meta);
  const numbers = courseNode('section', '', 'classroom-overview-row');
  numbers.append(courseNode('h3', 'By the numbers'));
  const values = courseNode('div', '', 'classroom-overview-numbers');
  const row = (label, value) => {
    const line = courseNode('p');
    line.append(courseNode('span', label + ': '), courseNode('strong', String(value)));
    values.append(line); return line;
  };
  if (version.level) row('Skill level', version.level);
  const studentRow = row('Students', ''); studentRow.hidden = true;
  const studentValue = studentRow.querySelector('strong');
  if (version.language) row('Language', version.language);
  row('Lessons', lessons.length);
  row('Sections', modules.length);
  if (minutes) row('Duration', duration);
  if (lessons.some(lesson => lesson.captions)) row('Captions', 'Available');
  numbers.append(values); host.append(numbers);
  fillMetrics(metadata);
  if (metadata.loadStats) {
    metadata.loadStats().then(stats => fillMetrics(stats)).catch(() => {});
  }
  const certificate = courseNode('section', '', 'classroom-overview-row');
  certificate.append(courseNode('h3', 'Certificate'));
  certificate.append(courseNode('p', version.completion?.certificate
    ? 'Earn a certificate by completing the required course lessons and assessments.'
    : 'This course does not issue a certificate.'));
  host.append(certificate, expanded);
  const hidden = new Set(version.hidden || []);
  const addSection = (title, content) => {
    const section = courseNode('section', '', 'classroom-overview-row');
    section.append(courseNode('h3', title), content); expanded.append(section);
  };
  if (!hidden.has('outcomes') && version.outcomes?.length) {
    const list = courseNode('ul');
    version.outcomes.forEach(value => list.append(courseNode('li', value)));
    addSection('What you’ll learn', list);
  }
  if (!hidden.has('description') && version.description?.trim()) {
    const body = courseNode('div', '', 'classroom-overview-description');
    version.description.split(/\n\s*\n/).filter(Boolean).forEach(paragraph =>
      body.append(courseInlineText(courseNode('p'), paragraph)));
    addSection('About this course', body);
  }
  if (!hidden.has('instructor')) {
    const instructors = (version.lecturers || []).filter(item => item.name);
    if (!instructors.length && version.instructor) instructors.push({ name: version.instructor });
    if (instructors.length) {
      const body = courseNode('div');
      instructors.forEach(item => {
        body.append(courseNode('strong', item.name));
        if (item.title || item.department) body.append(courseNode('p', [item.title, item.department].filter(Boolean).join(' · ')));
        if (item.bio) body.append(courseNode('p', item.bio));
      });
      addSection(instructors.length > 1 ? 'Instructors' : 'Instructor', body);
    }
  }
  const toggle = courseNode('button', 'More', 'classroom-overview-toggle disclosure-link');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', expanded.id);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.addEventListener('click', () => {
    const open = expanded.hidden;
    expanded.hidden = !open;
    toggle.textContent = open ? 'Less' : 'More';
    toggle.setAttribute('aria-expanded', String(open));
    if (!open && host.getBoundingClientRect().top < 80) {
      host.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
  });
  host.append(toggle);
}


function mountCourseLearning(root, id, version, options = {}) {
  root.courseLearning?.destroy();
  const modules = version.curriculum = courseLearningModules(id, version);
  const admin = Boolean(options.admin);
  const studentPreview = Boolean(options.studentPreview);
  const compactLayout = admin ? null : matchMedia('(max-width: 900px)');
  const defaultTab = () => compactLayout?.matches ? 'Course content' : 'Overview';
  let syncTabs;
  let refreshVideo;
  let outlineExpanded = false;
  let outlineCollapsed = false;
  let curriculumCollapse;
  const expandedModules = new Map();
  const onLayoutChange = () => {
    if (compactLayout.matches) tab = defaultTab();
    syncTabs?.();
  };
  let hidden = Boolean(options.hidden), active, disposed = false, stageCleanup = [], tab = defaultTab();
  const all = () => modules.flatMap((module) => module.lessons.map((lesson) => ({ module, lesson })));
  const trackProgress = !admin && options.trackProgress !== false;
  let progress = trackProgress ? courseAccess.progress(id) : {}, notes = '';
  if (trackProgress && options.cloudProgress) {
    const saved = progress;
    progress = Object.fromEntries(all().map(({lesson}) => [lesson.id, {
      videoTime: saved[lesson.id]?.videoTime, ...options.cloudProgress.lessons[lesson.id]
    }]));
    progress.lastLessonId = options.cloudProgress.lastLessonId || saved.lastLessonId;
  }
  const progressKey = courseAccess.progressKey(id);
  const saveProgress = () => {
    if (!trackProgress) return;
    try {
      if (!options.cloudProgress) {
        localStorage.setItem(progressKey, JSON.stringify(progress));
        return;
      }
      const saved = courseAccess.progress(id);
      for (const {lesson} of all()) {
        const videoTime = progress[lesson.id]?.videoTime;
        if (videoTime !== undefined) saved[lesson.id] = { ...saved[lesson.id], videoTime };
      }
      localStorage.setItem(progressKey, JSON.stringify(saved));
    } catch {
      status.textContent = 'Local playback position could not be saved.';
    }
  };
  let viewRequest = Promise.resolve();
  let savingCompletion = false;
  const rememberLesson = () => {
    if (!trackProgress || !active || (options.canAccess && !options.canAccess(active))) return;
    progress.lastLessonId = active.id;
    if (options.saveCloudProgress) {
      const lessonId = active.id;
      viewRequest = viewRequest.then(() => options.saveCloudProgress(lessonId)).catch(() => {
        status.textContent = 'Your place in the course could not be saved.';
      });
    } else saveProgress();
  };
  const page = courseNode('div', '', 'l-root' + (admin ? '' : ' classroom-workspace'));
  const bar = courseNode('header', '', 'l-nav v2-bar');
  const crumb = courseNode('div', '', 'v2-crumb');
  crumb.append(courseNode('span', 'Course learning'), courseNode('span', '›'), courseNode('b', version.title || 'Untitled course'));
  const progressLabel = courseNode('span', '', 'v2-prog');
  const info = Object.assign(courseNode('a', 'Course info', 'l-btn'), { href: 'course.html?course=' + encodeURIComponent(id) });
  if (studentPreview) info.href += '&adminPreview=1';
  if (admin) info.addEventListener('click', (e) => { e.preventDefault(); options.information?.(); });
  bar.append(crumb, progressLabel, info);
  const grid = courseNode('div', '', 'v2-grid');
  const outline = courseNode('aside', '', 'v2-cur');
  outline.setAttribute('aria-label', 'Course content');
  const outlineHead = courseNode('div', '', 'v2-cur-h');
  const list = courseNode('div', '', 'l-scroll');
  const center = courseNode('div', '', 'v2-center');
  const status = courseNode('p', '', 'course-learning-status');
  status.setAttribute('role', 'status');
  const outlineToggle = admin ? courseNode('button', 'Course content', 'course-editor-outline-toggle l-btn') : null;
  if (outlineToggle) {
    outlineToggle.type = 'button';
    outlineToggle.setAttribute('aria-expanded', 'false');
    outlineToggle.setAttribute('aria-controls', 'editor-course-outline');
    list.id = 'editor-course-outline';
    outlineToggle.addEventListener('click', () => setOutlineOpen(!outlineExpanded));
    outline.append(outlineToggle);
  }
  function setOutlineOpen(open) {
    outlineExpanded = open;
    outlineToggle?.setAttribute('aria-expanded', String(open));
  }
  outline.append(outlineHead, list);
  const settings = admin ? courseNode('aside', '', 'course-learning-settings') : null;
  if (settings) settings.setAttribute('aria-label', 'Lesson settings');
  grid.append(outline, center);
  if (settings) grid.append(settings);
  if (!admin) page.append(bar);
  page.append(status, grid);
  root.replaceChildren(page);
  root.classList.add('l-content');
  const choose = (lesson, focus = false) => {
    if (page.querySelector('course-assessment-player[data-running]')) { status.textContent = 'Finish the current exam before changing lessons.'; return; }
    if (!admin) {
      status.textContent = '';
      const module = modules.find(item => item.lessons.includes(lesson));
      if (module) expandedModules.set(module, true);
    }
    active = lesson; tab = defaultTab(); render(); rememberLesson();
    if (focus) { center.querySelector('h2')?.focus(); }
  };
  const api = { modules, version, root, status, all, get selected() { return active; },
    select: choose, refresh: () => render(), refreshVideo: () => refreshVideo?.(),
    mergeImportedProgress: lessons => {
      if (!trackProgress || disposed || !lessons) return;
      for (const [key, value] of Object.entries(lessons)) {
        if (value.done && !progress[key]?.done) progress[key] = { ...progress[key], ...value };
      }
      syncCompletionUI();
    },
    changed: (repaint = false) => { options.update?.(structuredClone(modules)); refreshProblems(); if (repaint) render(); },
    hideControls: (value) => { hidden = value; render(); },
    openIssue: ({moduleIndex, lessonIndex}) => {
      hidden = false;
      active = modules[moduleIndex]?.lessons[lessonIndex ?? 0]; render();
      const group = list.children[moduleIndex]; if (group) group.open = true;
      if (lessonIndex === undefined) setOutlineOpen(true);
      const target = lessonIndex === undefined ? group?.querySelector('.course-learning-module-tools') : settings?.querySelector('.course-learning-edit-panel');
      if (target) { target.open = true; target.scrollIntoView({block:'center'}); target.querySelector('input,select,textarea')?.focus(); }
    },
    destroy() { disposed = true; compactLayout?.removeEventListener('change', onLayoutChange); stageCleanup.forEach((fn) => fn()); root.classList.remove('l-content'); }
  };
  root.courseLearning = api;
  compactLayout?.addEventListener('change', onLayoutChange);
  const button = (text, handler, cls = 'l-btn') => {
    const control = courseNode('button', text, cls);
    control.type = 'button';
    control.addEventListener('click', handler);
    return control;
  };
  if (!admin) {
    const reopen = button('›', () => setCurriculumVisible(true), 'l-btn classroom-curriculum-reopen');
    curriculumCollapse = button('‹', () => setCurriculumVisible(false), 'l-btn classroom-curriculum-collapse');
    outline.id = 'classroomOutline';
    for (const [control, label] of [[reopen, 'Open course content'], [curriculumCollapse, 'Collapse course content']]) {
      control.setAttribute('aria-label', label);
      control.setAttribute('title', label);
      control.setAttribute('aria-controls', outline.id);
    }
    grid.append(reopen);
    function setCurriculumVisible(visible) {
      if (compactLayout.matches) {
        if (page.querySelector('course-assessment-player[data-running]')) return;
        tab = visible ? 'Course content' : 'Overview';
        syncTabs?.();
        if (visible) outline.scrollIntoView({block: 'nearest'});
      } else {
        outlineCollapsed = !visible;
        updateWorkspace();
      }
      if (visible) curriculumCollapse.focus({preventScroll:true});
      else reopen.focus({preventScroll:true});
    }
    function updateWorkspace() {
      const visible = compactLayout.matches ? tab === 'Course content' : !outlineCollapsed;
      page.classList.toggle('classroom-outline-collapsed', !compactLayout.matches && outlineCollapsed);
      outline.hidden = !visible;
      reopen.hidden = visible;
      reopen.setAttribute('aria-expanded', String(visible));
      curriculumCollapse.setAttribute('aria-expanded', String(visible));
    }
    page.addEventListener('classroom-layout', updateWorkspace);
    updateWorkspace();
  }
  let updateProgressMenu;
  if (!admin && trackProgress) {
    const dialog = courseNode('dialog', '', 'course-progress-dialog');
    const heading = courseNode('h2', 'Your progress');
    heading.id = 'courseProgressHeading';
    dialog.setAttribute('aria-labelledby', heading.id);
    const summary = courseNode('p');
    const requirements = courseNode('div');
    const close = button('×', () => dialog.close(), 'l-btn course-progress-close');
    close.setAttribute('aria-label', 'Close progress');
    dialog.append(heading, close, summary, requirements);
    page.append(dialog);
    const open = button('Your progress', () => {
      if (page.querySelector('course-assessment-player[data-running]')) {
        status.textContent = 'Finish the current exam before opening your progress.';
        return;
      }
      requirements.replaceChildren();
      let required = 0, completed = 0;
      const certificateEnabled = version.completion?.certificate === true;
      const fallback = modules.flatMap(module => module.lessons.map(lesson => ({
        id: lesson.id,
        passRequired: lesson.type === 'quiz' ? version.completion?.quizzes !== false :
          lesson.type === 'exam' ? version.completion?.exam !== false :
          lesson.type === 'code' && Boolean(lesson.code?.sampleTests?.length || lesson.code?.expected) && version.completion?.code !== false
      })));
      const configured = new Map((certificateEnabled ? (options.certificateRequirements || []) :
        (options.courseCompletionRequirements?.length ? options.courseCompletionRequirements : fallback)).map(item => [item.id, item]));
      for (const module of modules) {
        const list = courseNode('ul');
        for (const lesson of module.lessons) {
          if (!configured.has(lesson.id)) continue;
          const needsPass = configured.get(lesson.id).passRequired;
          const done = Boolean(progress[lesson.id]?.done && (!needsPass || progress[lesson.id]?.passed));
          required++;
          completed += Number(done);
          const row = courseNode('li');
          const requirement = courseNode('span', lesson.title);
          const result = courseNode('strong', done ? (needsPass ? 'Passed' : 'Completed') :
            needsPass ? 'Pass required' : 'To complete');
          if (done) result.dataset.complete = '';
          row.append(requirement, result);
          list.append(row);
        }
        if (list.childElementCount) requirements.append(courseNode('h3', module.title), list);
      }
      summary.textContent = version.completion?.certificate
        ? completed + ' of ' + required + ' certificate requirements complete.'
        : completed + ' of ' + required + ' course lessons complete. No certificate is issued for this course.';
      if (version.completion?.certificate && required > 0 && completed === required) {
        requirements.append(Object.assign(courseNode('a', 'Open My Certificates'), { href: 'certificates.html' }));
      }
      dialog.showModal();
    });
    open.textContent = 'View detailed progress';
    open.setAttribute('aria-haspopup', 'dialog');
    const menu = courseNode('details', '', 'classroom-progress-menu');
    const trigger = courseNode('summary', '', 'l-btn');
    const ring = courseNode('span', '', 'classroom-progress-ring');
    ring.setAttribute('aria-hidden', 'true');
    ring.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h8v6a4 4 0 0 1-8 0V3Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v5m-4 3h8m-6-3h4"/></svg>';
    trigger.append(ring, courseNode('span', 'Your progress'));
    const panel = courseNode('div', '', 'classroom-progress-panel');
    const count = courseNode('strong');
    const meter = courseNode('progress');
    meter.max = 100;
    meter.setAttribute('aria-label', 'Lesson completion');
    const message = courseNode('p', version.completion?.certificate
      ? 'Complete the required lessons and assessments to earn your certificate.'
      : 'Track your lesson completion here.');
    panel.append(count, meter, message, open);
    menu.append(trigger, panel);
    info.before(menu);
    progressLabel.hidden = true;
    const updateMenu = () => {
      const entries = all();
      const completed = entries.filter(({lesson}) => progress[lesson.id]?.done).length;
      count.textContent = completed + ' of ' + entries.length + ' lessons complete';
      meter.value = entries.length ? Math.round(completed / entries.length * 100) : 0;
      ring.style.setProperty('--progress', meter.value + '%');
      trigger.setAttribute('aria-label', 'Your progress, ' + meter.value + '% complete');
    };
    updateProgressMenu = updateMenu;
    menu.addEventListener('toggle', updateMenu);
    updateMenu();
    menu.addEventListener('focusout', event => {
      if (!menu.contains(event.relatedTarget)) menu.open = false;
    });
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.open) {
        menu.open = false;
        trigger.focus();
      }
    });
    open.addEventListener('click', () => { if (dialog.open) menu.open = false; });
    dialog.addEventListener('close', () => trigger.focus());
  }
  function refreshProblems() {
    const problems = courseCurriculumIssues(normalizeCourseCurriculum(modules), false);
    for (const badge of list.querySelectorAll('[data-problems]')) {
      const [mi, li] = badge.dataset.problems.split(':').map(Number);
      const items = problems.filter((p) => p.moduleIndex === mi && p.lessonIndex === li);
      badge.textContent = items.map((p) => p.message.slice(p.message.indexOf(': ') + 2)).join(' · ');
      badge.hidden = !items.length;
    }
  }
  let videoCompletionPercent = Number(options.videoCompletionPercent) || 90;
  if (trackProgress && !options.videoCompletionPercent) {
    fetch('/api/v1/platform/settings').then((r) => (r.ok ? r.json() : null)).then((cfg) => {
      if (cfg && Number(cfg.videoCompletionPercent) >= 50) videoCompletionPercent = Number(cfg.videoCompletionPercent);
    }).catch(() => {});
  }
  async function complete(lesson, control) {
    const key = lesson.id;
    if (!control && active === lesson) control = center.querySelector('.classroom-lesson-navigation .l-pbtn');
    if (['quiz','exam'].includes(lesson.type) && version.completion?.[lesson.type === 'quiz' ? 'quizzes' : 'exam'] !== false && !progress[key]?.passed) {
      status.textContent = 'Pass this ' + courseLessonTypes[lesson.type].toLowerCase() + ' before marking it complete.'; return;
    }
    if (lesson.type === 'code' && (lesson.code?.sampleTests?.length || lesson.code?.expected) && version.completion?.code !== false && !progress[key]?.passed) {
      status.textContent = 'Pass this coding exercise before marking it complete.'; return;
    }
    if (trackProgress && !progress[key]?.done && lesson.type === 'video') {
      const vid = active === lesson ? center.querySelector('video') : null;
      if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
        const watched = Math.max(progress[key]?.maxWatched || 0, vid.currentTime || 0);
        const pct = (watched / vid.duration) * 100;
        if (pct < videoCompletionPercent) {
          status.textContent = 'Watch at least ' + videoCompletionPercent + '% of this video before marking it complete.';
          return;
        }
      }
    }
    if (savingCompletion) return;
    const done = !progress[key]?.done;
    if (trackProgress && options.saveCloudProgress) {
      savingCompletion = true;
      status.textContent = '';
      control?.setAttribute('aria-busy', 'true');
      if (control) control.disabled = true;
      try {
        await options.saveCloudProgress(key, done);
      } catch (error) {
        status.textContent = error.message || 'Progress could not be saved. Try again.';
        return;
      } finally {
        savingCompletion = false;
        control?.removeAttribute('aria-busy');
        if (control) control.disabled = false;
      }
    }
    progress[key] = {...progress[key], done};
    if (!options.cloudProgress) saveProgress();
    syncCompletionUI();
    status.textContent = '';
  }
  function syncCompletionUI() {
    updateProgressMenu?.();
    const entries = all();
    const completed = entries.filter(({lesson}) => progress[lesson.id]?.done).length;
    progressLabel.textContent = completed + ' of ' + entries.length + ' lessons completed';
    list.querySelectorAll('.l-chk[data-lesson-id]').forEach(chk => {
      const done = Boolean(progress[chk.dataset.lessonId]?.done);
      chk.textContent = done ? '✓' : '';
      chk.classList.toggle('on', done);
      chk.setAttribute('aria-pressed', String(done));
    });
    const moduleNodes = [...list.querySelectorAll('details')];
    modules.forEach((mod, mi) => {
      const badge = moduleNodes[mi]?.querySelector('.classroom-module-progress');
      if (badge) {
        const count = mod.lessons.filter(item => progress[item.id]?.done).length;
        badge.textContent = count + '/' + mod.lessons.length + ' completed';
      }
    });
    const completeBtn = center.querySelector('.classroom-lesson-navigation .l-pbtn');
    if (completeBtn && active) completeBtn.textContent = progress[active.id]?.done ? '✓ Completed' : 'Mark complete';
  }
  function render() {
    if (disposed) return;
    /* [NEW] Do not replace a running exam when tabs or editing controls change. */
    if (page.querySelector('course-assessment-player[data-running]')) { status.textContent='Finish the current exam before changing the page.'; return; }
    stageCleanup.forEach((fn) => fn()); stageCleanup = [];
    settings?.replaceChildren();
    refreshVideo = undefined;
    const entries = all();
    if (!entries.some(({lesson}) => lesson === active)) active = entries[0]?.lesson;
    const completed = entries.filter(({lesson}) => progress[lesson.id]?.done).length;
    progressLabel.textContent = completed + ' of ' + entries.length + ' lessons completed';
    const outlineTitle = courseNode('h3', 'Course content');
    outlineHead.replaceChildren(outlineTitle);
    if (!admin) {
      const heading = courseNode('div', '', 'classroom-curriculum-heading');
      heading.append(outlineTitle, curriculumCollapse);
      outlineHead.prepend(heading);
    }
    if (admin && !hidden) options.outlineTools?.(outlineHead, api);
    list.replaceChildren();
    modules.forEach((module, mi) => {
      const group = courseNode('details');
      group.open = admin ? module.lessons.includes(active) : expandedModules.get(module) ?? module.lessons.includes(active);
      if (!admin) group.addEventListener('toggle', () => {
        expandedModules.set(module, group.open);
      });
      const heading = courseNode('summary', '', 'l-head');
      const label = courseNode('div'); label.append(courseNode('b', module.title || 'Untitled module'), courseNode('small', module.lessons.length + ' lessons · ' + module.lessons.reduce((s,l) => s + (Number(l.minutes) || 0), 0) + ' min'));
      if (!admin) {
        const count = module.lessons.filter(item => progress[item.id]?.done).length;
        label.append(courseNode('small', count + '/' + module.lessons.length + ' completed', 'classroom-module-progress'));
      }
      heading.append(label); group.append(heading);
      if (admin && !hidden) options.moduleTools?.(group, heading, module, mi, api);
      module.lessons.forEach((lesson, li) => {
        const row = courseNode('div', '', 'l-les' + (lesson === active ? ' act' : ''));
        const pick = button(lesson.title || 'Untitled lesson', () => choose(lesson, true), 'pk');
        if (lesson.privateVideoId && !options.videoSessionReady && (admin || studentPreview || !options.canAccess || options.canAccess(lesson))) {
          const warm = () => { videoTicket(lesson).catch(() => {}); };
          pick.addEventListener('pointerenter', warm, { once: true });
          pick.addEventListener('focus', warm, { once: true });
        }
        pick.append(courseNode('small', courseLessonTypes[lesson.type] + (lesson.minutes ? ' · ' + lesson.minutes + ' min' : '')));
        if (lesson === active) pick.setAttribute('aria-current', 'step');
        if (!admin) {
          const check = button(progress[lesson.id]?.done ? '✓' : '', event => complete(lesson, event.currentTarget), 'l-chk' + (progress[lesson.id]?.done ? ' on' : ''));
          check.dataset.lessonId = lesson.id;
          check.setAttribute('aria-label', 'Mark ' + (lesson.title || 'lesson') + ' complete');
          check.setAttribute('aria-pressed', String(Boolean(progress[lesson.id]?.done)));
          check.disabled = options.canAccess && !options.canAccess(lesson);
          row.append(check);
        }
        row.append(pick);
        if (admin && !hidden) {
          options.lessonRowTools?.(row, module, lesson, api);
          const badge = courseNode('small', '', 'course-lesson-problems'); badge.dataset.problems = mi + ':' + li; row.append(badge);
        }
        group.append(row);
      });
      if (admin && !hidden) options.addLessonTools?.(group, module, api);
      list.append(group);
    });
    refreshProblems();
    syncTabs = undefined;
    grid.prepend(outline);
    outline.hidden = false;
    center.replaceChildren();
    if (!active) { center.append(courseNode('h2', 'Your learning page'), courseNode('p', admin ? 'Add a module, then choose a lesson type to get started.' : 'No lessons are available yet.')); return; }
    const lesson = active;
    const locked = !admin && options.canAccess && !options.canAccess(lesson);
    if (locked) {
      center.append(courseNode('h2', lesson.title), courseNode('p', options.lockReason || 'Enroll in this course to access this lesson.'), Object.assign(courseNode('a', 'View course information', 'l-btn'), { href: info.href })); return;
    }
    const media = courseNode('div', '', 'v2-vcard course-learning-media');
    const action = courseNode('div', '', 'v2-act');
    const titleWrap = courseNode('div', '', 'tt');
    const title = courseNode('h2', lesson.title || 'Untitled lesson'); title.tabIndex = -1;
    titleWrap.append(courseNode('small', admin ? 'Current lesson' : (courseLessonTypes[lesson.type] || 'Lesson') + ' · Lesson ' + (entries.findIndex(item => item.lesson === lesson) + 1) + ' of ' + entries.length), title); action.append(titleWrap);
    const index = entries.findIndex((e) => e.lesson === lesson);
    const navigation = admin ? action : courseNode('div', '', 'classroom-lesson-navigation');
    if (!admin) action.append(navigation);
    for (const [text, offset] of [['Previous',-1],['Next',1]]) {
      const move = button(text, () => choose(entries[index + offset].lesson, true)); move.disabled = !entries[index + offset]; navigation.append(move);
    }
    if (!admin) {
      navigation.append(button(progress[lesson.id]?.done ? '✓ Completed' : 'Mark complete', event => complete(lesson, event.currentTarget), 'l-pbtn'));
    }
    center.append(media, action);
    const tabs = courseNode('div', '', 'v2-tabs'); tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label','Lesson information');
    const panel = courseNode('div', '', 'v2-panel'); panel.id = 'learningTabPanel'; panel.setAttribute('role','tabpanel');
    center.append(tabs, panel);
    const tabId = name => 'learningTab' + name.replace(/\s/g, '');
    const tabCleanup = [];
    const clearTabResources = () => tabCleanup.splice(0).forEach(cleanup => cleanup());
    stageCleanup.push(clearTabResources);
    syncTabs = (focus = false) => {
      clearTabResources();
      const compact = Boolean(compactLayout?.matches);
      const hasResources = (lesson.resources || []).some(resource =>
        Boolean(resource.url?.trim() || resource.asset || resource.privateDocumentId));
      const tabNames = compact ? ['Overview', 'Course content', 'Notes'] : ['Overview', 'Notes'];
      if (hasResources) tabNames.splice(tabNames.indexOf('Notes'), 0, 'Resources');
      if (options.community) tabNames.push('Q&A', 'Announcements', 'Course Reviews', 'Learning Tools');
      const currentFocus = document.activeElement;
      const restoreFocus = focus || tabs.contains(currentFocus) ||
        (!compact && panel.contains(outline) && outline.contains(currentFocus));
      if (!tabNames.includes(tab)) tab = 'Overview';
      if (!compact || tab !== 'Course content') grid.prepend(outline);
      outline.hidden = compact && tab !== 'Course content';
      tabs.replaceChildren();
      panel.replaceChildren();
      for (const name of tabNames) {
        const selectTab = value => {
          if (value === tab || page.querySelector('course-assessment-player[data-running]')) return;
          const direction = Math.sign(tabNames.indexOf(value) - tabNames.indexOf(tab));
          tab = value;
          syncTabs(true);
          window.portalPolish?.slide(panel, direction);
        };
        const control = button(name, () => selectTab(name), 'v2-tab' + (tab === name ? ' on' : ''));
        control.id = tabId(name);
        control.setAttribute('role', 'tab');
        control.setAttribute('aria-selected', String(tab === name));
        control.setAttribute('aria-controls', panel.id);
        control.tabIndex = tab === name ? 0 : -1;
        control.addEventListener('keydown', event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const step = event.key === 'ArrowRight' ? 1 : -1;
          const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabNames.length - 1 :
            (tabNames.indexOf(tab) + step + tabNames.length) % tabNames.length;
          selectTab(tabNames[index]);
        });
        tabs.append(control);
      }
      panel.setAttribute('aria-labelledby', tabId(tab));
      if (tab === 'Course content') panel.append(outline);
      else renderTabContent();
      if (!admin) page.dispatchEvent(new Event('classroom-layout'));
      if (restoreFocus) tabs.querySelector('[aria-selected="true"]').focus();
    };
    function renderTabContent() {
      const article = courseNode('article', '', 'l-pane v2-sample v2-lesson-reading'); panel.append(article);
      if (tab === 'Overview') {
        article.replaceChildren();
        renderClassroomOverview(article, version, modules, progress, options.overviewMetadata);
      } else if (tab === 'Notes') {
        const key = progressKey + ':notes:' + lesson.id;
        const videoControl = lesson.type === 'video' ? {
          getTime: () => {
            const v = center.querySelector('video');
            return v && v.readyState >= 1 && Number.isFinite(v.currentTime) ? Math.floor(v.currentTime) : null;
          },
          seekTo: sec => {
            const v = center.querySelector('video');
            if (v && Number.isFinite(sec)) { v.currentTime = sec; v.play?.().catch(() => {}); }
          }
        } : null;
        const openVideo = (lessonId, seconds = null) => {
          const target = all().find(item => item.lesson.id === lessonId && item.lesson.type === 'video')?.lesson;
          if (!target) return;
          if (active !== target) choose(target, true);
          if (active !== target) return;
          tab = 'Notes'; syncTabs?.();
          if (!Number.isFinite(seconds)) return;
          const seek = video => {
            const position = Number.isFinite(video.duration) ? Math.min(seconds, Math.max(0, video.duration - 0.1)) : seconds;
            video.currentTime = position;
          };
          const video = center.querySelector('video');
          if (video?.readyState >= 1) { seek(video); return; }
          const onMetadata = event => {
            if (active === target && event.target instanceof HTMLVideoElement) {
              const video = event.target;
              queueMicrotask(() => { if (active === target && video.isConnected) seek(video); });
              center.removeEventListener('loadedmetadata', onMetadata, true);
            }
          };
          center.addEventListener('loadedmetadata', onMetadata, true);
          stageCleanup.push(() => center.removeEventListener('loadedmetadata', onMetadata, true));
        };
        if (trackProgress && options.notes) {
          options.notes(article, lesson.id, key, videoControl, { isVideo: lesson.type === 'video', openVideo });
          return;
        }
        if (!videoControl) {
          const disabled = courseNode('button', 'Create note', 'btn btn-outline note-unavailable'); disabled.type = 'button'; disabled.disabled = true; article.append(courseNode('h2', 'Your notes'), disabled); return;
        }
        try { notes = admin || studentPreview ? '' : localStorage.getItem(key) || ''; } catch { notes = ''; }
        const label = courseNode('label', 'Personal learning notes'); const input = courseNode('textarea'); input.value = notes; input.rows = 8;
        const noteStatus = courseNode('small'); noteStatus.setAttribute('role','status');
        input.addEventListener('input', () => { if (admin || studentPreview) { noteStatus.textContent='Practice notes are not saved in the course.'; return; } try { localStorage.setItem(key,input.value); noteStatus.textContent='Notes saved.'; } catch { noteStatus.textContent='Could not save notes.'; } });
        label.append(input); article.append(label,noteStatus);
      } else if (tab === 'Resources') {
        renderDocuments(article, lesson, tabCleanup);
      } else {
        options.community?.(article, tab, '', lesson.id);
        if (tab === 'Learning Tools' && !admin && !studentPreview) {
          const accountId = options.userId || courseAccess.user();
          const bookmarkKey = accountId && accountId !== 'guest' ? 'aotms-bookmarks:' + accountId + ':' + id : '';
          let savedIds = [];
          if (bookmarkKey) { try { savedIds = JSON.parse(localStorage.getItem(bookmarkKey)) || []; } catch { savedIds = []; } }
          const bmSection = courseNode('section', '', 'classroom-bookmarks-section');
          bmSection.append(courseNode('h3', 'Bookmarked lessons'));
          const matched = entries.filter(({ lesson: item }) => savedIds.includes(item.id));
          if (!matched.length) {
            bmSection.append(courseNode('p', 'No bookmarked lessons yet.'));
          } else {
            const bmList = courseNode('ul', '', 'lesson-community-links');
            matched.forEach(({ lesson: item }) => {
              const li = courseNode('li');
              const jump = button(item.title || 'Untitled lesson', () => choose(item, true), 'l-link');
              li.append(jump);
              bmList.append(li);
            });
            bmSection.append(bmList);
          }
          article.append(bmSection);
        }
      }
    }
    syncTabs();
    // [CHANGED] Show lesson activities directly, above the supplementary tabs.
    const lessonBody = courseNode('article', '', 'l-pane v2-sample v2-lesson-reading');
    if (!admin && ['article', 'quiz', 'exam'].includes(lesson.type) &&
        !courseLessonContentOrder(lesson).some(type => ['video', 'pdf', 'code'].includes(type))) {
      lessonBody.classList.add('classroom-lesson-frame');
      lessonBody.tabIndex = 0;
      lessonBody.setAttribute('aria-label', (lesson.title || 'Lesson') + ' content');
    }
    for (const type of courseLessonContentOrder(lesson)) {
      if (type === 'article') {
        if (admin) {
          lessonBody.append(courseInlineText(courseNode('p', '', 'course-learning-reading'), lesson.text || ''));
          renderCourseBlocks(lessonBody, lesson.blocks || []);
        } else {
          const reading = courseNode('section', '', 'classroom-reading');
          const text = String(lesson.text || '');
          const blocks = lesson.blocks || [];
          for (const [index, part] of text.split(/```/).entries()) {
            if (index % 2) {
              const code = part.replace(/^[a-zA-Z0-9_+-]+\r?\n/, '').trim();
              const pre = courseNode('pre'); pre.append(courseNode('code', code)); reading.append(pre);
            } else {
              for (const paragraph of part.trim().split(/\n\s*\n/).filter(Boolean)) {
                const heading = paragraph.match(/^(#{1,4})\s+([^\n]+)$/);
                reading.append(courseInlineText(courseNode(heading ? 'h3' : 'p', '', 'course-learning-reading'), heading ? heading[2] : paragraph));
              }
            }
          }
          renderCourseBlocks(reading, blocks);
          if (!text.trim() && !blocks.length) reading.append(courseNode('p', 'This article has no content yet.'));
          if (lesson.type === 'video') {
            if (text.trim() || blocks.length) {
              const notes = courseNode('details', '', 'classroom-lesson-notes');
              notes.append(courseNode('summary', 'Lesson notes'), reading);
              lessonBody.replaceWith(notes);
              center.insertBefore(notes, tabs);
            }
          } else lessonBody.append(reading);
        }
      } // [CHANGED] Render the formatting authored in the panel.
      if (type === 'pdf') renderDocuments(lessonBody,lesson);
      if (type === 'code') {
        const hosted = Boolean(options.judge && trackProgress);
        const runner = document.createElement(hosted ? 'compiler-workspace' : 'course-code-player');
        runner.config = {
          ...lesson.code,
          userId: options.userId || (typeof courseAccess !== 'undefined' ? courseAccess.user() : ''),
          courseId: id,
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          lessonDescription: lesson.description,
          judgePath: hosted ? options.judge(lesson.id) : undefined,
          submissionPath: hosted ? 'courses/' + encodeURIComponent(id) + '/lessons/' + encodeURIComponent(lesson.id) + '/submission' : undefined
        };
        if (hosted) {
          runner.addEventListener('code-complete', () => {
            progress[lesson.id] = { ...progress[lesson.id], passed: true, done: true };
            if (!options.cloudProgress) saveProgress();
            status.textContent = 'Coding exercise passed. Your progress has been saved.';
            syncCompletionUI();
          });
        }
        lessonBody.append(runner);
      }
      if (type === 'quiz' || type === 'exam') {
        const player = document.createElement('course-assessment-player');
        if (admin || studentPreview) player.previewLesson = lesson;
        else {
          const mi = modules.findIndex(module => module.lessons.includes(lesson));
          player.lessonRecord = lesson;
          if (trackProgress && lesson.type === 'exam' && options.exam) {
            player.serverExam = (method, body) => options.exam(lesson.id, method, body);
          }
          if (options.practice && lesson.type === 'quiz') player.gradePractice = answers => options.practice(lesson.id, answers);
          player.setAttribute('data-lesson', id + ':' + mi + ':' + modules[mi].lessons.indexOf(lesson));
        }
        player.addEventListener('assessment-complete', (event) => {
          if (event.detail.passed && (lesson.type === 'quiz' || player.serverExam || !options.cloudProgress)) {
            progress[lesson.id] = { ...progress[lesson.id], passed: true, done: true };
            if (!options.cloudProgress) saveProgress();
            status.textContent = studentPreview ? 'Assessment passed in preview.' : 'Assessment passed. Your progress has been saved.';
          } else {
            status.textContent = 'Assessment finished. Review the result below.';
          }
          syncCompletionUI();
        });
        if (type === 'exam' && options.cloudProgress && (!player.serverExam || !lesson.assessment?.count)) {
          lessonBody.append(courseNode('p', player.serverExam ? 'This final exam is unavailable.' : 'Enroll and open the course to take the final exam.'));
        } else {
          lessonBody.append(player);
        }
      }
    }
    if (lessonBody.childNodes.length) center.insertBefore(lessonBody, tabs);
    if (courseLessonContentOrder(lesson).includes('video') && !admin) renderVideo(media, lesson);
    else if (courseLessonContentOrder(lesson).includes('video')) {
      let player;
      refreshVideo = () => {
        player?.remove();
        player = courseNode('div');
        media.replaceChildren(player);
        renderVideo(player, lesson);
      };
      refreshVideo();
    }
    else media.hidden = true;
    options.onLesson?.(lesson, center);
    if (!admin) center.insertBefore(action, tabs);
    if (admin && !hidden) options.lessonTools?.(center, lesson, modules.find((m)=>m.lessons.includes(lesson)), api, settings);
    if (entries.length && completed === entries.length) {
      const done = courseNode('section', '', 'l-pane'); done.append(courseNode('h2','Course completed'),courseNode('p','You have completed all required lessons and assessments.'));
      if (version.completion?.certificate && !admin && trackProgress) {
        done.append(Object.assign(courseNode('a', 'Open My Certificates'), { href: 'certificates.html' }));
      }
      center.append(done);
    }
  }
  // Warm only the authorization for a video the learner points to.
  // The selected player streams the media directly, using HTTP ranges.
  const videoTickets = new Map();
  let streamSdk;
  function loadStreamSdk() {
    if (window.Stream) return Promise.resolve(window.Stream);
    if (!streamSdk) streamSdk = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://embed.cloudflarestream.com/embed/sdk.latest.js';
      script.onload = () => window.Stream ? resolve(window.Stream) : reject(new Error('Player controls unavailable.'));
      script.onerror = () => { script.remove(); streamSdk = null; reject(new Error('Player controls unavailable.')); };
      document.head.append(script);
    });
    return streamSdk;
  }
  function videoTicket(lesson) {
    const path = admin || studentPreview
      ? 'private-video/preview/' + encodeURIComponent(lesson.privateVideoId)
      : 'private-video/courses/' + encodeURIComponent(id) + '/lessons/' + encodeURIComponent(lesson.id);
    const existing = videoTickets.get(path);
    if (existing && existing.until > Date.now()) return existing.promise;
    const entry = { until: Infinity };
    entry.promise = courseApi.request(path, { method: 'POST', signedIn: true }).then(access => {
      entry.until = Date.now() + 8000;
      return access;
    }).catch(error => {
      if (videoTickets.get(path) === entry) videoTickets.delete(path);
      throw error;
    });
    videoTickets.set(path, entry);
    return entry.promise;
  }
  async function renderVideo(host,lesson,retryNotice) {
    let alive=true; stageCleanup.push(()=>{alive=false;});
    const notice = retryNotice || courseNode('div', '', 'classroom-media-notice');
    if (!admin) {
      notice.hidden = !retryNotice;
      host.classList.add('classroom-video-loading');
    }
    notice.setAttribute('aria-live', 'polite');
    if (!admin && !retryNotice) host.append(notice);
    const unavailable = message => {
      if (!alive || !host.isConnected) return;
      if (admin) { host.append(courseNode('p', message)); return; }
      host.classList.remove('classroom-video-loading');
      host.classList.add('classroom-video-unavailable');
      const retry = button('Retry video', () => {
        alive = false;
        retry.disabled = true;
        retry.classList.add('classroom-video-retrying');
        retry.setAttribute('aria-label', 'Retrying video');
        retry.setAttribute('aria-busy', 'true');
        host.replaceChildren(notice);
        host.classList.add('classroom-video-loading');
        renderVideo(host, lesson, notice);
      });
      notice.replaceChildren(courseNode('p', message), retry);
      notice.hidden = false;
    };
    const actualSource = admin && courseLessonVideoSource(lesson);
    const selectedSource = lesson.videoSource === 'upload' ? 'private' : lesson.videoSource;
    if (admin && selectedSource && actualSource !== selectedSource) {
      host.append(courseNode('p', 'Add a video for the selected source to preview it.'));
      return;
    }
    if (lesson.streamVideoId) {
      try {
        const path = admin || studentPreview
          ? 'private-video/stream/preview/' + encodeURIComponent(lesson.streamVideoId)
          : 'private-video/courses/' + encodeURIComponent(id) + '/lessons/' + encodeURIComponent(lesson.id) + '/stream';
        const ticket = await courseApi.request(path, { method: 'POST', signedIn: true });
        if (!alive || !host.isConnected) return;
        const frame = courseNode('iframe');
        Object.assign(frame, { src: ticket.url, title: lesson.title + ' video', allowFullscreen: true });
        frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
        frame.addEventListener('load', () => {
          host.classList.remove('classroom-video-loading', 'classroom-video-unavailable'); notice.hidden = true;
        });
        host.append(frame);
        if (trackProgress) {
          try {
            const Stream = await loadStreamSdk();
            if (!alive || !frame.isConnected) return;
            const player = Stream(frame);
            const savedTime = progress[lesson.id]?.videoTime;
            player.addEventListener('loadedmetadata', () => {
              if (savedTime > 0 && savedTime < player.duration) player.currentTime = savedTime;
            });
            const savePosition = () => {
              if (!Number.isFinite(player.currentTime) || !Number.isFinite(player.duration) || player.duration <= 0) return;
              const videoTime = player.ended ? 0 : Math.floor(player.currentTime);
              const maxWatched = Math.max(progress[lesson.id]?.maxWatched || 0, player.ended ? player.duration : player.currentTime);
              if (alive && active === lesson && !progress[lesson.id]?.done && maxWatched / player.duration * 100 >= videoCompletionPercent) {
                progress[lesson.id] = { ...progress[lesson.id], videoTime, maxWatched }; complete(lesson); return;
              }
              if (videoTime === (progress[lesson.id]?.videoTime || 0) && maxWatched === (progress[lesson.id]?.maxWatched || 0)) return;
              progress[lesson.id] = { ...progress[lesson.id], videoTime, maxWatched }; saveProgress();
            };
            player.addEventListener('timeupdate', () => {
              if (Math.abs(player.currentTime - (progress[lesson.id]?.videoTime || 0)) >= 5) savePosition();
            });
            player.addEventListener('pause', savePosition);
            player.addEventListener('ended', savePosition);
            window.addEventListener('pagehide', savePosition);
            stageCleanup.push(() => { window.removeEventListener('pagehide', savePosition); savePosition(); });
          } catch { /* Manual lesson completion remains available if the SDK cannot load. */ }
        }
      } catch (error) { unavailable(error.message || 'The Stream video could not be opened.'); }
      return;
    }
    let source=courseHostedVideo(lesson.video), embed=courseVideoEmbed(lesson.video);
    if (lesson.privateVideoId) {
      const path = admin || studentPreview
        ? 'private-video/preview/' + encodeURIComponent(lesson.privateVideoId)
        : 'private-video/courses/' + encodeURIComponent(id) + '/lessons/' + encodeURIComponent(lesson.id);
      try {
        if (!admin && !studentPreview && options.videoSessionReady) {
          source = '/api/v1/' + path;
        } else {
          const access = await videoTicket(lesson);
          source = access.url;
        }
      } catch (error) {
        unavailable(error.message || 'The private video could not be opened.');
        return;
      }
    } else if (lesson.videoAsset) {
      try { const asset=await courseVideoAsset(lesson.videoAsset); if(!alive || !host.isConnected)return; if(asset){source=URL.createObjectURL(asset);stageCleanup.push(()=>URL.revokeObjectURL(source));} } catch { /* Show the unavailable state below. */ }
    }
    if (!alive || !host.isConnected) return;
    if (source) {
      const player=courseNode('video');Object.assign(player,{controls:true,preload:'auto',src:source});
      if(courseImageSource(lesson.poster))player.poster=courseImageSource(lesson.poster);
      player.setAttribute('playsinline','');
      if (!admin) {
        player.addEventListener('loadedmetadata', () => {
          host.classList.remove('classroom-video-loading', 'classroom-video-unavailable');
          notice.hidden = true;
        });
        player.addEventListener('playing', () => { notice.hidden = true; });

        player.tabIndex = 0;
        player.setAttribute('aria-label', (lesson.title || 'Lesson') + ' video');
        const closeExpandedVideo = () => {
          host.classList.remove('classroom-video-expanded');
          if (document.fullscreenElement === host || document.fullscreenElement === player) document.exitFullscreen().catch(() => {});
        };
        const toggleVideoFullscreen = async () => {
          if (document.fullscreenElement === host || document.fullscreenElement === player || host.classList.contains('classroom-video-expanded')) {
            closeExpandedVideo();
            return;
          }
          try { await host.requestFullscreen(); }
          catch { host.classList.add('classroom-video-expanded'); }
        };
        player.addEventListener('keydown', event => {
          if (event.target !== player || event.altKey || event.ctrlKey || event.metaKey) return;
          if (['ArrowLeft', 'ArrowRight'].includes(event.key) && Number.isFinite(player.duration)) {
            event.preventDefault();
            player.currentTime = Math.max(0, Math.min(player.duration, player.currentTime + (event.key === 'ArrowLeft' ? -5 : 5)));
          } else if (event.key.toLowerCase() === 'f') {
            event.preventDefault();
            toggleVideoFullscreen();
          }
        });
        const onVideoEscape = event => {
          if (event.key === 'Escape' && host.classList.contains('classroom-video-expanded')) closeExpandedVideo();
        };
        document.addEventListener('keydown', onVideoEscape);
        stageCleanup.push(() => {
          document.removeEventListener('keydown', onVideoEscape);
          closeExpandedVideo();
        });
      }
      if (trackProgress) {
        const savedTime = progress[lesson.id]?.videoTime;
        player.addEventListener('loadedmetadata', () => {
          if (savedTime > 0 && savedTime < player.duration) player.currentTime = savedTime;
        });
        const savePosition = () => {
          if (player.readyState < 1 || !Number.isFinite(player.currentTime)) return;
          const videoTime = player.ended ? 0 : Math.floor(player.currentTime);
          const currentMax = Math.max(progress[lesson.id]?.maxWatched || 0, player.ended ? (player.duration || 0) : player.currentTime);
          if (alive && active === lesson && player.duration > 0 && !progress[lesson.id]?.done && (currentMax / player.duration) * 100 >= videoCompletionPercent) {
            progress[lesson.id] = { ...progress[lesson.id], videoTime, maxWatched: currentMax };
            complete(lesson);
            return;
          }
          if (videoTime === (progress[lesson.id]?.videoTime || 0) && currentMax === (progress[lesson.id]?.maxWatched || 0)) return;
          progress[lesson.id] = { ...progress[lesson.id], videoTime, maxWatched: currentMax };
          saveProgress();
        };
        player.addEventListener('timeupdate', () => {
          if (Math.abs(player.currentTime - (progress[lesson.id]?.videoTime || 0)) >= 5) savePosition();
        });
        player.addEventListener('pause', savePosition);
        player.addEventListener('ended', savePosition);
        window.addEventListener('pagehide', savePosition);
        stageCleanup.push(() => {
          window.removeEventListener('pagehide', savePosition);
          savePosition();
        });
      }
      if (/\.vtt(?:\?|$)/i.test(lesson.captions)) { const track=courseNode('track');Object.assign(track,{kind:'captions',src:safeCourseUrl(lesson.captions,true),srclang:version.language==='Hindi'?'hi':'en',label:'Captions'});player.append(track); }
      player.addEventListener('error', () => {
        unavailable('This video could not load. Check your connection and try again.');
        if (!admin) player.hidden = true;
      });
      host.append(player);
    } else if (embed) {
      const frame=courseNode('iframe');Object.assign(frame,{src:embed,title:lesson.title+' video',allowFullscreen:true});frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';host.append(frame);
      if (!admin) {
        frame.addEventListener('load', () => { host.classList.remove('classroom-video-loading', 'classroom-video-unavailable'); notice.hidden = true; });
        const fallback = Object.assign(courseNode('a', 'Open video in a new tab', 'l-btn'), {href: safeCourseUrl(lesson.video, true) || embed, target:'_blank', rel:'noopener'});
        host.append(fallback);
      }
    } else unavailable(admin ? 'Add a video in the lesson settings below.' : 'This video is currently unavailable. Please contact course support.');
    const captions=safeCourseUrl(lesson.captions,true);
    if(captions)host.append(Object.assign(courseNode('a','Captions or transcript'),{href:captions,target:'_blank',rel:'noopener'}));
  }
  function renderPdfReader(box, url, label, cleanup) {
    const reader = courseNode('div', '', 'course-document-reader classroom-pdf-reader');
    const toolbar = courseNode('div', '', 'classroom-pdf-toolbar');
    const viewport = courseNode('div', '', 'classroom-pdf-viewport');
    const message = courseNode('p', 'Loading PDF…', 'classroom-pdf-message');
    message.setAttribute('aria-live', 'polite');
    const pageLabel = courseNode('span', 'Page 1 of …');
    const previous = button('Previous page', () => showPage(pageNumber - 1));
    const next = button('Next page', () => showPage(pageNumber + 1));
    const zoomLabel = courseNode('label', 'Zoom ');
    const zoom = courseNode('select');
    zoom.setAttribute('aria-label', 'PDF zoom');
    for (const [value, text] of [['fit', 'Fit width'], ['75', '75%'], ['100', '100%'], ['125', '125%'], ['150', '150%'], ['200', '200%']]) {
      zoom.append(Object.assign(courseNode('option', text), {value}));
    }
    zoomLabel.append(zoom);
    toolbar.append(previous, pageLabel, next, zoomLabel);
    reader.append(viewport, message, toolbar);
    box.append(reader);
    let alive = true, documentFile, loadingTask, renderingTask, pageNumber = 1, generation = 0, resizeTimer;
    previous.disabled = next.disabled = zoom.disabled = true;
    const resize = new ResizeObserver(() => {
      if (!documentFile || zoom.value !== 'fit') return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => showPage(pageNumber), 120);
    });
    resize.observe(viewport);
    cleanup.push(() => {
      alive = false; generation++;
      resize.disconnect(); clearTimeout(resizeTimer);
      renderingTask?.cancel();
      loadingTask?.destroy().catch(() => {});
    });
    zoom.addEventListener('change', () => showPage(pageNumber));
    async function showPage(number) {
      if (!alive || !documentFile || number < 1 || number > documentFile.numPages) return;
      const request = ++generation;
      pageNumber = number;
      renderingTask?.cancel();
      previous.disabled = number === 1;
      next.disabled = number === documentFile.numPages;
      pageLabel.textContent = 'Page ' + number + ' of ' + documentFile.numPages;
      message.textContent = 'Rendering page…';
      try {
        const page = await documentFile.getPage(number);
        if (!alive || request !== generation) return;
        const original = page.getViewport({scale:1});
        const fit = Math.max(1, viewport.clientWidth - 24) / original.width;
        const scale = zoom.value === 'fit' ? fit : Number(zoom.value) / 100;
        const dimensions = page.getViewport({scale});
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = courseNode('canvas');
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', label + ', page ' + number);
        canvas.width = Math.ceil(dimensions.width * pixelRatio);
        canvas.height = Math.ceil(dimensions.height * pixelRatio);
        canvas.style.width = dimensions.width + 'px';
        canvas.style.height = dimensions.height + 'px';
        const context = canvas.getContext('2d');
        renderingTask = page.render({canvas, canvasContext:context, viewport:dimensions, transform:[pixelRatio,0,0,pixelRatio,0,0]});
        await renderingTask.promise;
        if (!alive || request !== generation) return;
        viewport.replaceChildren(canvas);
        message.textContent = '';
        const content = await page.getTextContent().catch(() => null);
        if (!alive || request !== generation || !content) return;
        const text = content.items.map(item => item.str || '').join(' ').trim();
        if (text) canvas.setAttribute('aria-label', label + ', page ' + number + '. ' + text);
      } catch (error) {
        if (alive && request === generation && error.name !== 'RenderingCancelledException') {
          message.textContent = 'This PDF page could not be rendered. Try opening the document in a new tab.';
        }
      }
    }
    (async () => {
      try {
        const base = '/shared/vendor/pdfjs/';
        const pdfjs = await import(base + 'pdf.min.mjs');
        if (!alive) return;
        pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
        loadingTask = pdfjs.getDocument({
          url: new URL(url, location.href).href,
          cMapUrl: base + 'cmaps/', cMapPacked: true,
          standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/'
        });
        documentFile = await loadingTask.promise;
        if (!alive) return;
        zoom.disabled = false;
        await showPage(1);
      } catch {
        if (!alive) return;
        toolbar.hidden = true;
        viewport.hidden = true;
        message.textContent = 'This PDF could not be displayed here. Open the document in a new tab.';
      }
    })();
  }
  function renderDocuments(host, lesson, cleanup = stageCleanup) {
    if (!lesson.resources?.length) { host.append(courseNode('p','No documents attached to this lesson.')); return; }
    for(const [resourceIndex,resource] of lesson.resources.entries()) {
      const box=courseNode('section','','course-document');box.append(courseNode('h3',resource.label||'Document'));host.append(box);
      let alive=true;cleanup.push(()=>{alive=false;});
      const loading = courseNode('p', 'Opening document…', 'classroom-media-notice');
      if (!admin) { loading.setAttribute('aria-live','polite'); box.append(loading); }
      (async()=>{
        let url=safeCourseUrl(resource.url,true),asset;
        // The demo's public W3C sample is bundled locally for cross-origin PDF rendering.
        if (url === 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf') {
          url = '/shared/assets/sample-learning-reference.pdf';
        }
        if(resource.privateDocumentId) {
          try {
            const path=admin || studentPreview ? 'private-video/documents/preview/' + encodeURIComponent(resource.privateDocumentId)
              : 'private-video/courses/' + encodeURIComponent(id) + '/lessons/' + encodeURIComponent(lesson.id) + '/documents/' + resourceIndex;
            url=(await courseApi.request(path,{method:'POST',signedIn:true})).url;
          } catch { url=''; }
        }
        try {if(resource.asset){asset=await courseVideoAsset(resource.asset);if(!alive)return;if(asset){url=URL.createObjectURL(asset);cleanup.push(()=>URL.revokeObjectURL(url));}}}catch{}
        if (!alive) return;
        loading.remove();
        if (!url) { box.append(courseNode('p','Document unavailable. Please try again or contact course support.')); return; }
        if(resource.mode!=='download') {
          if(asset?.type==='text/plain'||(!asset&&/\.txt(?:\?|$)/i.test(url))){
            try {const text=asset?await asset.text():await(await fetch(url)).text();if(alive)box.append(courseNode('pre',text,'course-document-reader'));}catch{box.append(courseNode('p','The document cannot be displayed here. Open the link below.'));}
          } else if(resource.privateDocumentId||asset?.type==='application/pdf'||/\.pdf(?:\?|$)/i.test(url)) {
            if (admin) {
              const reader = courseNode('iframe');
              Object.assign(reader, {src:url,title:(resource.label || 'PDF') + ' document reader',className:'course-document-reader'});
              box.append(reader);
            } else renderPdfReader(box, url, resource.label || 'PDF', cleanup);

          } else box.append(courseNode('p','Open this document in a new tab. Use PDF or TXT for an in-page reader.'));
        }
        const open = Object.assign(courseNode('a','Open document', admin ? '' : 'l-btn'), {href:url,target:'_blank',rel:'noopener'});
        if (admin) box.append(open);
        else {
          const actions = courseNode('div', '', 'classroom-document-actions');
          actions.append(open);
          if (box.querySelector('.classroom-pdf-reader')) {
            box.append(box.querySelector('h3'), actions);
            box.classList.add('classroom-document-pdf');
          } else {
            box.insertBefore(actions, box.querySelector('.course-document-reader') || null);
          }
        } // [CHANGED]
        if (resource.mode !== 'read') {
          const isPdf = resource.privateDocumentId || asset?.type === 'application/pdf' || /\.pdf(?:[?#]|$)/i.test(url);
          const name = resource.label || 'document';
          const filename = isPdf && !/\.pdf$/i.test(name) ? name + '.pdf' : name;
          const download = Object.assign(courseNode('a','Download document','l-btn'), {href:url,download:filename,target:'_blank',rel:'noopener'});
          (box.querySelector('.classroom-document-actions') || box).append(download);
        }
      })();
    }
  }
  const parameters = new URLSearchParams(location.search);
  if (options.community && parameters.get('tab') === 'questions') tab = 'Q&A';
  // [CHANGED] Explain unavailable lesson links, then resume a permitted lesson.
  const requestedId = options.selectedLessonId || parameters.get('lessonId');
  let requestedMessage = '';
  if (requestedId) {
    const requestedLesson = all().map(({lesson}) => lesson).find(lesson => lesson.id === requestedId);
    if (!requestedLesson) requestedMessage = 'That lesson is no longer available.';
    else if (options.canAccess && !options.canAccess(requestedLesson)) requestedMessage = 'That lesson is locked.';
    else active = requestedLesson;
  }
  const requested=parameters.get('lesson');
  if(!active && requested){const [mi,li]=requested.split('-').map(Number);active=modules[mi]?.lessons[li];}
  if (!active && (trackProgress || studentPreview)) {
    const accessible = all().map(({ lesson }) => lesson).filter(lesson => !options.canAccess || options.canAccess(lesson));
    active = accessible.find(lesson => lesson.id === progress.lastLessonId) ||
      accessible.find(lesson => !progress[lesson.id]?.done) || accessible[0];
  }
  render();
  if (requestedMessage) status.textContent = requestedMessage +
    (active ? ' Opened an available lesson instead.' : '');
  rememberLesson();
  return api;
}



