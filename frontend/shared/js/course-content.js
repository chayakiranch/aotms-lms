function courseNode(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function courseInlineText(element, text) {
  const tokens = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|==([^=]+)==|\[([^\]]+)\]\(([^)]+)\)/g;
  let offset = 0;
  for (const match of text.matchAll(tokens)) {
    element.append(text.slice(offset, match.index));
    const [literal, bold, italic, code, highlight, label, href] = match;
    const url = safeCourseUrl(href, true);
    const node = bold ? courseNode('strong', bold) : italic ? courseNode('em', italic) :
      code ? courseNode('code', code) : highlight ? courseNode('mark', highlight) :
      url ? Object.assign(courseNode('a', label), { href: url }) : literal;
    element.append(node);
    offset = match.index + literal.length;
  }
  element.append(text.slice(offset));
  return element;
}

const courseIconPaths = {
  book: 'M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3z M12 7v14',
  lesson: 'M4 5h16v14H4z M8 9h8 M8 13h6',
  code: 'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 4l-4 16',
  quiz: 'M4 4h16v16H4z M9 9a3 3 0 1 1 4 3c-1 1-1 1-1 2 M12 17h.01',
  clock: 'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0 M12 6v6l4 2',
  calendar: 'M3 6h18v15H3z M3 10h18 M8 3v5 M16 3v5',
  language: 'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0 M2 12h20 M12 2a14 14 0 0 0 0 20 14 14 0 0 0 0-20',
  check: 'M4 12l5 5L20 6', target: 'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0 M17 12a5 5 0 1 0-10 0 5 5 0 0 0 10 0',
  award: 'M18 8a6 6 0 1 0-12 0 6 6 0 0 0 12 0 M8 13L6 22l6-3 6 3-2-9',
  file: 'M5 2h10l4 4v16H5z M14 2v5h5 M8 12h8 M8 16h8',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',
  link: 'M6 13l-2 2a4 4 0 0 0 6 6l4-4a4 4 0 0 0 0-6 M18 11l2-2a4 4 0 0 0-6-6l-4 4a4 4 0 0 0 0 6',
  video: 'M3 5h18v14H3z M10 8l6 4-6 4z',
  info: 'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0 M12 11v6 M12 7h.01',
  warning: 'M12 3l10 18H2z M12 9v5 M12 17h.01',
  help: 'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0 M9 8a3 3 0 1 1 4 3c-1 1-1 1-1 3 M12 17h.01',
  lock: 'M5 10h14v11H5z M8 10V6a4 4 0 0 1 8 0v4'
};

function makeCourseIcon(name) {
  if (!Object.hasOwn(courseIconPaths, name)) return null;
  const icons = {
    book:'book-open', lesson:'file-text', code:'code-xml', quiz:'clipboard-check',
    clock:'clock-3', calendar:'calendar-days', language:'globe', check:'check',
    target:'target', award:'award', file:'file-text', download:'download',
    link:'link', video:'video', info:'info', warning:'info',
    help:'circle-question-mark', lock:'lock-keyhole'
  };
  if (window.PortalNavigation?.icon && icons[name]) {
    return window.PortalNavigation.icon(icons[name], 'course-content-icon');
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'course-content-icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', courseIconPaths[name]);
  svg.append(path);
  return svg;
}

function makeCourseVideo(url, label, captions, { hideYouTubeThumbnail = false } = {}) {
  const src = courseVideoEmbed(url);
  if (!src) return null;
  const figure = courseNode('figure', '', 'course-content-video');
  const linkOnly = hideYouTubeThumbnail && src.startsWith('https://www.youtube-nocookie.com/embed/');
  if (!linkOnly) {
    const frame = document.createElement('iframe');
    frame.src = src;
    frame.title = label || 'Course video';
    frame.loading = 'lazy';
    frame.allowFullscreen = true;
    figure.append(frame);
  }
  const caption = courseNode('figcaption');
  const link = Object.assign(courseNode('a', linkOnly ? 'Watch course introduction' : 'Open video'),
    { href: safeCourseUrl(url) });
  if (linkOnly) Object.assign(link, { target: '_blank', rel: 'noopener' });
  caption.append(link);
  const transcript = safeCourseUrl(captions, true);
  if (transcript) caption.append(' · ', Object.assign(courseNode('a', 'Captions or transcript'), { href: transcript }));
  figure.append(caption);
  return figure;
}

function renderCourseBlocks(target, blocks) {
  for (const block of blocks) {
    const wrapper = courseNode('div', '', 'course-content-block');
    for (const key of Object.keys(courseLayoutOptions)) if (block[key]) wrapper.dataset[key] = block[key];
    const { type, text, label } = block;
    const url = safeCourseUrl(block.url, true);
    let item;
    if (['bullets', 'numbered', 'checklist'].includes(type)) {
      item = courseNode(type === 'numbered' ? 'ol' : 'ul', '', type === 'checklist' ? 'course-content-checklist' : '');
      if (type === 'checklist') item.setAttribute('role', 'list');
      for (const line of text.split('\n').filter(Boolean)) item.append(courseInlineText(courseNode('li'), line));
    } else if (type === 'separator' || type === 'dotted') {
      item = courseNode('hr', '', type === 'dotted' ? 'course-content-dotted' : '');
    } else if (type === 'table') {
      item = courseNode('div', '', 'course-content-table');
      item.tabIndex = 0;
      item.setAttribute('role', 'region');
      item.setAttribute('aria-label', label || 'Course table');
      const table = courseNode('table');
      if (label) table.append(courseNode('caption', label));
      const head = table.createTHead();
      const body = table.createTBody();
      text.split('\n').filter(Boolean).forEach((line, index) => {
        const row = (index ? body : head).insertRow();
        for (const cell of line.split('|')) {
          const node = courseInlineText(courseNode(index ? 'td' : 'th'), cell.trim());
          if (!index) node.scope = 'col';
          row.append(node);
        }
      });
      item.append(table);
    } else if (type === 'image' && url) {
      item = courseNode('figure');
      const image = document.createElement('img');
      Object.assign(image, { src: url, alt: block.alt, loading: 'lazy' });
      item.append(image);
      if (label) item.append(courseNode('figcaption', label));
    } else if (type === 'video') {
      item = makeCourseVideo(block.url, label, block.alt);
    } else if (type === 'button' || type === 'file' || type === 'related') {
      const destination = type === 'related' && /^[a-z0-9-]+$/.test(block.url) ? 'course.html?course=' + encodeURIComponent(block.url) : url;
      if (destination) {
        item = Object.assign(courseNode('a', label, type === 'button' ? 'btn btn-outline' : ''), { href: destination });
        if (type === 'file') item.download = '';
      }
    } else if (type === 'faq') {
      item = courseNode('details');
      item.append(courseNode('summary', label), courseInlineText(courseNode('p'), text));
    } else if (type === 'quote') {
      item = courseNode('blockquote');
      item.append(courseInlineText(courseNode('p'), text));
      if (label) item.append(courseNode('cite', label));
    } else if (type === 'heading' || type === 'callout' || type === 'paragraph') {
      item = courseInlineText(courseNode(type === 'heading' ? 'h3' : 'p', '', type === 'callout' ? 'course-content-callout' : ''), text);
    }
    if (!item) continue;
    const icon = makeCourseIcon(block.icon);
    if (icon) wrapper.append(icon);
    wrapper.append(item);
    target.append(wrapper);
  }
}

function renderCourseExtras(page, course, editing, slug) {
  const intro = page.querySelector('.python-intro');
  const facts = intro.querySelector('.python-facts');
  if (course.subtitle) intro.querySelector('h1').after(courseNode('p', course.subtitle, 'course-content-subtitle'));
  const minutes = course.curriculum?.flatMap((module) => module.lessons).reduce((sum, lesson) => sum + lesson.minutes, 0);
  facts.replaceChildren();
  const badges = [
    ...course.facts.map((value, index) => ['fact-' + index, value]),
    ['language', course.language],
    ['duration', course.duration || (minutes ? minutes + ' min estimated' : '')],
    ...course.extraFacts.map((value) => ['', value])
  ];
  for (const [key, value] of badges) {
    if (value && !course.hiddenFacts.includes(key)) facts.append(courseNode('li', value));
  }
  if (course.prerequisiteMode === 'none') {
    const requirements = page.querySelector('#pythonRequirements');
    requirements.querySelectorAll('p').forEach((item) => item.remove());
    requirements.append(courseNode('p', 'No prerequisites.'));
    requirements.hidden = course.hidden.includes('requirements');
  }
  const heroImage = courseImageSource(course.heroImage);
  if (heroImage) {
    const background = courseNode('img', '', 'course-hero-image');
    Object.assign(background, { src: heroImage, alt: '' });
    intro.prepend(background);
    intro.classList.add('has-course-hero-image');
  }
  const cover = page.querySelector('.python-cover');
  const featuredImage = courseImageSource(course.featuredImage);
  if (featuredImage) {
    cover.querySelector('pre').hidden = true;
    const image = document.createElement('img');
    image.className = 'course-featured-image';
    Object.assign(image, { src: featuredImage, alt: course.imageAlt });
    cover.prepend(image);
  }
  const sample = makeCourseVideo(course.sampleVideo, 'Course introduction', course.sampleCaptions,
    { hideYouTubeThumbnail: true });
  if (sample) cover.append(sample);
  const access = page.querySelector('.python-access-body');
  if (course.accessPeriod === 'limited' || (!course.accessPeriod && course.accessTerms)) {
    // [CHANGED] Keep the existing access line and show the chosen period.
    const terms = course.accessDays ? course.accessDays + ' days of access' : course.accessTerms || 'Limited access';
    access.querySelector('#courseLifetimeAccess').after(courseNode('p', terms, 'course-lifetime-access'));
  }
  const courseSupport = safeCourseUrl(course.support);
  const supportLink = Object.assign(courseNode('a', course.supportLabel || 'Need help?'),
    { href: courseSupport || 'mailto:support@aotms.in' });
  access.querySelector('.course-share-row').before(supportLink);
  if (!courseSupport && typeof platformInfo !== 'undefined') {
    platformInfo.then(info => {
      if (info) supportLink.href = info.helpUrl || 'mailto:' + info.supportEmail;
    });
  }
  page.querySelector('.python-stats')?.remove();
  page.querySelector('#pythonRatings')?.remove();
  if (course.sections.some((section) => !section.hidden && section.blocks.some((block) => block.type === 'related'))) {
    page.querySelector('.python-next').replaceChildren();
  }

  const description = page.querySelector('[data-course-description]').parentElement;
  if (course.descriptionBlocks.length) {
    description.hidden = course.hidden.includes('description');
    renderCourseBlocks(description, course.descriptionBlocks);
  }
  const curriculum = page.querySelector('#pythonCurriculum');
  if (course.curriculum || (editing && !curriculum.querySelector('details'))) {
    const outline = (course.curriculum || []).map((module, moduleIndex) => [module.title || 'Untitled module', module.lessons.map((lesson, lessonIndex) => [
      ({ video: 'Video', article: 'Article', pdf: 'Document', code: 'Coding exercise', quiz: 'Quiz', exam: 'Exam' })[courseLessonContentOrder(lesson)[0]], // [CHANGED]
      lesson.title || 'Untitled lesson', lesson.minutes,
      lesson.sample && course.enrollment === 'open' ? 'learning.html?course=' + encodeURIComponent(slug) + '&preview=1&lesson=' + moduleIndex + '-' + lessonIndex : undefined
    ])]);
    populatePythonCurriculum(page, outline, []);
    const summary=curriculum.querySelector('.python-section-heading p');summary.textContent=summary.textContent.replace(/^Proposed outline · /,''); // [NEW] Authored curriculum is the real course outline.
    curriculum.hidden = !editing && !outline.length;
  }
  if (!curriculum.querySelector('details') && !editing) {
    curriculum.hidden = true;
    page.querySelector('.python-jumps a[href="#pythonCurriculum"]')?.remove();
  }
  const content = page.querySelector('.python-content');
  const extra = courseNode('div', '', 'course-extra-sections');
  course.sections.forEach((section) => {
    if (section.hidden && !editing) return;
    const node = courseNode('section', '', 'course-content-section');
    if (section.tone) node.dataset.tone = section.tone;
    if (section.spacing) node.dataset.spacing = section.spacing;
    node.append(courseNode('h2', section.title || 'Untitled section'));
    if (section.hidden) node.append(courseNode('small', 'Hidden on student page'));
    renderCourseBlocks(node, section.blocks);
    extra.append(node);
  });
  if (editing || extra.childElementCount) {
    extra.dataset.courseExtra = '';
    extra.dataset.courseSection = 'additional';
    content.append(extra);
  }
}

function courseCatalogueChoices(slug) {
  const catalogue = new Map(courseDetails);
  catalogue.set('python-for-beginners', { title: 'Python for Beginners', price: 599, facts: ['Beginner', 'Self-paced'] });
  for (const [id, { published }] of courseAuthoring.list()) if (published) catalogue.set(id, published);
  catalogue.delete(slug);
  return catalogue;
}

function renderCourseResourceList(list, items) {
  list.replaceChildren();
  for (const item of items) {
    const href = safeCourseUrl(item.url, true);
    if (!item.label || !href) continue;
    const row = courseNode('li');
    const link = Object.assign(courseNode('a', item.label), { href });
    if (item.download) link.download = '';
    row.append(link);
    list.append(row);
  }
}

function renderCourseSectionSettings(page, course, slug, isPython) {
  const content = page.querySelector('.python-content');
  const topics = content.querySelector('.python-topic-links');
  if (topics && course.topicLinks) {
    topics.replaceChildren();
    for (const item of course.topicLinks) {
      const href = courseTopicUrl(item.url);
      if (item.label && href) topics.append(Object.assign(courseNode('a', item.label), { href }));
    }
    topics.parentElement.hidden = !topics.childElementCount;
  }
  const resources = content.querySelector('#pythonResources ul');
  if (course.resources) renderCourseResourceList(resources, course.resources);
  resources.parentElement.hidden = !resources.childElementCount;

  const related = content.querySelector('.python-next');
  if (course.relatedCourses) {
    related.replaceChildren();
    const catalogue = courseCatalogueChoices(slug);
    for (const id of course.relatedCourses) {
      const next = catalogue.get(id);
      if (!next) continue;
      const card = courseNode('article');
      if (next.price != null) card.dataset.price = next.price;
      const preview = courseNode('div', '', 'course-preview-panel');
      preview.setAttribute('aria-hidden', 'true');
      const link = courseNode('a', 'View course details →', 'catalogue-detail-link');
      link.href = 'course.html?course=' + encodeURIComponent(id);
      link.setAttribute('aria-label', 'View course details for ' + next.title);
      card.append(preview, courseNode('h3', next.title), courseNode('p', next.facts?.slice(0, 2).filter(Boolean).join(' – ')),
        courseNode('span', next.price > 0 ? 'Paid' : next.price === 0 ? 'Free' : 'Course', 'course-type'), link);
      decorateCourseCard(card, next.catalogueImage);
      related.append(card);
    }
  }
  related.parentElement.hidden = !related.childElementCount;

  const access = page.querySelector('.python-access-body');
  const lifetime = access.querySelector('#courseLifetimeAccess');
  lifetime.hidden = course.accessPeriod !== 'lifetime';
  const jumps = content.querySelector('.python-jumps');
  if (course.jumpLinks) {
    jumps.replaceChildren();
    for (const { label, target } of course.jumpLinks) {
      if (!label) continue;
      jumps.append(Object.assign(courseNode('a', label), { href: '#' + target }));
    }
  } else if (resources.childElementCount && !jumps.querySelector('[href="#pythonResources"]')) {
    jumps.append(Object.assign(courseNode('a', 'Resources'), { href: '#pythonResources' }));
  }

  const sections = [...content.children].filter((node) => node.dataset.courseSection);
  const byKey = new Map(sections.map((node) => [node.dataset.courseSection, node]));
  for (const key of course.hidden) if (byKey.has(key)) byKey.get(key).hidden = true;
  for (const link of jumps.querySelectorAll('a[href^="#"]')) {
    const destination = content.querySelector('[id="' + link.getAttribute('href').slice(1) + '"]');
    link.hidden = !destination || destination.hidden;
  }
  jumps.hidden ||= ![...jumps.children].some((link) => !link.hidden);
  const order = [...new Set([...course.sectionOrder, ...byKey.keys()])];
  if (course.sectionOrder.length) content.append(...order.map((key) => byKey.get(key)).filter(Boolean));
}
