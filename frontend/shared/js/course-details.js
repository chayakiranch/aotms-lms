const courseDetails = new Map();
const courseAccessRequests = new WeakMap();

function enableCourseDialogDismiss(dialog) {
  if (dialog.dataset.dismissConnected) return;
  dialog.dataset.dismissConnected = 'true';
  let startedOutside = false;
  const outside = event => {
    const bounds = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom);
  };
  dialog.addEventListener('pointerdown', event => { startedOutside = outside(event); });
  dialog.addEventListener('click', event => {
    if (startedOutside && outside(event)) dialog.close();
    startedOutside = false;
  });
  dialog.addEventListener('close', () => { startedOutside = false; });
}

function configureCourseAccess(page, slug, price, enrollment, signedIn, enrolled, adminView) {
  const paid = price > 0;
  const start = page.querySelector('#courseStart');
  const request = {};
  courseAccessRequests.set(start, request);
  const access = page.querySelector('#pythonAccess');
  access.textContent = enrolled ? 'In My Courses' : paid ? 'Paid course' : 'Free course';
  page.querySelector('#courseAccessPrice').hidden = !paid;
  if (!page.querySelector('.course-information-template') && !page.matches?.('.course-information-template')) page.querySelector('#courseLifetimeAccess').hidden = true;
  if (paid) page.querySelector('#courseAccessPrice strong').textContent = coursePriceFormatter.format(price);
  page.querySelector('#courseBuy').hidden = true;
  const learning = 'learning.html?course=' + encodeURIComponent(slug);
  start.href = enrolled ? learning : signedIn ? '#enroll' : 'login.html?course=' + encodeURIComponent(slug);
  start.textContent = enrolled ? 'Continue learning' : signedIn ? 'Enroll for free' : 'Log in to enroll';
  start.hidden = !enrolled && (paid || enrollment !== 'open');
  if (!enrolled && !adminView && paid && enrollment === 'open') {
    const buy = page.querySelector('#courseBuy');
    let notice = page.querySelector('#courseCheckoutStatus');
    if (!notice) {
      notice = document.createElement('p');
      notice.id = 'courseCheckoutStatus';
      notice.setAttribute('role', 'status');
      buy.after(notice);
    }
    buy.removeAttribute('aria-haspopup');
    buy.textContent = 'Buy course';
    buy.disabled = true;
    buy.hidden = false;
    notice.hidden = false;
    notice.textContent = 'Checking checkout availability…';
    courseApi.request('courses/' + encodeURIComponent(slug) + '/checkout').then(({ testMode }) => {
      if (courseAccessRequests.get(start) !== request) return;
      if (!testMode) {
        notice.textContent = 'Checkout is currently unavailable for this course.';
        return;
      }
      buy.hidden = true;
      notice.hidden = true;
      const course = encodeURIComponent(slug);
      start.href = signedIn ? 'checkout.html?course=' + course : 'login.html?course=' + course + '&next=checkout';
      start.textContent = signedIn ? 'Buy course' : 'Log in to buy';
      start.hidden = false;
    }).catch(() => {
      if (courseAccessRequests.get(start) === request) notice.textContent = 'Could not check checkout availability. Refresh to try again.';
    });
  }
  if (!enrolled && !adminView && signedIn && !paid && enrollment === 'open') {
    let pending = false;
    start.addEventListener('click', async (event) => {
      event.preventDefault();
      if (pending) return;
      pending = true;
      start.setAttribute('aria-busy', 'true');
      try {
        await courseApi.request('courses/' + encodeURIComponent(slug) + '/enroll', { method: 'POST', signedIn: true });
        location.assign(learning);
      } catch (error) {
        access.textContent = error.message;
        start.textContent = 'Try enrollment again';
      } finally {
        pending = false;
        start.removeAttribute('aria-busy');
      }
    });
  }
  return Boolean(enrolled);
}

function configureCourseShare(page, slug) {
  const button = page.querySelector('#courseShare');
  const status = page.querySelector('#courseShareStatus');
  const dialog = page.querySelector('#courseShareDialog');
  enableCourseDialogDismiss(dialog);
  const copyField = dialog.querySelector('input');
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('course', slug);

  const title = page.querySelector('.python-intro h1').textContent.trim();
  const local = url.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const localHint = local ? ' This address is local to your device. Use the hosted course page to share it with others.' : '';
  copyField.value = url.href;
  dialog.querySelector('#courseShareEmail').href = 'mailto:?subject=' + encodeURIComponent(title)
    + '&body=' + encodeURIComponent(title + '\n' + url.href);
  button.addEventListener('click', () => {
    status.textContent = localHint.trim();
    dialog.showModal();
  });
  dialog.querySelector('#courseShareCopy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url.href);
      status.textContent = 'Course link copied.' + localHint;
    } catch {
      copyField.focus();
      copyField.select();
      status.textContent = 'Link selected. Use your browser’s Copy command.' + localHint;
    }
  });
}

function populateCourseDetails(page, course, slug) {
  const setText = (selector, value) => { page.querySelector(selector).textContent = value; };
  const listItem = (label) => Object.assign(document.createElement('li'), { textContent: label });

  setText('.python-intro h1', course.title);
  setText('.python-intro [aria-current="page"]', course.title);
  setText('.python-intro p', course.intro);
  page.querySelector('.python-facts').replaceChildren(...course.facts.map(listItem));
  setText('.python-cover span', course.coverLabel);
  setText('.python-cover code', course.cover);
  page.querySelector('#pythonOutcomes ul').replaceChildren(...course.outcomes.map(listItem));
  setText('#pythonRequirements p:last-child', course.requirements);
  setText('[data-course-description]', course.description);
  page.querySelector('.python-more').remove();
  page.querySelector('#pythonVideo').remove();

  page.querySelector('#pythonResources ul').replaceChildren();
  page.querySelector('.python-jumps a[href="#pythonResources"]').remove();

  const poster = page.querySelector('.python-video-trigger');
  poster.removeAttribute('data-python-video');
  poster.setAttribute('data-python-preview', '');
  setText('.python-play', '▤');
  poster.lastElementChild.textContent = 'Preview a sample lesson';
  page.querySelector('#pythonAudience ul').replaceChildren(listItem(
    slug === 'aptitude-mock-series'
      ? 'Learners preparing for aptitude tests or looking for structured practice.'
      : `Learners interested in ${course.title} who want to practice with short examples.`
  ));
  const topics = page.querySelector('.python-topic-links').children;
  topics[0].textContent = course.facts[2];
  topics[1].remove();
  for (const card of page.querySelectorAll('.python-next article')) {
    if (card.querySelector('a').getAttribute('href') === `course.html?course=${slug}`) card.remove();
  }

  const outline = course.modules.map(([name, ...entries], moduleIndex) => [
    name, entries.map((label, index) => {
      if (moduleIndex === 0 && index === 0) return ['Activity', label, 5, 'exercise'];
      return ['Activity', label, 10];
    })
  ]);
  populatePythonCurriculum(page, outline, [
    ['▤', 'Sample lesson with a worked answer'],
    ['‹/›', `${outline.length} proposed modules with practice activities`]
  ]);

  setText('#pythonPreviewTitle', course.preview.title);
  setText('[data-preview-intro]', course.preview.intro);
  setText('#pythonPreview pre code', course.preview.code);
  setText('[data-preview-question]', course.preview.question);
  setText('[data-preview-answer]', course.preview.answer);
}
function applyAuthoredCourseInformation(page, version) {
  const setText = (selector, value) => { page.querySelector(selector).textContent = value; };
  const renderList = (list, values) => {
    const items = values.map((text) => Object.assign(document.createElement('li'), { textContent: text }));
    list.replaceChildren(...items);
  };

  setText('.python-intro h1', version.title || 'Untitled course');
  setText('.python-intro [aria-current="page"]', version.title || 'Untitled course');
  setText('.python-intro > p', version.intro);
  renderList(page.querySelector('.python-facts'), version.facts.filter(Boolean));
  setText('.python-cover span', version.coverLabel);
  setText('.python-cover code', version.cover);

  const sections = {
    outcomes: page.querySelector('#pythonOutcomes'),
    requirements: page.querySelector('#pythonRequirements'),
    description: page.querySelector('[data-course-description]').parentElement,
    audience: page.querySelector('#pythonAudience')
  };
  page.querySelector('.python-more')?.remove();
  renderList(sections.outcomes.querySelector('ul'), version.outcomes);
  sections.requirements.querySelectorAll('p').forEach((item) => item.remove());
  for (const line of version.requirements.split('\n').filter(Boolean)) {
    sections.requirements.append(Object.assign(document.createElement('p'), { textContent: line }));
  }
  setText('[data-course-description]', version.description);
  renderList(sections.audience.querySelector('ul'), version.audience);

  for (const [key, section] of Object.entries(sections)) {
    const hasContent = key === 'instructor'
      ? Boolean(version.lecturers?.length || version.instructor)
      : Boolean(version[key]?.length);
    if (!hasContent || version.hidden.includes(key)) {
      section.hidden = true;
      page.querySelector('.python-jumps a[href="#' + section.id + '"]')?.remove();
    }
  }

  for (const list of page.querySelectorAll('[data-python-includes]')) {
    const choices = version.includeItems ?? version.includes.map((text) => ({ text, icon: '' }));
    list.parentElement.hidden = version.hidden.includes('includes') || !choices.length;
    list.replaceChildren(...choices.map(({ text, icon }) => {
      const item = courseNode('li');
      const mark = makeCourseIcon(icon);
      if (mark) item.append(mark);
      item.append(text);
      return item;
    }));
  }
}
