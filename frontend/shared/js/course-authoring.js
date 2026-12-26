const courseAuthoring = (() => {
  const prefix = 'aotmsCourse:';
  const host = globalThis.aotmsHostedCourses;
  const database = typeof courseApi !== 'undefined';
  const entries = host ? new Map(Object.entries(host.entries)) : database ? new Map() : null;
  const hosted = Boolean(host?.admin) || database;

  async function updateHosted(id, operation, version, hasLegacyDraft) {
    if (database) {
      const path = 'admin/courses/' + encodeURIComponent(id);
      let revision = read(id).revision || 0;
      if (operation === 'publish' || operation === 'draft') {
        const saved = await courseApi.request(path + '/draft', {
          method: 'PUT', body: { revision, version }, signedIn: true
        });
        entries.set(id, saved);
        if (operation === 'draft') return;
        revision = saved.revision;
      }
      const saved = await courseApi.request(path + '/' + operation, {
        method: 'POST', body: { revision }, signedIn: true
      });
      entries.set(id, saved);
      return;
    }
    const response = await fetch('/admin/html/api/courses/' + encodeURIComponent(id), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation, version, hasLegacyDraft, revision: read(id).revision || 0 })
    });
    if (response.status === 409) throw new Error('This course was updated in another admin tab. Reopen the admin portal before editing again.');
    if (!response.ok) throw new Error('The course service could not save this change. Try again.');
    const entry = await response.json();
    if (entry) entries.set(id, entry);
    else entries.delete(id);
  }

  function read(id) {
    if (entries) return entries.get(id) || {};
    try {
      return JSON.parse(localStorage.getItem(prefix + id)) || {};
    } catch {
      return {};
    }
  }

  async function load(id) {
    if (!database || !id) return;
    try {
      const record = await courseApi.request('admin/courses/' + encodeURIComponent(id), { signedIn: true });
      entries.set(id, record);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }

  async function loadAdminList() {
    if (!database) return;
    const records = await courseApi.request('admin/courses', { signedIn: true });
    await Promise.all(records.map(record => load(record.id)));
  }

  function list() {
    if (entries) return [...entries];
    try {
      const ids = Object.keys(localStorage).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
      return ids.filter(id => id !== 'lesson-types-demo').map(id => [id, read(id)]);
    } catch {
      return [];
    }
  }

  function write(id, version, publish = false) {
    if (hosted) return updateHosted(id, publish ? 'publish' : 'draft', version);
    const previous = read(id);
    const now = new Date().toISOString();
    const history = previous.published
      ? [{ date: previous.publishedAt || '', version: previous.published }, ...(previous.history || [])].slice(0, 12)
      : previous.history || [];
    const entry = publish
      ? { status: 'published', published: version, publishedAt: now, updatedAt: now, history } // [CHANGED] Persist publication state.
      : { ...previous, draft: version, updatedAt: now }; // Existing built-in courses keep their public version while editing.
    localStorage.setItem(prefix + id, JSON.stringify(entry));
  }

  function discardDraft(id, hasLegacyDraft) {
    if (hosted) return updateHosted(id, 'discard', undefined, hasLegacyDraft);
    const { draft, published, ignoreLegacyDraft, ...metadata } = read(id);
    if (published || metadata.status || hasLegacyDraft || ignoreLegacyDraft) { // [CHANGED] Retain publication status when discarding.
      localStorage.setItem(prefix + id, JSON.stringify({ ...metadata, published, ignoreLegacyDraft: hasLegacyDraft || ignoreLegacyDraft }));
    } else {
      localStorage.removeItem(prefix + id);
    }
  }

  async function deleteDraft(id, { archived = false } = {}) {
    await courseApi.request('admin/courses/' + encodeURIComponent(id) + (archived ? '/archived' : ''), {
      method: 'DELETE', body: { revision: read(id).revision }, signedIn: true
    });
    entries.delete(id);
  }

  /* [NEW] Withdraw a publication while retaining its editable copy. */
  async function setStatus(id, status, version) {
    if (!['draft', 'archived'].includes(status)) throw Error('Invalid course status.');
    if (hosted) return updateHosted(id, status === 'archived' ? 'archive' : 'unpublish', version);
    const previous = read(id);
    const { published, publishedAt, ...rest } = previous;
    const history = published ? [{ date: publishedAt, version: published }, ...(rest.history || [])].slice(0, 12) : rest.history;
    localStorage.setItem(prefix + id, JSON.stringify({
      ...rest, status, history, draft: previous.draft ?? version ?? published, updatedAt: new Date().toISOString()
    }));
  }
  return { read, list, write, discardDraft, deleteDraft, hosted, setStatus, load, loadAdminList };
})();

/* [NEW] Browser-local mock media storage used by the editor and lesson player. */
let courseVideoDatabase;
async function courseVideoAsset(id, file) {
  courseVideoDatabase ||= new Promise((resolve, reject) => {
    const open = indexedDB.open('aotms-lesson-videos', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('videos');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => { courseVideoDatabase = null; reject(open.error); };
  });
  const db = await courseVideoDatabase;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('videos', file ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('videos');
    const request = file ? store.put(file, id) : store.get(id);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

const courseContentIcons = {
  Learning: { book: 'Book', lesson: 'Lesson', code: 'Code', quiz: 'Quiz' },
  'Course facts': { clock: 'Time', calendar: 'Calendar', language: 'Language' },
  Achievement: { check: 'Check', target: 'Target', award: 'Certificate' },
  Resources: { file: 'File', download: 'Download', link: 'Link', video: 'Video' },
  'Help and access': { info: 'Information', warning: 'Warning', help: 'Help', lock: 'Lock' }
};

const courseBlockTypes = {
  paragraph: 'Paragraph', heading: 'Subheading', bullets: 'Bullet list', numbered: 'Numbered list',
  checklist: 'Checklist', separator: 'Separator', dotted: 'Dotted separator',
  quote: 'Quote / testimonial', callout: 'Callout', table: 'Table', image: 'Image',
  video: 'Video', file: 'Downloadable file', button: 'Button / link', faq: 'FAQ', related: 'Related course'
};

const courseLayoutOptions = {
  alignment: ['', 'left', 'center', 'right'],
  spacing: ['', 'compact', 'spacious'],
  tone: ['', 'accent', 'muted']
};

const courseText = (value) => typeof value === 'string' ? value.trim() : '';
const courseLines = (value) => Array.isArray(value) ? value.map(courseText).filter(Boolean) : [];

function safeCourseUrl(value, allowRelative = false) {
  const text = courseText(value);
  if (allowRelative && /^(?:\.\.?\/|\/)(?!\/)/.test(text) && !/[\\\u0000-\u001f]/.test(text)) return text;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function courseVideoEmbed(value) {
  const safe = safeCourseUrl(value);
  if (!safe) return '';
  const url = new URL(safe);
  /* [NEW] Cloudflare Stream iframe and manifest links, including signed tokens. */
  if (url.protocol === 'https:' && /(^|\.)(cloudflarestream\.com|videodelivery\.net)$/.test(url.hostname)) {
    const token = url.pathname.split('/').filter(Boolean)[0];
    if (token && /^[\w.-]+$/.test(token)) { url.pathname = '/' + token + '/iframe'; return url.href; }
  }
  // [NEW] Convert Drive share links to the existing iframe player's preview URL.
  if (url.hostname === 'drive.google.com') {
    const file = url.pathname.match(/^\/file\/d\/([\w-]+)(?:\/|$)/)?.[1] || url.searchParams.get('id');
    return /^[\w-]+$/.test(file || '') ? 'https://drive.google.com/file/d/' + file + '/preview' : '';
  }
  const youtube = ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname);
  const id = url.hostname === 'youtu.be' ? url.pathname.slice(1)
    : youtube ? (url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)$/)?.[1]) : '';
  if (id && /^[\w-]{11}$/.test(id)) return 'https://www.youtube-nocookie.com/embed/' + id;
  const vimeo = ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(url.hostname) && url.pathname.match(/^\/(?:video\/)?(\d+)$/);
  return vimeo ? 'https://player.vimeo.com/video/' + vimeo[1] : '';
}

function courseHostedVideo(value) {
  const url = safeCourseUrl(value);
  if (!url) return '';
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && /\.(mp4|webm)$/i.test(parsed.pathname) ? parsed.href : ''; // [CHANGED]
}

function courseLessonVideoSource(lesson) {
  if (lesson.privateVideoId || lesson.streamVideoId || lesson.videoAsset) return 'private';
  if (courseHostedVideo(lesson.video)) return 'url';
  const embed = courseVideoEmbed(lesson.video);
  if (!embed) return '';
  const host = new URL(embed).hostname;
  if (host === 'www.youtube-nocookie.com') return 'youtube';
  if (host === 'player.vimeo.com') return 'vimeo';
  if (host === 'drive.google.com') return 'drive';
  return 'cloudflare';
}

function normalizeCourseBlocks(values) {
  if (!Array.isArray(values)) return [];
  return values.filter((block) => block && Object.hasOwn(courseBlockTypes, block.type)).map((block) => ({
    type: block.type, text: courseText(block.text), label: courseText(block.label),
    url: courseText(block.url), alt: courseText(block.alt), icon: courseText(block.icon),
    alignment: courseLayoutOptions.alignment.includes(block.alignment) ? block.alignment : '',
    spacing: courseLayoutOptions.spacing.includes(block.spacing) ? block.spacing : '',
    tone: courseLayoutOptions.tone.includes(block.tone) ? block.tone : ''
  }));
}

/* [CHANGED] Lesson types share one schema in the student and admin renderer. */
const courseLessonTypes = { video: 'Video', article: 'Reading', pdf: 'Document', code: 'Coding exercise', quiz: 'Practice quiz', exam: 'Final exam' };

function normalizeCourseAssessment(value) {
  const number = (input, min, max, fallback) =>
    Number.isInteger(input) && input >= min && input <= max ? input : fallback;
  return {
    numericErrors: Object.fromEntries(['count','minutes','pass','attempts'].flatMap((key) => {
      const raw = value?.numericErrors?.[key];
      return raw === undefined ? [] : [[key, String(raw)]];
    })), // [NEW] Invalid settings remain visible in drafts and block publication.
    fullscreen: value?.fullscreen !== false,
    feedback: ['after','never'].includes(value?.feedback) ? value.feedback : 'after',
    count: number(value?.count, 0, 500, 0),
    minutes: number(value?.minutes, 0, 300, 0),
    pass: number(value?.pass, 0, 100, 70),
    attempts: number(value?.attempts, 0, 100, 0),
    instructions: courseText(value?.instructions),
    questions: Array.isArray(value?.questions) ? value.questions.slice(0, 500).map((question) => ({
      text: courseText(question?.text),
      choices: Array.isArray(question?.choices) ? question.choices.slice(0, 4).map(courseText)
        .filter((_, index, choices) => choices.slice(index).some(Boolean)) : [],
      correct: number(question?.correct, 0, 3, -1),
      explanation: courseText(question?.explanation)
    })) : []
  };
}

function courseLessonContentOrder(lesson) {
  const isType = (type) => typeof type === 'string' && Object.hasOwn(courseLessonTypes, type);
  const primary = isType(lesson.type) ? lesson.type
    : lesson.video || lesson.videoAsset || lesson.privateVideoId || lesson.streamVideoId ? 'video' : lesson.text || !lesson.resources?.length ? 'article' : 'pdf';
  const supporting = Array.isArray(lesson.supportingTypes) ? lesson.supportingTypes.filter((type) =>
    isType(type) && type !== 'quiz' && type !== 'exam') : [];
  if (lesson.video || lesson.videoAsset || lesson.privateVideoId || lesson.streamVideoId) supporting.push('video');
  if (lesson.text) supporting.push('article');
  if (lesson.resources?.length) supporting.push('pdf');
  if (lesson.code && (lesson.code.instructions || lesson.code.starter || lesson.code.sampleTests?.length || lesson.code.hiddenTests?.length)) supporting.push('code');
  return [...new Set([primary, ...supporting])];
}

function normalizeCourseCurriculum(input) {
  if (!Array.isArray(input)) return null;
  return input.map((module, mi) => ({
    id: courseText(module?.id) || 'legacy-module-' + mi, // [NEW] Preserved across reorder and rename.
    title: courseText(module?.title),
    requiredForCertificate: module?.requiredForCertificate ?? null,
    lessons: Array.isArray(module?.lessons) ? module.lessons.map((lesson, li) => ({
      id: courseText(lesson?.id) || 'legacy-lesson-' + mi + '-' + li,
      requiredForCertificate: lesson?.requiredForCertificate ?? null,
      title: courseText(lesson?.title), text: courseText(lesson?.text), video: courseText(lesson?.video),
      type: courseLessonContentOrder(lesson || {})[0],
      supportingTypes: courseLessonContentOrder(lesson || {}).slice(1),
      // [NEW] Preserve draft input and the mock upload reference without saving blob URLs.
      durationInput: courseText(String(lesson?.durationInput ?? lesson?.minutes ?? 0)),
      videoSource: ['cloudflare', 'private', 'upload', 'youtube', 'vimeo', 'drive', 'url'].includes(lesson?.videoSource) ? lesson.videoSource : '',
      videoState: ['uploading','processing','ready','failed'].includes(lesson?.videoState) ? lesson.videoState : '',
      poster: courseText(lesson?.poster),
      blocks: normalizeCourseBlocks(lesson?.blocks),
      code: { language: ['python', 'javascript', 'c', 'cpp', 'java'].includes(lesson?.code?.language) ? lesson.code.language : 'python',
        description: courseText(lesson?.code?.description),
        instructions: courseText(lesson?.code?.instructions), starter: typeof lesson?.code?.starter === 'string' ? lesson.code.starter : '',
        inputFormat: courseText(lesson?.code?.inputFormat),
        outputFormat: courseText(lesson?.code?.outputFormat),
        constraints: courseText(lesson?.code?.constraints),
        expected: courseText(lesson?.code?.expected), input: courseText(lesson?.code?.input),
        sampleTests: Array.isArray(lesson?.code?.sampleTests) ? lesson.code.sampleTests : [],
        hiddenTests: Array.isArray(lesson?.code?.hiddenTests) ? lesson.code.hiddenTests : [] },
      videoAsset: typeof lesson?.videoAsset === 'string' && /^[\w-]+$/.test(lesson.videoAsset) ? lesson.videoAsset : '',
      privateVideoId: typeof lesson?.privateVideoId === 'string' && /^[a-f0-9-]{36}$/i.test(lesson.privateVideoId) ? lesson.privateVideoId : '',
      streamVideoId: typeof lesson?.streamVideoId === 'string' && /^[a-f0-9]{32}$/i.test(lesson.streamVideoId) ? lesson.streamVideoId : '',
      assessment: normalizeCourseAssessment(lesson?.assessment),
      captions: courseText(lesson?.captions), minutes: Number.isInteger(lesson?.minutes) && lesson.minutes > 0 ? lesson.minutes : 0,
      resources: Array.isArray(lesson?.resources) ? lesson.resources.map((resource) => ({
        label: courseText(resource?.label), url: courseText(resource?.url), download: Boolean(resource?.download),
        privateDocumentId: courseText(resource?.privateDocumentId),
        asset: courseText(resource?.asset), mime: courseText(resource?.mime),
        mode: ['read','download','both'].includes(resource?.mode) ? resource.mode : resource?.download ? 'download' : 'both'
      })) : [], // [CHANGED] Do not silently delete incomplete document rows.
      sample: Boolean(lesson?.sample)
    })) : []
  }));
}

const pythonDefaults = {
  title: 'Python for Beginners',
  intro: 'Write your first Python program, practice with small exercises, and build a number-guessing game.',
  facts: ['Beginner', 'Self-paced outline', 'Programming'],
  price: 599,
  duration: '307 minutes estimated',
  coverLabel: 'Python example',
  cover: 'for step in range(1, 4):\n    print(f"Step {step}")',
  outcomes: [
    'Use variables to store numbers and text.',
    'Make decisions with conditions and repeat work with loops.',
    'Organize items in lists and look up values in dictionaries.',
    'Write reusable functions and combine them in a small game.',
    'Use input validation to handle unexpected guesses.',
    'Read simple error messages and test edge cases.'
  ],
  requirements: 'Access to a computer with an internet connection.\nNo prior programming experience is needed. Use Python 3 on your computer or a browser-based Python editor for the exercises.',
  description: 'Start with short programs you can read in one sitting. Each module builds toward a game that accepts input, responds to guesses, and keeps running until the player wins.',
  includes: ['Video lessons', 'Reading articles', 'Downloadable resources', 'Practice quizzes and a mini-project', 'Certificate of completion'],
  includeItems: [
    { text:'Video lessons', icon:'video' }, { text:'Reading articles', icon:'book' },
    { text:'Downloadable resources', icon:'download' }, { text:'Practice quizzes and a mini-project', icon:'quiz' },
    { text:'Certificate of completion', icon:'award' }
  ],
  audience: ['Beginners writing their first Python program.', 'Learners who want structured practice with loops, functions, and basic data structures.', 'Anyone who wants to build and test a small command-line game.']
};

function defaultCourseInformation(id, record, legacyDraft) {
  const source = id === 'python-for-beginners' ? pythonDefaults : courseDetails.get(id);
  return {
    ...source,
    title: legacyDraft?.name ?? source?.title ?? record?.name ?? '',
    price: legacyDraft?.price ?? source?.price ?? (record?.price ? Number(record.price.replace(/[^\d.]/g, '')) : null),
    language: source ? 'English' : '',
    prerequisiteMode: source?.requirements ? 'required' : '',
    facts: source?.facts ?? ['', '', record?.category || ''],
    audience: source?.audience ?? (source ? [
      id === 'aptitude-mock-series'
        ? 'Learners preparing for aptitude tests or looking for structured practice.'
        : 'Learners interested in ' + source.title + ' who want to practice with short examples.'
    ] : []),
    includes: source?.includes ?? (source?.modules ? [
      'Sample lesson with a worked answer',
      source.modules.length + ' proposed modules with practice activities'
    ] : [])
  };
}

const courseSectionNames = {
  jumps: 'On this page', outcomes: 'What you’ll learn', topics: 'Related topics', includes: 'This course includes',
  curriculum: 'Course content', requirements: 'Requirements', description: 'Description', audience: 'Who this course is for',
  resources: 'Learning resources', related: 'Courses to take next', instructor: 'Instructors', additional: 'Additional sections'
};
const courseJumpTargets = {
  pythonOutcomes:'Learning outcomes', pythonCurriculum:'Curriculum', pythonRequirements:'Requirements',
  courseDescription:'Description', pythonAudience:'Audience', pythonResources:'Learning resources',
  courseRelated:'Courses to take next', pythonInstructors:'Instructors', courseIncluded:'Included items'
};

function courseTopicUrl(value) {
  const url = courseText(value);
  return (url.startsWith('#') && Object.hasOwn(courseJumpTargets, url.slice(1))) ||
    /^course\.html\?course=[a-z0-9-]+$/.test(url) ? url : safeCourseUrl(url, true);
}

function courseImageSource(value) {
  const source = courseText(value);
  if (source.length <= 350000 && /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+={0,2}$/i.test(source)) return source;
  return safeCourseUrl(source, true);
}

function normalizeCourseInformation(source = {}) {
  const text = courseText;
  const price = source.price;
  const optional = ['outcomes', 'requirements', 'description', 'audience', 'includes', 'instructor', 'jumps', 'resources', 'related', 'topics'];
  const enrollment = ['open', 'closed', 'coming-soon'].includes(source.enrollment) ? source.enrollment : '';
  const access = ['free', 'paid'].includes(source.access) ? source.access : price > 0 ? 'paid' : '';
  return {
    title: text(source.title), subtitle: text(source.subtitle), intro: text(source.intro),
    facts: [0, 1, 2].map((index) => text(source.facts?.[index])),
    level: text(source.level), compareAtPrice: Number(source.compareAtPrice) || null,
    extraFacts: courseLines(source.extraFacts),
    hiddenFacts: ['fact-0', 'fact-1', 'fact-2', 'language', 'duration'].filter((key) =>
      Array.isArray(source.hiddenFacts) && source.hiddenFacts.includes(key)),
    language: text(source.language), duration: text(source.duration), prerequisiteMode: text(source.prerequisiteMode),
    access, enrollment, price: access === 'free' ? 0 : typeof price === 'number' && Number.isFinite(price) && price >= 0 ? price : null,
    accessPeriod: ['lifetime', 'limited'].includes(source.accessPeriod) ? source.accessPeriod : '',
    accessDays: courseText(String(source.accessDays ?? '')), // [NEW] Keep invalid draft input for validation.
    accessTerms: text(source.accessTerms), support: text(source.support), supportLabel: text(source.supportLabel),
    heroImage: text(source.heroImage),
    coverLabel: text(source.coverLabel), cover: text(source.cover), featuredImage: text(source.featuredImage),
    catalogueImage: text(source.catalogueImage),
    imageAlt: text(source.imageAlt), sampleVideo: text(source.sampleVideo), sampleCaptions: text(source.sampleCaptions),
    outcomes: courseLines(source.outcomes), requirements: text(source.requirements), description: text(source.description),
    audience: courseLines(source.audience), includes: courseLines(source.includes),
    lecturerIds: [...new Set(courseLines(source.lecturerIds))].slice(0, 20),
    lecturers: Array.isArray(source.lecturers) ? source.lecturers.map((item) => ({
      id: text(item?.id), name: text(item?.name), title: text(item?.title), department: text(item?.department),
      bio: text(item?.bio), photoUrl: text(item?.photoUrl), profileUrl: text(item?.profileUrl)
    })).filter((item) => item.id && item.name).slice(0, 20) : [],
    includeItems: Array.isArray(source.includeItems) ? source.includeItems.map((item) => ({
      text: text(item?.text), icon: text(item?.icon)
    })).filter((item) => item.text) : null,
    topicLinks: Array.isArray(source.topicLinks) ? source.topicLinks.map((item) => ({ label:text(item?.label), url:text(item?.url) })) : null,
    resources: Array.isArray(source.resources) ? source.resources.map((item) => ({
      label: text(item?.label), url: text(item?.url), download: Boolean(item?.download)
    })) : null,
    jumpLinks: Array.isArray(source.jumpLinks) ? source.jumpLinks.map((item) => ({
      label: text(item?.label), target: text(item?.target)
    })).filter((item) => Object.hasOwn(courseJumpTargets, item.target)) : null,
    relatedCourses: Array.isArray(source.relatedCourses) ? [...new Set(courseLines(source.relatedCourses))] : null,
    sectionOrder: [...new Set(courseLines(source.sectionOrder).filter((key) => Object.hasOwn(courseSectionNames, key)))],
    instructor: text(source.instructor), instructorBio: text(source.instructorBio), instructorPhoto: text(source.instructorPhoto),
    instructorLink: text(source.instructorLink), curriculum: normalizeCourseCurriculum(source.curriculum),
    certificateTemplate: source.certificateTemplate ? structuredClone(source.certificateTemplate) : null,
    completion: { quizzes: source.completion?.quizzes !== false, exam: source.completion?.exam !== false,
      certificate: Boolean(source.completion?.certificate) }, // [NEW]
    descriptionBlocks: normalizeCourseBlocks(source.descriptionBlocks),
    sections: Array.isArray(source.sections) ? source.sections.map((section) => ({
      title: text(section?.title), hidden: Boolean(section?.hidden), blocks: normalizeCourseBlocks(section?.blocks),
      tone: courseLayoutOptions.tone.includes(section?.tone) ? section.tone : '',
      spacing: courseLayoutOptions.spacing.includes(section?.spacing) ? section.spacing : ''
    })) : [],
    hidden: optional.filter((key) => Array.isArray(source.hidden) && source.hidden.includes(key))
  };
}

/* [NEW] Structured issues point at a module and, when applicable, a lesson. */
function courseCurriculumIssues(curriculum, hasBuiltInCurriculum) {
  const issues = [];
  (curriculum || []).forEach((module, moduleIndex) => {
    const add = (problem, lessonIndex) => {
      const label = 'Module ' + (moduleIndex + 1) + ' (' + (module.title || 'Untitled') + ')' + (lessonIndex === undefined ? '' : ' > Lesson ' + (lessonIndex + 1) + ' (' + (module.lessons[lessonIndex].title || 'Untitled') + ')'); // [CHANGED]
      issues.push({ section: 'curriculum', message: label + ': ' + problem, moduleIndex, lessonIndex });
    };
    if (!module.title) add('title missing');
    if (!module.lessons.length) add('add at least one lesson');
    module.lessons.forEach((lesson, index) => {
      if (!lesson.title) add('title missing', index);
      if (!/^\d+$/.test(String(lesson.durationInput ?? lesson.minutes)) ||
          !Number.isSafeInteger(Number(lesson.durationInput ?? lesson.minutes))) add('duration must be a whole number of minutes', index);
      const hasVideo = Boolean(lesson.video || lesson.videoAsset || lesson.privateVideoId || lesson.streamVideoId);
      const types = courseLessonContentOrder(lesson); // [NEW]
      if (types.includes('video') && !hasVideo) add('video missing', index);
      const selectedSource = lesson.videoSource === 'upload' ? 'private' : lesson.videoSource;
      if (types.includes('video') && hasVideo && selectedSource && selectedSource !== courseLessonVideoSource(lesson)) {
        add('video does not match the selected source', index);
      }
      if (types.includes('video') && ['uploading','processing','failed'].includes(lesson.videoState)) add('video is ' + lesson.videoState + '; choose a ready video', index);
      if (lesson.video && !(courseVideoEmbed(lesson.video) || courseHostedVideo(lesson.video))) add('video link is invalid', index);
      if (lesson.captions && !safeCourseUrl(lesson.captions, true)) add('captions or transcript link is invalid', index);
      if (types.includes('pdf') && !lesson.resources.length) add('document missing', index);
      if (lesson.resources.some((r) => !r.label || (!r.asset && !safeCourseUrl(r.url, true)))) add('document title or file/link missing', index);
      if (types.includes('article') && !lesson.text && !lesson.blocks?.length) add('reading content missing', index);
      if (types.includes('code') && (!lesson.code?.instructions || !lesson.code?.starter)) add('coding instructions or starter code missing', index);
      if (['quiz', 'exam'].includes(lesson.type)) {
        const { questions, count } = lesson.assessment;
        if (Object.keys(lesson.assessment.numericErrors || {}).length) add('assessment settings need valid whole numbers', index);
        if (lesson.type === 'exam' && (moduleIndex !== curriculum.length - 1 || index !== module.lessons.length - 1)) add('move the final exam to the end of the course', index);
        if (!questions.length || count > questions.length || questions.some((question) =>
          !question.text || question.choices.length < 2 || question.choices.some((choice) => !choice) ||
          question.correct < 0 || question.correct >= question.choices.length)) add('complete the questions and correct answers', index);
      }
    });
  });
  return issues;
}

// [NEW] A student walkthrough of each lesson type using the normal course schema.
function lessonTypesSampleCourse() {
  const question = (text, correct, incorrect) => ({ text, choices: [incorrect, correct], correct: 1 });
  const questions = [
    question('Which Python function displays text?', 'print()', 'show()'),
    question('What does 2 + 2 evaluate to?', '4', '5'),
    question('Which punctuation surrounds a Python string?', 'Quotation marks', 'Square brackets'),
    question('What does the Run button do?', 'Executes the code', 'Downloads the course'),
    question('Which lesson type lets you download a worksheet?', 'Document', 'Final exam'),
    question('What does a practice quiz help you do?', 'Check your understanding', 'Change your course price')
  ];
  return normalizeCourseInformation({
    title: 'Student Test Course: All Lesson Types',
    intro: 'Try every lesson format and check your progress as a student.',
    facts: ['Beginner', 'Self-paced', 'Programming'],
    language: 'English', price: 0, access: 'free', enrollment: 'open', accessPeriod: 'lifetime',
    description: 'Play a video, read a short lesson, open a worksheet, run Python and JavaScript, take a practice quiz, and finish with a randomized exam.',
    outcomes: ['Try each lesson format.', 'Submit a quiz and a fullscreen exam.'],
    audience: ['Anyone testing the student learning page.'],
    prerequisiteMode: 'none', instructor: '',
    curriculum: [
      { id: 'tour', title: 'Explore lesson formats', lessons: [
        { id: 'video', title: 'Video: Test playback', type: 'video', minutes: 1, videoSource: 'url',
          video: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
          text: 'Press Play. Check that you can pause, seek, and enter fullscreen.' },
        { id: 'reading', title: 'Reading: Your first Python output', type: 'article', minutes: 2,
          text: 'A Python string is text inside quotation marks. Use print() to display it. In the coding lesson, try print("Hello world").' },
        { id: 'document', title: 'Document: Read or download the worksheet', type: 'pdf', minutes: 2,
          resources: [{ label: 'Test course worksheet', url: '../../shared/assets/lesson-types-worksheet.txt', mode: 'both' }] }
      ] },
      { id: 'practice', title: 'Practice and check your understanding', lessons: [
        { id: 'python', title: 'Coding: Python Hello world', type: 'code', minutes: 3,
          code: { language: 'python', instructions: 'Wrap the string in print(...) and press Run.', starter: '"Hello world"', expected: 'Hello world' } },
        { id: 'javascript', title: 'Coding: JavaScript Hello world', type: 'code', minutes: 3,
          code: { language: 'javascript', instructions: 'Wrap the string in console.log(...) and press Run.', starter: '"Hello world"', expected: 'Hello world' } },
        { id: 'quiz', title: 'Practice quiz: Three fixed questions', type: 'quiz', minutes: 3,
          assessment: { questions: questions.slice(0, 3), pass: 66, feedback: 'after' } },
        { id: 'exam', title: 'Final exam: Three questions from a bank of six', type: 'exam', minutes: 5,
          assessment: { questions, count: 3, minutes: 5, pass: 66, fullscreen: true, feedback: 'never' } }
      ] }
    ]
  });
}

function coursePublicationIssues(course, hasBuiltInCurriculum) {
  const issues = [];
  const add = (section, condition, message) => { if (condition) issues.push({ section, message }); };
  add('course details', !course.title || !course.intro, 'Enter a title and short introduction.');
  add('course details', !course.facts[0] || !course.facts[1] || !course.language, 'Enter the level, delivery format, and language.');
  add('price and enrollment', !course.access || !course.enrollment, 'Choose an access type and enrollment status.');
  add('price and enrollment', course.access === 'paid' && !(course.price > 0), 'Enter a price greater than zero for paid access.');
  add('price and enrollment', course.support && !safeCourseUrl(course.support), 'Enter a valid support URL.');
  add('course cover', course.featuredImage && (!courseImageSource(course.featuredImage) || !course.imageAlt), 'Provide a valid featured image URL and alternative text.');
  add('course cover', course.catalogueImage && !courseImageSource(course.catalogueImage), 'Provide a valid catalogue card image.');
  add('course details', course.heroImage && !courseImageSource(course.heroImage), 'Provide a valid background image.');
  add('related topics', !course.hidden.includes('topics') && course.topicLinks?.some((item) => !item.label || !courseTopicUrl(item.url)), 'Give each topic a label and a valid URL.');
  add('learning resources', !course.hidden.includes('resources') && course.resources?.some((item) => !item.label || !safeCourseUrl(item.url, true)), 'Give each resource a label and a valid URL.');
  add('on this page', !course.hidden.includes('jumps') && course.jumpLinks?.some((item) => !item.label), 'Give each jump link a label.');
  add('course cover', course.sampleVideo && !(courseVideoEmbed(course.sampleVideo) || courseHostedVideo(course.sampleVideo)), 'Use a Cloudflare Stream, YouTube, Vimeo, or hosted video link.'); // [CHANGED]
  add('course cover', course.sampleCaptions && !safeCourseUrl(course.sampleCaptions, true), 'Enter a valid captions or transcript link.');
  if (course.instructorPhoto || course.instructorLink) {
    add('instructor', [course.instructorPhoto, course.instructorLink].some((value) => value && !safeCourseUrl(value, true)), 'Enter valid instructor image and profile URLs.');
  }
  if (course.enrollment === 'open') {
    add('description', !course.description && !course.descriptionBlocks.some((block) => block.text), 'Describe what the course covers.');
    add('learning outcomes', !course.outcomes.length || course.hidden.includes('outcomes'), 'Show at least one learning outcome.');
    add('intended audience', !course.audience.length || course.hidden.includes('audience'), 'Describe who should take this course.');
    add('requirements', !['none','required'].includes(course.prerequisiteMode) || (course.prerequisiteMode === 'required' && !course.requirements), 'Specify whether prerequisites apply.');
    add('curriculum', !(course.curriculum?.length || (course.curriculum === null && hasBuiltInCurriculum)), 'Add at least one module with a lesson before opening enrollment.');
    add('course details', !course.duration && !course.curriculum?.some((module) => module.lessons.some((lesson) => lesson.minutes)), 'Enter estimated study time or lesson durations.');
  }
  add('price and enrollment', course.accessPeriod === 'limited' &&
    (!/^\d+$/.test(course.accessDays) || !Number.isSafeInteger(Number(course.accessDays)) || Number(course.accessDays) < 1),
  'Access period: enter a positive whole number of days.'); // [NEW]
  issues.push(...courseCurriculumIssues(course.curriculum, hasBuiltInCurriculum)); // [CHANGED]
  const shownSections = course.sections.filter((section) => !section.hidden);
  add('additional sections', shownSections.some((section) => !section.title || !section.blocks.length), 'Give each visible section a title and at least one block.');
  const validateBlocks = (blocks, section) => {
    for (const block of blocks) {
      if (['video','image','file','button','related'].includes(block.type)) {
        const valid = block.type === 'video' ? courseVideoEmbed(block.url) && safeCourseUrl(block.alt, true)
          : block.type === 'related' ? /^[a-z0-9-]+$/.test(block.url)
          : safeCourseUrl(block.url, true);
        add(section, !valid || (block.type === 'image' && !block.alt) ||
          (['file','button','related'].includes(block.type) && !block.label), 'Complete the media or link block and its accessible label.');
      }
      if (block.type === 'faq') add(section, !block.label || !block.text, 'Add a question and answer for each FAQ.');
    }
  };
  if (!course.hidden.includes('description')) validateBlocks(course.descriptionBlocks, 'description');
  shownSections.forEach((section) => validateBlocks(section.blocks, 'additional sections'));
  return issues;
}

if (typeof module === 'object' && module.exports) {
  module.exports = { normalizeCourseInformation, coursePublicationIssues, lessonTypesSampleCourse };
}
