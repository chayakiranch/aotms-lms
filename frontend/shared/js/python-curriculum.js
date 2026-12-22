const pythonLearningSections = [
['Course Overview', [['Introduction to the Course', 'video', 4], ['Course Curriculum Overview', 'article', 6], ['Python Environment Setup', 'video', 7]]],
['Python Setup', [['Installing Python', 'video', 8], ['Running Python Code', 'video', 9], ['Notebook Resources', 'pdf', 3]]],
['Python Object and Data Structure Basics', [['Introduction to Python Data Types', 'video', 5], ['Numbers', 'video', 11], ['Variable Assignments', 'video', 8], ['Strings', 'video', 12], ['Quiz: Data Types', 'quiz', 10]]],
['Python Comparison Operators', [['Comparison Operators', 'video', 6], ['Chaining Comparisons', 'video', 7], ['Quiz: Comparisons', 'quiz', 5]]],
['Python Statements', [['If, Elif and Else', 'video', 12], ['For Loops', 'video', 9], ['While Loops', 'video', 8], ['Coding Exercise: Loops', 'code', 20]]],
['Methods and Functions', [['Methods', 'video', 6], ['Defining Functions', 'video', 14], ['Assignment: Functions', 'assignment', 30]]],
['Milestone Project 1', [['Project Overview', 'video', 5], ['Tic Tac Toe Walkthrough', 'video', 35]]],
['Object-Oriented Programming', [['Classes and Objects', 'video', 15], ['Inheritance', 'video', 10], ['Special Methods', 'video', 9]]],
['Modules and Packages', [['Pip and PyPI', 'video', 8], ['Modules vs Packages', 'article', 6]]],
['Errors and Exceptions Handling', [['Try, Except, Finally', 'video', 11], ['Quiz: Exceptions', 'quiz', 8]]],
];

const pythonPreviewVideo = {
  lessonId: '0-0',
  embed: 'https://www.youtube-nocookie.com/embed/JP7ITIXGpHk',
  link: 'https://video.cs50.io/JP7ITIXGpHk'
};

function populatePythonCurriculum(page, outline, courseIncludes) {
  const lessonTypes = { video: 'Video', article: 'Article', pdf: 'Document', code: 'Coding exercise', quiz: 'Quiz', assignment: 'Assignment' };
  const sharedPython = !outline;
  outline ??= pythonLearningSections.map(([name, entries], sectionIndex) => [
    name, entries.map(([title, type, minutes], lessonIndex) => [
      lessonTypes[type], title, minutes, `${sectionIndex}-${lessonIndex}` === pythonPreviewVideo.lessonId ? 'video' : undefined
    ])
  ]);
  const icons = { Video: '▶', Article: '☰', Document: '▤', 'Coding exercise': '‹/›', Quiz: '?', Exam: '✎', Assignment: '✎', Activity: '◇' }; // [CHANGED]
  const create = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const duration = (lessons) => lessons.reduce((total, lesson) => total + lesson[2], 0);
  const lessons = outline.flatMap(([, entries]) => entries);
  page.querySelector('#pythonCurriculum .python-section-heading p').textContent =
    `${sharedPython ? '' : 'Proposed outline · '}${outline.length} ${outline.length === 1 ? 'module' : 'modules'} · ${lessons.length} ${lessons.length === 1 ? 'lesson or activity' : 'lessons and activities'} · ${duration(lessons)} min estimated`;
  const modules = outline.map(([name, entries], index) => {
    const details = create('details');
    details.open = index === 0;
    const summary = create('summary');
    summary.append(create('span', name), create('small', `${entries.length} ${entries.length === 1 ? 'lesson' : 'lessons'} · ${duration(entries)} min`));
    const list = create('ul', '', 'python-lesson-list');
    for (const [type, title, minutes, target] of entries) {
      const row = create('li');
      const icon = create('span', icons[type], 'python-lesson-icon');
      icon.setAttribute('aria-hidden', 'true');
      const label = create('span');
      label.append(create('span', type + ': ', 'sr-only'), document.createTextNode(title));
      row.append(icon, label);
      if (target === 'video' || target === 'exercise') {
        const button = create('button', target === 'video' ? '▶ Preview' : 'Try exercise');
        button.type = 'button';
        button.setAttribute(target === 'video' ? 'data-python-video' : 'data-python-preview', '');
        row.append(button);
      } else if (target) {
        const link = create('a', type === 'Video' ? 'Watch & read' : 'Read');
        link.href = target;
        row.append(link);
      }
      row.append(create('small', `${minutes} min`, 'python-lesson-time'));
      list.append(row);
    }
    details.append(summary, list);
    return details;
  });
  page.querySelector('.python-modules').replaceChildren(...modules);
  const videos = lessons.filter(([type]) => type === 'Video').length;
  const articles = lessons.filter(([type]) => type === 'Article').length;
  const quizzes = lessons.filter(([type]) => type === 'Quiz').length;
  const downloads = page.querySelectorAll('#pythonResources a[download]').length;
  const included = courseIncludes ?? [
    ['▶', `${videos} video lessons in the curriculum`],
    ['▤', `${articles} reading articles`],
    ['↓', `${downloads} downloadable ${downloads === 1 ? 'resource' : 'resources'}`],
    ['?', `${quizzes} practice quizzes and a mini-project`],
    ['trophy', 'Certificate of completion']
  ];
  for (const list of page.querySelectorAll('[data-python-includes]')) {
    for (const [icon, text] of included) {
      const item = create('li');
      const mark = create('span', icon === 'trophy' ? '' : icon, 'python-lesson-icon');
      if (icon === 'trophy') {
        mark.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 1v6m-4 1h8"/></svg>';
      }
      mark.setAttribute('aria-hidden', 'true');
      item.append(mark, document.createTextNode(text));
      list.append(item);
    }
  }
}
