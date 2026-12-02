const courseDetails = new Map([
  ['data-structures', {
    title: 'Data Structures Basics',
    intro: 'Learn how arrays, stacks, queues, and hash maps organize data, and choose the right structure for a problem.',
    facts: ['Intermediate', 'Recorded video', 'Programming'],
    price: 799,
    coverLabel: 'Stack example',
    cover: 'stack = ["home", "courses"]\nstack.pop()  # "courses"',
    outcomes: [
      'Compare common list operations and their costs.',
      'Use stacks and queues to process items in different orders.',
      'Use sets and hash maps to find and count items.',
      'Choose a data structure for a small practical problem.'
    ],
    modules: [
      ['Stacks and queues', 'Trace last-in, first-out behavior', 'Compare stacks with first-in, first-out queues'],
      ['Arrays and linked lists', 'Compare indexed access with node traversal', 'Trace insertion and removal'],
      ['Sets and hash maps', 'Test for membership', 'Count how often values appear'],
      ['Trees and complexity', 'Read a simple tree', 'Compare constant, linear, and logarithmic work'],
      ['Practice project', 'Model browser history with stacks', 'Test back and forward navigation']
    ],
    requirements: 'Be comfortable with variables, loops, and simple functions. Examples use Python 3.',
    description: 'Trace operations by hand, then use small Python examples to compare how different structures store and retrieve data. The proposed project uses stacks to model browser history.',
    preview: {
      title: 'Which item leaves the stack first?',
      intro: 'A stack removes the most recently added item first. In Python, pop() removes and returns the last item in a list by default.',
      code: 'history = ["home", "courses", "lesson"]\nprint(history.pop())',
      question: 'What does the program print, and what remains in the stack?',
      answer: 'It prints lesson. The stack still contains home and courses, in that order.'
    }
  }],
  ['web-basics', {
    title: 'Web Basics',
    intro: 'Build your first web page with HTML and CSS, then make it readable on phones and larger screens.',
    facts: ['Beginner', 'HTML and CSS', 'Web development'],
    price: 0,
    coverLabel: 'HTML and CSS example',
    cover: '<h1>Hello, web!</h1>\n\nh1 { color: teal; }',
    outcomes: [
      'Structure a page with headings, paragraphs, and links.',
      'Style text and spacing with CSS selectors and declarations.',
      'Use Flexbox and media queries to adapt a layout.',
      'Build and check a small page in a browser.'
    ],
    modules: [
      ['Your first HTML page', 'Recognize common HTML elements', 'Connect an HTML page to a stylesheet'],
      ['CSS and the box model', 'Write selectors and declarations', 'Apply margin, padding, and borders'],
      ['Layouts and responsive design', 'Arrange items with Flexbox', 'Use a media query for small screens'],
      ['Practice project', 'Build a one-page profile', 'Check it at desktop and phone widths']
    ],
    requirements: 'No prior coding experience is needed. Use a browser and a plain-text editor.',
    description: 'Start with the structure of a simple page, add styles, and adjust the layout for different screens. The proposed project brings those skills together in a one-page profile.',
    preview: {
      title: 'Style your first heading',
      intro: 'The HTML creates a heading. A CSS selector chooses which element a rule will style.',
      code: '<h1>Hello, web!</h1>\n\n<style>\n  h1 { color: teal; }\n</style>',
      question: 'Which element changes color, and what color will it be?',
      answer: 'The heading “Hello, web!” becomes teal because the h1 selector matches that heading.'
    }
  }],
  ['sql-essentials', {
    title: 'SQL Essentials',
    intro: 'Write queries that filter, summarize, and combine data in relational databases.',
    facts: ['Intermediate', 'Coding exercises', 'Databases'],
    price: 599,
    coverLabel: 'SQL example',
    cover: 'SELECT category, COUNT(*)\nFROM products\nGROUP BY category;',
    outcomes: ['Select and filter rows.', 'Group records and calculate totals.', 'Join related tables.', 'Check your results against sample data.'],
    modules: [
      ['Reading and filtering data', 'Predict the result of a WHERE filter', 'Select columns and sort rows'],
      ['Summarizing data', 'Calculate totals with aggregate functions', 'Group results by category'],
      ['Combining related tables', 'Match records using an inner join', 'Keep unmatched records with a left join']
    ],
    requirements: 'Familiarity with rows, columns, and tables is recommended.',
    description: 'Use a small relational dataset to answer questions with filtering, aggregation, and joins.',
    preview: {
      title: 'Which rows does WHERE keep?',
      intro: 'WHERE limits a query to rows that satisfy a condition.',
      code: 'SELECT name\nFROM products\nWHERE price >= 10;',
      question: 'Will a product priced at exactly 10 appear?',
      answer: 'Yes. The >= operator includes values equal to 10 as well as larger values.'
    }
  }],
  ['cloud-fundamentals', {
    title: 'Cloud Fundamentals',
    intro: 'Understand the building blocks of cloud systems and choose services for a simple application.',
    facts: ['Beginner', 'Final exam', 'Cloud'],
    price: 999,
    coverLabel: 'Cloud architecture example',
    cover: 'Browser → Application\n              ↳ Object storage\n              ↳ Database',
    outcomes: ['Explain cloud service models.', 'Distinguish compute, storage, and databases.', 'Identify basic access and cost considerations.', 'Sketch a simple cloud application.'],
    modules: [
      ['Cloud essentials', 'Choose storage for website images', 'Compare common cloud service models'],
      ['Compute, storage, and networking', 'Compare virtual machines and managed compute', 'Sketch how a request reaches an application'],
      ['Security and costs', 'Identify who manages access and data', 'Compare usage-based cost factors'],
      ['Final assessment', 'Review a sample architecture', 'Final exam practice']
    ],
    requirements: 'Basic familiarity with websites and files. The sample requires no cloud account.',
    description: 'Compare core cloud services using small scenarios and review when you would choose each service.',
    preview: {
      title: 'Where should public images live?',
      intro: 'Object storage is designed to store individual files, such as images, alongside their metadata.',
      code: 'Portfolio site\n  profile.jpg\n  project-banner.png',
      question: 'Which service fits this collection of files: object storage or a relational database?',
      answer: 'Object storage is a good fit for the image files. A relational database could store references and structured metadata.'
    }
  }],
  ['aptitude-mock-series', {
    title: 'Aptitude Mock Series',
    intro: 'Practice quantitative, logical reasoning, and verbal questions, then review your approach.',
    facts: ['All levels', 'Practice tests', 'Aptitude'],
    price: 0,
    coverLabel: 'Sample quantitative question',
    cover: 'Original price: 200\nDiscount: 15%\nFinal price: ?',
    outcomes: ['Work with percentages and ratios.', 'Recognize patterns and test reasoning.', 'Read short passages for evidence.', 'Review mistakes after timed practice.'],
    modules: [
      ['Quantitative aptitude', 'Calculate a percentage discount', 'Practice ratios and averages'],
      ['Logical reasoning', 'Recognize number patterns', 'Check conclusions against given facts'],
      ['Verbal aptitude', 'Identify the main idea of a passage', 'Practice interpreting words in context'],
      ['Mixed mock practice', 'Complete a timed mixed set', 'Review errors and plan revision']
    ],
    requirements: 'Basic arithmetic and a way to track time for timed practice.',
    description: 'Build familiarity with common aptitude questions before combining the topics in mixed practice.',
    preview: {
      title: 'Calculate a percentage discount',
      intro: 'A discount reduces the original price by a percentage of that original price.',
      code: 'Original price = 200\nDiscount rate = 15%',
      question: 'What is the final price?',
      answer: '170. The discount is 30, since 200 × 0.15 = 30.'
    }
  }],
  ['web-development-foundations', {
    title: 'Web Development Foundations',
    intro: 'Build a small website with semantic HTML, responsive CSS, and introductory JavaScript.',
    facts: ['Foundations', 'Web development', 'Project practice'],
    coverLabel: 'Web interaction example',
    cover: 'button.addEventListener("click", () => {\n  message.hidden = false;\n});',
    outcomes: ['Structure pages with semantic HTML.', 'Build layouts that adapt to screen size.', 'Respond to user actions with JavaScript.', 'Test a small website with a keyboard.'],
    modules: [
      ['Page structure', 'Choose a semantic element', 'Build a page with a heading and navigation'],
      ['Responsive styles', 'Set up a flexible layout', 'Test your layout on a narrow screen'],
      ['Browser interactions', 'Listen for a click', 'Update content in the document'],
      ['Website project', 'Combine structure, styling, and behavior', 'Review keyboard access']
    ],
    requirements: 'A browser and a plain-text or code editor.',
    description: 'Build a small, responsive site and add a simple interaction.',
    preview: {
      title: 'Choose a native control',
      intro: 'A button performs an action. A link usually navigates to another location.',
      code: '<button type="button">Show details</button>',
      question: 'Why use a button to reveal details on the same page?',
      answer: 'A native button communicates that it performs an action and supports keyboard activation.'
    }
  }],
  ['python-programming', {
    title: 'Python Programming',
    intro: 'Apply Python fundamentals to reusable functions, collections, file processing, and error handling.',
    facts: ['Programming', 'Python 3', 'Project practice'],
    coverLabel: 'Python function example',
    cover: 'def total(values):\n    return sum(values)',
    outcomes: ['Write functions with clear inputs and outputs.', 'Group and count values with dictionaries.', 'Read text files safely.', 'Handle expected errors and test edge cases.'],
    modules: [
      ['Functions and collections', 'Predict a function return value', 'Count entries using a dictionary'],
      ['Files and errors', 'Read a text file line by line', 'Handle a missing file'],
      ['Practice project', 'Summarize a small input file', 'Test empty and invalid inputs']
    ],
    requirements: 'Basic familiarity with Python variables, conditions, and loops.',
    description: 'Assemble small, reusable functions into a script that reads input and reports useful results.',
    preview: {
      title: 'Trace a return value',
      intro: 'The return statement gives the caller the result of a function.',
      code: 'def total(values):\n    return sum(values)\n\nprint(total([2, 3, 5]))',
      question: 'What will the program print?',
      answer: '10. The function returns the sum, then print displays that result.'
    }
  }]
]);

// These IDs match the demo enrollments listed on My Courses.
const demoEnrolledCourseIds = new Set(['web-development-foundations', 'python-for-beginners', 'python-programming', 'sql-essentials']);

function configureCourseAccess(page, slug, price) {
  let signedIn = false;
  try {
    signedIn = Boolean(sessionStorage.getItem('aotmsStudentName'));
  } catch {
    // Public course details remain available when browser storage is disabled.
  }
  const enrolled = signedIn && demoEnrolledCourseIds.has(slug);
  const paid = price > 0;
  page.querySelector('#pythonAccess').textContent =
    enrolled && paid ? 'You purchased this course' :
    enrolled ? 'In My Courses' : paid ? 'Paid course' : price === 0 ? 'Free course' : 'Course information';
  const priceLine = page.querySelector('#courseAccessPrice');
  priceLine.hidden = !paid;
  if (paid) priceLine.querySelector('strong').textContent = coursePriceFormatter.format(price);
  page.querySelector('#courseLifetimeAccess').hidden = !paid;

  const start = page.querySelector('#courseStart');
  start.hidden = false;
  start.href = 'learning.html?course=' + encodeURIComponent(slug) + (paid && !enrolled ? '&preview=1' : '');
  if (!enrolled) start.textContent = paid ? 'Preview course content' : 'Start course';

  const buy = page.querySelector('#courseBuy');
  buy.hidden = !paid || enrolled;
  const checkout = page.querySelector('#courseCheckout');
  buy.addEventListener('click', () => checkout.showModal());
  return enrolled;
}

function configureCourseShare(page, slug) {
  const button = page.querySelector('#courseShare');
  const status = page.querySelector('#courseShareStatus');
  const dialog = page.querySelector('#courseShareDialog');
  const copyField = dialog.querySelector('input');
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('course', slug);

  button.addEventListener('click', async () => {
    status.textContent = '';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: document.title, url: url.href });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url.href);
      status.textContent = 'Course link copied.';
    } catch {
      copyField.value = url.href;
      dialog.showModal();
      copyField.select();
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
  page.querySelector('#pythonInstructors p:last-child').remove();
  page.querySelector('#pythonResources').remove();
  page.querySelector('.python-jumps a[href="#pythonResources"]').remove();

  const poster = page.querySelector('.python-video-trigger');
  poster.removeAttribute('data-python-video');
  poster.setAttribute('data-python-preview', '');
  setText('.python-play', '▤');
  poster.lastElementChild.textContent = 'Preview a sample lesson';
  setText('#pythonPractice h2', 'Sample exercise');
  setText('#pythonPractice p', course.preview.question);
  setText('#pythonPractice button', 'Try the sample exercise');
  setText('.python-editor figcaption', course.coverLabel);
  setText('.python-editor pre code', course.preview.code);
  page.querySelector('.python-editor').setAttribute('aria-label', course.coverLabel);
  page.querySelector('.python-editor-output').remove();
  page.querySelector('#pythonAudience ul').replaceChildren(listItem(
    slug === 'aptitude-mock-series'
      ? 'Learners preparing for aptitude tests or looking for structured practice.'
      : `Learners interested in ${course.title} who want to practice with short examples.`
  ));
  const topics = page.querySelector('.python-topic-links').children;
  topics[0].textContent = course.facts[2];
  topics[1].textContent = 'Sample exercise';
  topics[2].remove();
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
