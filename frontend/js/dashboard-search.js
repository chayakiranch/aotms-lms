(() => {
  const wrap = document.querySelector('#siteSearchWrap');
  const button = document.querySelector('#siteSearchButton');
  const panel = document.querySelector('#siteSearchPanel');
  const input = document.querySelector('#siteSearchInput');
  const results = document.querySelector('#siteSearchResults');
  const caption = document.querySelector('#siteSearchCaption');
  const empty = document.querySelector('#siteSearchEmpty');
  const status = document.querySelector('#siteSearchStatus');
  if (!wrap || !button || !panel || !input || !results || !caption || !empty || !status) return;

  const pages = [
    ['Dashboard overview', 'Your learning space', 'dashboard.html', '◫', 'home overview progress'],
    ['My courses', 'Continue your enrolled courses', 'my-courses.html', '▤', 'learning enrolled course'],
    ['Web Development Foundations', 'Course · 68% complete', 'courses.html#course-web-basics', '</>', 'html css web development foundations'],
    ['Python Programming', 'Course · 32% complete', 'courses.html#course-python-for-beginners', 'Py', 'python programming code'],
    ['SQL Essentials', 'Course · 15% complete', 'courses.html#course-sql-essentials', 'DB', 'sql database essentials'],
    ['Python for Beginners', 'Course · Programming', 'courses.html#course-python-for-beginners', 'Py', 'beginner coding'],
    ['Data Structures Basics', 'Course · Programming', 'courses.html#course-data-structures', 'DS', 'algorithms programming'],
    ['Cloud Fundamentals', 'Course · Cloud', 'courses.html#course-cloud-fundamentals', '☁', 'cloud computing'],
    ['Aptitude Mock Series', 'Course · Practice tests', 'courses.html#course-aptitude-mock-series', '∑', 'aptitude assessment tests'],
    ['Web Basics', 'Course · HTML and CSS', 'courses.html#course-web-basics', '</>', 'web development html css'],
    ['All courses', 'Browse the course catalogue', 'courses.html', '▦', 'catalogue browse courses'],
    ['Study planner', 'Your weekly goals and activity', 'study-planner.html', '◷', 'plan schedule goals activity'],
    ['Certificates', 'View your earned certificates', 'certificates.html', '✧', 'certificate achievement award'],
    ['Settings', 'Manage your profile and preferences', 'settings.html', '⚙', 'account theme password'],
    ['Verify certificate', 'Open certificate lookup', 'verify.html', '✓', 'verification credential'],
    ['About AOTMS', 'How the learning platform works', 'index.html#about', 'i', 'about platform information'],
    ['Log in', 'Access your account', 'login.html', '↪', 'sign in account'],
    ['Create an account', 'Join AOTMS as a student', 'signup.html', '+', 'register signup student']
  ];

  const render = (query = '') => {
    const q = query.trim().toLowerCase();
    const matches = pages.filter(([title, detail, , , terms]) => `${title} ${detail} ${terms}`.toLowerCase().includes(q)).slice(0, 8);
    results.replaceChildren(...matches.map(([title, detail, href, icon]) => {
      const link = document.createElement('a');
      link.className = 'site-search-result';
      link.href = href;
      link.setAttribute('role', 'listitem');
      const badge = document.createElement('span');
      badge.className = 'site-search-result-icon';
      badge.setAttribute('aria-hidden', 'true');
      badge.textContent = icon;
      const copy = document.createElement('span');
      const name = document.createElement('b');
      const sub = document.createElement('small');
      name.textContent = title;
      sub.textContent = detail;
      copy.append(name, sub);
      const arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '→';
      link.append(badge, copy, arrow);
      return link;
    }));
    caption.textContent = q ? 'SEARCH RESULTS' : 'QUICK LINKS';
    empty.hidden = matches.length > 0;
    status.textContent = `${matches.length} ${matches.length === 1 ? 'result' : 'results'}`;
  };

  const setOpen = (open, restoreFocus = false) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      render(input.value);
      requestAnimationFrame(() => input.focus());
    } else if (restoreFocus) button.focus();
  };

  render();
  button.addEventListener('click', () => setOpen(panel.hidden));
  input.addEventListener('input', () => render(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      const first = results.querySelector('a');
      if (first) { event.preventDefault(); first.click(); }
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      results.querySelector('a')?.focus();
    }
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false, true);
  });
  document.addEventListener('click', (event) => {
    if (!panel.hidden && !wrap.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === 'Escape' && !panel.hidden) setOpen(false, true);
  });
})();
