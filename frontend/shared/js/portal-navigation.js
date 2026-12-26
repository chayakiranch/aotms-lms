const PortalNavigation = (() => {
  const frontend = new URL('../../', document.currentScript.src);

  function render(markup) {
    const template = document.createElement('template');
    template.innerHTML = markup;
    return template.content.firstElementChild;
  }

  function markCurrent(root, selector, attribute, current) {
    if (!current) return;
    for (const link of root.querySelectorAll(selector)) {
      if (link.getAttribute(attribute) === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  // Lucide outline icons are bundled locally. See the license in portal-icons.svg.
  const iconSprite = new URL('shared/assets/portal-icons.svg', frontend).href;
  function createIcon(name, className = '') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [key, value] of Object.entries({
      viewBox:'0 0 24 24', fill:'none', stroke:'currentColor', 'stroke-width':'1.8',
      'stroke-linecap':'round', 'stroke-linejoin':'round', 'aria-hidden':'true',
      focusable:'false', width:'1em', height:'1em'
    })) svg.setAttribute(key, value);
    svg.setAttribute('class', ('portal-icon ' + className).trim());
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', iconSprite + '#' + name);
    svg.append(use);
    return svg;
  }

  // Both portals use the same icon for the same destination.
  const navigationIcons = {
    overview:'layout-dashboard', courses:'book-open', 'browse-courses':'search',
    'my-courses':'library', 'study-planner':'calendar-days', compiler:'code-xml',
    certificates:'award', 'my-purchases':'receipt-text', support:'life-buoy',
    settings:'settings', categories:'grid-2x2', grading:'clipboard-check',
    learners:'users-round', moderation:'shield-check', orders:'receipt-text',
    plans:'package', coupons:'ticket', 'learner-log':'list-ordered', audit:'scroll-text'
  };

  function navigationIcon(key) {
    return createIcon(navigationIcons[key] || navigationIcons.overview);
  }

  function accountIcon(key) {
    const icons = {
      overview:navigationIcons.overview, courses:navigationIcons.courses,
      learners:navigationIcons.learners, certificates:navigationIcons.certificates,
      settings:navigationIcons.settings, audit:navigationIcons.audit,
      security:'shield-check', signout:'log-out', external:'external-link', close:'x'
    };
    return createIcon(icons[key] || icons.overview);
  }

  function decorateInterfaceIcons(root) {
    const glyphs = {
      '✓':'check', '✔':'check', '×':'x', '✦':'sparkles', '✧':'sparkles',
      '★':'award', '☆':'award', '◷':'clock-3', '▤':'library', '▦':'grid-2x2',
      '♙':'users-round', '♧':'award', '◇':'shield-check', '◈':'ticket',
      '⚙':'settings', '☑':'clipboard-check', '✎':'pencil', '◐':'sun',
      '↪':'log-out', '↩':'refresh-cw', '→':'arrow-right', '←':'chevron-left'
    };
    const stats = {
      '₹':'receipt-text', '⚡':'activity', '⌘':'code-xml', '⌕':'search'
    };
    root.querySelectorAll('[aria-hidden="true"]').forEach(node => {
      if (node.children.length) return;
      const glyph = node.textContent.trim();
      const name = glyphs[glyph] || (node.classList.contains('stat-icon') ? stats[glyph] : null);
      if (name) node.replaceChildren(createIcon(name));
    });
    const quickIcons = {
      'course.html':'plus', 'courses.html':'book-open', 'learners.html':'users-round',
      'orders.html':'receipt-text', 'certificates.html':'award'
    };
    root.querySelectorAll('.dash-quick-btn > span:first-child').forEach(node => {
      const page = node.parentElement.getAttribute('href')?.split('/').at(-1);
      if (quickIcons[page] && !node.querySelector('svg')) {
        node.setAttribute('aria-hidden', 'true');
        node.replaceChildren(createIcon(quickIcons[page]));
      }
    });
    root.querySelectorAll('.help-spark').forEach(node => {
      if (!node.querySelector('svg')) node.replaceChildren(createIcon('sparkles'));
    });
    const controls = [
      ['.site-search-button > svg, .site-search-field > svg', 'search'],
      ['.notification-button > svg', 'bell'],
      ['.theme-icon-sun', 'sun'], ['.theme-icon-moon', 'moon'],
      ['.sidebar-pin > svg, [data-sidebar-pin] > svg', 'pin']
    ];
    for (const [selector, name] of controls) {
      root.querySelectorAll(selector).forEach(svg => {
        if (!svg.classList.contains('portal-icon')) svg.replaceWith(createIcon(name, svg.getAttribute('class') || ''));
      });
    }
  }

  function decorateAccountIcons(root) {
    root.querySelectorAll('[data-account-icon]').forEach(node => {
      node.replaceChildren(accountIcon(node.dataset.accountIcon));
      node.setAttribute('aria-hidden', 'true');
    });
  }

  function groupNavigation(nav, groups, keyForLink) {
    if (!nav) return;
    const links = new Map([...nav.querySelectorAll('.student-nav-link')].map(link => [keyForLink(link), link]));
    const ordered = [];
    for (const [label, keys] of groups) {
      const members = keys.map(key => [key, links.get(key)]).filter(([, link]) => link);
      if (!members.length) continue;
      if (label) {
        const heading = document.createElement('span');
        heading.className = 'student-nav-label nav-group-label';
        heading.textContent = label;
        ordered.push(heading);
      }
      for (const [key, link] of members) {
        link.dataset.navKey = key;
        link.querySelector('.nav-icon').replaceChildren(navigationIcon(key));
        ordered.push(link);
        links.delete(key);
      }
    }
    ordered.push(...links.values());
    nav.replaceChildren(...ordered);
  }

  function addTopbarBreadcrumb(header, admin = false) {
    const overline = header.querySelector('.topbar-overline');
    const title = header.querySelector('h1')?.textContent;
    if (!overline || !title) return;
    const nav = document.createElement('nav');
    nav.className = 'portal-top-breadcrumb';
    nav.setAttribute('aria-label', 'Breadcrumb');
    const home = document.createElement('a');
    home.href = admin ? '/admin/html/index.html' : '/student/html/dashboard.html';
    home.textContent = 'Overview';
    const separator = document.createElement('span');
    separator.textContent = '/';
    separator.setAttribute('aria-hidden', 'true');
    const current = document.createElement('span');
    current.textContent = title;
    current.setAttribute('aria-current', 'page');
    if (/^(overview|dashboard)$/i.test(title)) nav.append(current);
    else nav.append(home, separator, current);
    overline.replaceWith(nav);
  }

  function setNavAlert(key, count = 0) {
    const link = document.querySelector('.student-nav-link[data-nav-key="' + key + '"]');
    if (!link) return;
    link.querySelector('.nav-alert-count')?.remove();
    link.classList.toggle('has-nav-alert', count > 0);
    const label = link.querySelector('.nav-label-copy')?.textContent || '';
    link.setAttribute('aria-label', count > 0 ? label + ', ' + count + ' pending' : label);
    if (count > 0) {
      const badge = document.createElement('span');
      badge.className = 'nav-alert-count';
      badge.setAttribute('aria-hidden', 'true');
      badge.textContent = count > 99 ? '99+' : String(count);
      link.append(badge);
    }
  }

  function setNotificationCount(button, count, admin = false) {
    if (!button) return;
    let badge = button.querySelector('.notification-count');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'notification-count';
      badge.setAttribute('aria-hidden', 'true');
      button.append(badge);
    }
    button.dataset.notificationCount = String(count);
    badge.hidden = count <= 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    button.setAttribute('aria-label', 'Open notifications' + (count > 0 ? ', ' + count + (admin ? ' pending alerts' : ' unread') : ''));
  }

  function setAdminLearnerView(activity) {
    const nav = document.querySelector('[data-rebuilt-admin-shell] .student-nav');
    if (!nav) return;
    for (const key of ['learners', 'learner-log']) {
      const link = nav.querySelector('[data-nav-key="' + key + '"]');
      const current = key === (activity ? 'learner-log' : 'learners');
      if (!link) continue;
      link.classList.toggle('active', current);
      if (current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  function sidebarPin(key, enabled, disabled, defaultPinned = false) {
    let pinned = defaultPinned;
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) pinned = saved === enabled;
    } catch { /* Use defaults. */ }
    return {
      pinned,
      store(value) {
        try { localStorage.setItem(key, value ? enabled : disabled); } catch { /* Keep the page state. */ }
      }
    };
  }

  function reflectPin(button, pinned, label) {
    button.setAttribute('aria-pressed', String(pinned));
    button.setAttribute('aria-label', pinned ? 'Unpin ' + label : 'Pin ' + label + ' open');
    button.title = button.getAttribute('aria-label');
  }

  function reflectDrawer(button, open, label) {
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', (open ? 'Close ' : 'Open ') + label);
  }

  // FIX: UI-001 — the student account button has no decorative chevron.
  const studentLayouts = {
    public: `<header class="site-header"><div class="site-header-inner">
    <a class="brand" href="index.html" aria-label="AOTMS home"><span class="nav-brand-logo"><img class="brand-wordmark" src="../../shared/assets/aotms-logo.png" width="720" height="183" alt="AOTMS Global Pvt. Ltd."><span class="nav-brand-emblem" aria-hidden="true"></span></span></a>
    <nav class="public-nav" aria-label="Main"><a href="index.html">Home</a><a href="courses.html">Courses</a><a href="verify.html">Verify certificate</a><a href="index.html#about">About</a></nav>
    <div class="header-actions"><button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to dark theme" title="Switch to dark theme"><svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg><svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.3 15.3A8.5 8.5 0 0 1 8.7 3.7 8.7 8.7 0 1 0 20.3 15.3Z"/></svg></button><a class="btn btn-ghost btn-sm" href="login.html">Log in</a><a class="btn btn-primary btn-sm" href="signup.html">Get started</a></div>
    <details class="mobile-menu">
      <summary class="icon-btn" aria-label="Navigation menu">
        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
      </summary>
      <nav aria-label="Mobile navigation">
        <a href="index.html">Home</a>
        <a href="courses.html">Courses</a>
        <a href="verify.html">Verify certificate</a>
        <a href="index.html#about">About</a>
        <a href="login.html">Log in</a>
        <a href="signup.html">Get started</a>
      </nav>
    </details>
  </div></header>`,
    sidebar: `<aside class="student-sidebar" id="studentSidebar" aria-label="Student navigation">
      <div class="student-sidebar-head">
        <a class="student-brand" href="dashboard.html" aria-label="AOTMS dashboard">
          <img class="brand-icon" src="../../shared/assets/logo-icon.png" alt=""><span class="student-brand-copy"><span class="nav-brand-logo"><img class="brand-wordmark" src="../../shared/assets/aotms-logo.png" width="720" height="183" alt="AOTMS Global Pvt. Ltd."><span class="nav-brand-emblem" aria-hidden="true"></span></span></span>
        </a>
        <button class="sidebar-pin icon-btn" id="sidebarPin" type="button" aria-label="Pin sidebar open" aria-pressed="false" title="Pin sidebar open"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8l-1 5 4 4v2H5v-2l4-4-1-5Z"/><path d="M12 15v6"/></svg></button>
      </div>

      <div class="student-profile">
        <span class="student-avatar" id="sidebarAvatar" aria-hidden="true">S</span>
        <span class="student-profile-copy"><b id="sidebarName">Student</b><small>Student account</small></span>
        <span class="online-dot" aria-label="Online"></span>
      </div>

      <nav class="student-nav" aria-label="Dashboard">
        <span class="student-nav-label">LEARNING</span>
        <a class="student-nav-link" href="dashboard.html"><span class="nav-icon" aria-hidden="true">◫</span><span class="nav-label-copy">Overview</span></a>
        <a class="student-nav-link" href="my-courses.html"><span class="nav-icon" aria-hidden="true">▤</span><span class="nav-label-copy">My courses</span></a>
        <a class="student-nav-link" href="courses.html" aria-label="Browse courses"><span class="nav-icon" aria-hidden="true">⌕</span><span class="nav-label-copy">Browse courses</span></a>
        <!-- [CHANGED] Standard Study Plan label. -->
        <a class="student-nav-link" href="study-planner.html"><span class="nav-icon" aria-hidden="true">◷</span><span class="nav-label-copy">Study Plan</span></a>
        <a class="student-nav-link" href="certificates.html"><span class="nav-icon" aria-hidden="true">✧</span><span class="nav-label-copy">Certificates</span></a>
        <a class="student-nav-link" href="my-purchases.html"><span class="nav-icon" aria-hidden="true">₹</span><span class="nav-label-copy">My Purchases</span></a>
        <a class="student-nav-link" href="compiler.html"><span class="nav-icon" aria-hidden="true">⌘</span><span class="nav-label-copy">Compiler</span></a>
        <a class="student-nav-link" href="support.html"><span class="nav-icon" aria-hidden="true">◉</span><span class="nav-label-copy">Support Center</span></a>
        <a class="student-nav-link" href="settings.html"><span class="nav-icon" aria-hidden="true">⚙</span><span class="nav-label-copy">Settings</span></a>

      </nav>

      <div class="sidebar-help">
        <a class="help-spark" href="study-planner.html" aria-label="View your study plan" title="View your study plan">✦</a>
        <span class="streak-rail-track" aria-hidden="true"><i></i></span>
        <div class="sidebar-help-copy"><b data-streak-label>Learning streak</b><span class="streak-track" aria-hidden="true"><i></i></span><a class="streak-plan-link" href="study-planner.html">View your plan <span aria-hidden="true">→</span></a></div>
      </div>
      <a class="student-signout" id="signOutLink" href="login.html"><span class="signout-icon" aria-hidden="true">↪</span><span class="signout-label">Sign out</span></a>
    </aside>`,
    topbar: `<header class="student-topbar">
        <div class="topbar-leading">
          <button class="sidebar-toggle icon-btn" id="sidebarToggle" type="button" aria-label="Open dashboard menu" aria-controls="studentSidebar" aria-expanded="false">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path class="menu-line-top" d="M4 6h16"/><path class="menu-line-middle" d="M4 12h16"/><path class="menu-line-bottom" d="M4 18h16"/></svg>
          </button>
          <div><span class="topbar-overline">YOUR LEARNING SPACE</span><h1></h1></div>
        </div>
        <div class="topbar-trailing">
          <div class="site-search-wrap" id="siteSearchWrap">
            <button class="site-search-button icon-btn" id="siteSearchButton" type="button" aria-label="Search the website" aria-controls="siteSearchPanel" aria-expanded="false">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
            </button>
            <section class="site-search-panel" id="siteSearchPanel" aria-label="Search the website" hidden>
              <label class="site-search-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="siteSearchInput" type="search" aria-label="Search courses, pages, and tools" placeholder="Search courses, pages, and tools" autocomplete="off"><kbd aria-hidden="true">ESC</kbd></label>
              <p class="site-search-caption" id="siteSearchCaption">QUICK LINKS</p>
              <div class="site-search-results" id="siteSearchResults" role="list" aria-label="Search results"></div>
              <p class="site-search-empty" id="siteSearchEmpty" hidden>No matches yet. Try a course or page name.</p>
              <span class="sr-only" id="siteSearchStatus" role="status" aria-live="polite"></span>
            </section>
          </div>
          <button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to dark theme" title="Switch to dark theme"><svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg><svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.3 15.3A8.5 8.5 0 0 1 8.7 3.7 8.7 8.7 0 1 0 20.3 15.3Z"/></svg></button>
          <div class="notification-wrap">
            <button class="notification-button icon-btn" id="notificationButton" type="button" aria-label="Open notifications" aria-controls="notificationPanel" aria-expanded="false">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
              <span class="notification-dot" aria-hidden="true" hidden></span>
            </button>
            <section class="notification-panel" id="notificationPanel" aria-labelledby="notificationTitle" hidden>
              <div class="notification-panel-heading">
                <div><span class="section-kicker">STAY IN THE LOOP</span><h2 id="notificationTitle">Notifications</h2></div>
                <button class="notification-close icon-btn" id="notificationClose" type="button" aria-label="Close notifications">×</button>
              </div>
              <div class="notification-empty" role="status" aria-live="polite">
                <span class="notification-empty-icon" aria-hidden="true">✓</span>
                <b>No new notifications</b>
                <p>You’re all caught up.</p>
              </div>
            </section>
          </div>
          <span class="topbar-divider" aria-hidden="true"></span>
          <div class="profile-wrap">
            <button class="topbar-user" id="profileButton" type="button" aria-label="Open account menu" aria-controls="profilePanel" aria-expanded="false">
              <span class="student-avatar small" id="topbarAvatar" aria-hidden="true">S</span>
              <span class="topbar-user-meta"><b id="topbarName">Student</b><small>Student account</small></span>
            </button>
            <section class="profile-panel" id="profilePanel" aria-labelledby="profilePanelTitle" hidden>
              <div class="profile-panel-head">
                <span class="student-avatar profile-panel-avatar" id="panelAvatar" aria-hidden="true">S</span>
                <div class="profile-panel-identity"><h2 id="profilePanelTitle">Student</h2><span><i></i> Student account</span></div>
                <button class="notification-close icon-btn" id="profileClose" type="button" aria-label="Close account menu"><span data-account-icon="close"></span></button>
              </div>
              <div class="profile-stats student-profile-stats" aria-label="Learning summary">
                <div><b data-profile-course-total>—</b><span>Courses</span></div>
                <div><b data-profile-lesson-total>—</b><span>Lessons completed</span></div>
              </div>
              <div class="profile-course-progress">
                <div class="profile-section-title"><b>Recent course progress</b></div>
                <div data-profile-course-list aria-live="polite"></div>
                <a class="profile-view-all" href="my-courses.html" data-profile-view-all hidden>View all courses <span aria-hidden="true">→</span></a>
              </div>
              <nav class="profile-quick-links" aria-label="Account shortcuts">
                <a href="dashboard.html"><span data-account-icon="overview"></span> Dashboard</a>
                <a href="my-courses.html"><span data-account-icon="courses"></span> My courses</a>
                <a href="certificates.html"><span data-account-icon="certificates"></span> Certificates</a>
              </nav>
              <a class="profile-settings" href="settings.html"><span data-account-icon="settings"></span> Settings</a>
              <a class="profile-signout" id="profileSignout" href="login.html"><span data-account-icon="signout"></span> Sign out</a>
            </section>
          </div>
        </div>
      </header>`
  };

  function mount(root = document) {
    // Render the last signed-in student's display name before inserting the navigation.
    // This cache is presentation-only. Session verification still runs independently.
    let cachedStudentName = '', cachedStudentPhoto = '';
    try {
      const params = new URLSearchParams(location.search);
      const preview = params.get('adminPreview') === '1' || params.get('portalPreview') === '1' ||
        (window.top === window && sessionStorage.getItem('aotmsAdminStudentPreview') === '1');
      const cachedId = sessionStorage.getItem('aotmsStudentId');
      if (preview) cachedStudentName = 'Preview Student';
      else if (cachedId && cachedId !== 'admin-preview') {
        cachedStudentName = sessionStorage.getItem('aotmsStudentName') || '';
        cachedStudentPhoto = sessionStorage.getItem('aotmsStudentPhoto') || '';
      }
    } catch { /* Storage is optional. */ }
    if (cachedStudentName) document.documentElement.dataset.cachedStudentIdentity = '';
    for (const placeholder of root.querySelectorAll('[data-student-navigation]')) {
      const variant = placeholder.dataset.studentNavigation;
      const component = render(studentLayouts[variant]);
      if (variant === 'topbar') decorateAccountIcons(component);
      if (cachedStudentName && (variant === 'sidebar' || variant === 'topbar')) {
        component.querySelectorAll('#sidebarName, #topbarName, #profilePanelTitle').forEach(node => {
          node.textContent = cachedStudentName;
        });
        component.querySelectorAll('#sidebarAvatar, #topbarAvatar, #panelAvatar').forEach(node => {
          if (/^data:image\/(png|jpeg|webp);base64,/i.test(cachedStudentPhoto)) {
            const image = document.createElement('img');
            image.alt = '';
            image.src = cachedStudentPhoto;
            node.replaceChildren(image);
          } else node.textContent = cachedStudentName.charAt(0).toUpperCase();
        });
      }
      if (variant === 'topbar') {
        component.querySelector('h1').textContent = placeholder.dataset.title;
        addTopbarBreadcrumb(component);
      }
      if (variant === 'sidebar') {
        for (const link of component.querySelectorAll('.student-nav-link, .student-signout')) {
          const label = link.querySelector('.nav-label-copy, .signout-label')?.textContent.trim();
          if (label) link.title = label;
          if (label && !link.hasAttribute('aria-label')) link.setAttribute('aria-label', label);
        }
      }
      markCurrent(component, 'a[href]', 'href', placeholder.dataset.current);
      if (variant === 'sidebar') groupNavigation(component.querySelector('.student-nav'), [
        ['', ['overview']], ['Learning', ['my-courses', 'browse-courses', 'study-planner', 'compiler']],
        ['Achievements', ['certificates']], ['Account', ['my-purchases', 'support', 'settings']]
      ], link => {
        const page = link.getAttribute('href').replace('.html', '');
        return page === 'dashboard' ? 'overview' : page === 'courses' ? 'browse-courses' : page;
      });
      component.querySelector('.student-nav-link[aria-current="page"]')?.classList.add('active');
      if (placeholder.dataset.returnToDashboard !== undefined) {
        const dashboardLink = document.createElement('a');
        dashboardLink.className = 'btn btn-ghost btn-sm';
        dashboardLink.href = 'dashboard.html';
        dashboardLink.textContent = 'Back to dashboard';
        component.querySelector('.header-actions').append(dashboardLink);
        component.querySelector('.mobile-menu nav').prepend(dashboardLink.cloneNode(true));
      }
      placeholder.replaceWith(component);
    }
    decorateInterfaceIcons(root);
    connectStudent(root);
  }

  const adminSidebarMarkup = `<aside class="admin-sidebar" id="adminSidebar" aria-label="Administrator navigation">
      <div class="admin-sidebar-head"><a class="admin-brand" href="admin.html" aria-label="AOTMS admin overview">
        <img src="../../shared/assets/aotms-logo.png" alt="AOTMS Global Pvt. Ltd." width="180" height="46" class="admin-wordmark"><img class="admin-brand-icon" alt="" width="36" height="36">
      </a>
      <div class="admin-sidebar-controls">
        <button type="button" class="icon-btn" data-sidebar-toggle aria-label="Close admin menu">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path class="menu-line-top" d="M4 6h16"/><path class="menu-line-middle" d="M4 12h16"/><path class="menu-line-bottom" d="M4 18h16"/></svg>
        </button>
        <button type="button" class="icon-btn" data-sidebar-pin aria-pressed="false">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8l-1 5 4 4v2H5v-2l4-4-1-5Z M12 15v6"/></svg>
        </button>
      </div></div>
      <div class="admin-role"><span class="admin-avatar" aria-hidden="true">A</span><span><b>Administrator</b><small>Admin preview</small></span><i aria-hidden="true"></i></div>
      <nav class="admin-nav" id="adminSidebarLinks" aria-label="Admin sections">
        <span class="student-nav-label">CONTROL CENTER</span>
        <a class="admin-nav-link" data-view="overview"><span aria-hidden="true">◫</span><span class="admin-nav-label">Overview</span></a>
        <a class="admin-nav-link" data-view="students"><span aria-hidden="true">♙</span><span class="admin-nav-label">Students</span></a>
        <a class="admin-nav-link" data-view="courses"><span aria-hidden="true">▤</span><span class="admin-nav-label">Courses</span></a>
        <a class="admin-nav-link" data-view="lecturers"><span aria-hidden="true">♧</span><span class="admin-nav-label">Lecturers</span></a>
        <a class="admin-nav-link" data-view="certificates"><span aria-hidden="true">✧</span><span class="admin-nav-label">Certificates</span></a>
        <a class="admin-nav-link" data-view="activity"><span aria-hidden="true">◷</span><span class="admin-nav-label">Activity reports</span></a>
        <!-- [NEW] Separate payments and audit pages. -->
        <a class="admin-nav-link" data-view="payments"><span aria-hidden="true">₹</span><span class="admin-nav-label">Payments</span></a>
        <a class="admin-nav-link" data-view="audit"><span aria-hidden="true">≡</span><span class="admin-nav-label">Admin activity log</span></a>
      </nav>
      <a class="student-signout" href="../../student/html/index.html"><span class="signout-icon" aria-hidden="true">↪</span><span class="admin-nav-label">Exit admin preview</span></a>
    </aside>`;
  const adminPages = {
    overview: 'index.html', students: 'learners.html', support: 'support.html', courses: 'courses.html', lecturers: 'courses.html',
    certificates: 'certificates.html', activity: 'learner-log.html', payments: 'orders.html', audit: 'audit.html', settings: 'settings.html'
  };

  function adminUrl(view) {
    return new URL('admin/html/' + adminPages[view], frontend);
  }

  function studentHome() {
    return new URL('student/html/index.html', frontend);
  }

  function createAdminSidebar(active, navigate) {
    const sidebar = render(adminSidebarMarkup);
    const brand = sidebar.querySelector('.admin-brand');
    brand.href = adminUrl('overview');
    sidebar.querySelector('.admin-wordmark').src = new URL('shared/assets/aotms-logo.png', frontend);
    sidebar.querySelector('.admin-brand-icon').src = new URL('shared/assets/logo-icon.png', frontend);
    const exit = sidebar.querySelector('.student-signout');
    exit.setAttribute('aria-label', 'Exit admin preview');
    exit.href = studentHome();
    exit.addEventListener('click', guardNavigation);
    for (const link of sidebar.querySelectorAll('[data-view]')) {
      const view = link.dataset.view;
      link.setAttribute('aria-label', link.querySelector('.admin-nav-label').textContent);
      link.href = adminUrl(view);
      if (view === active) {
        link.classList.add('is-active');
      }
      link.addEventListener('click', guardNavigation);
    }
    markCurrent(sidebar, '[data-view]', 'data-view', active);
    sidebar.querySelectorAll('[data-view]').forEach(link => {
      const key = {students:'learners', lecturers:'learners', activity:'learner-log', payments:'orders'}[link.dataset.view] || link.dataset.view;
      link.firstElementChild.replaceChildren(navigationIcon(key));
    });
    decorateInterfaceIcons(sidebar);
    brand.addEventListener('click', guardNavigation);
    function guardNavigation(event) {
      if (!navigate || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate(new URL(event.currentTarget.href));
    }
    bindAdminSidebar(sidebar);
    return sidebar;
  }

  function bindAdminSidebar(sidebar) {
    const toggle = sidebar.querySelector('[data-sidebar-toggle]');
    const pin = sidebar.querySelector('[data-sidebar-pin]');
    const desktop = window.matchMedia('(min-width: 821px)');
    const backdrop = document.createElement('div');
    backdrop.className = 'admin-sidebar-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('aria-hidden', 'true');
    const pinState = sidebarPin('aotmsAdminSidebarPinned', 'true', 'false');
    let pinned = pinState.pinned;
    let hover = false;
    let drawer = false;
    function update() {
      const expanded = desktop.matches ? pinned || hover : drawer;
      sidebar.inert = !desktop.matches && !drawer;
      backdrop.hidden = desktop.matches || !drawer;
      const opener = document.querySelector('[data-admin-mobile-menu]');
      if (opener) {
        reflectDrawer(opener, !desktop.matches && drawer, 'admin menu');
      }
      sidebar.dataset.pinned = String(pinned);
      sidebar.dataset.expanded = String(expanded);
      reflectPin(pin, pinned, 'admin sidebar');
    }
    function setPinned(value) {
      pinned = value;
      pinState.store(pinned);
      update();
    }
    toggle.addEventListener('click', closeDrawer);
    pin.addEventListener('click', () => setPinned(!pinned));
    sidebar.addEventListener('pointerenter', (event) => {
      if (desktop.matches && event.pointerType === 'mouse') {
        hover = true;
        update();
      }
    });
    sidebar.addEventListener('pointerleave', () => { hover = false; update(); });
    desktop.addEventListener('change', () => { hover = false; drawer = false; update(); });
    function closeDrawer() {
      if (!drawer) return;
      drawer = false;
      update();
      document.querySelector('[data-admin-mobile-menu]')?.focus();
    }
    document.addEventListener('click', (event) => {
      if (desktop.matches || !event.target.closest('[data-admin-mobile-menu]')) return;
      if (drawer) { closeDrawer(); return; }
      if (!backdrop.isConnected) sidebar.after(backdrop);
      drawer = true;
      update();
      toggle.focus();
    });
    backdrop.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (event) => {
      if (!desktop.matches && event.key === 'Escape') closeDrawer();
    });
    sidebar.addEventListener('focusin', (event) => {
      if (desktop.matches && event.target.matches('.admin-brand:focus-visible, .admin-nav-link:focus-visible')) {
        hover = true;
        update();
      }
    });
    sidebar.addEventListener('focusout', (event) => {
      if (!sidebar.contains(event.relatedTarget) && !sidebar.matches(':hover')) {
        hover = false;
        update();
      }
    });
    sidebar.addEventListener('keydown', (event) => {
      if (!desktop.matches || event.key !== 'Escape' || pinned || !hover) return;
      hover = false;
      update();
      sidebar.querySelector('.admin-brand').focus();
      hover = false;
      update();
    });
    update();
  }

  const adminTopbarMarkup = `<header class="student-topbar admin-topbar">
        <div class="topbar-leading">
          <button class="icon-btn admin-mobile-menu" type="button" data-admin-mobile-menu aria-controls="adminSidebar" aria-expanded="false" aria-label="Open admin menu">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path class="menu-line-top" d="M4 6h16"/><path class="menu-line-middle" d="M4 12h16"/><path class="menu-line-bottom" d="M4 18h16"/></svg>
          </button>
          <div><span class="topbar-overline">AOTMS ADMINISTRATION</span><h1 id="pageTitle">Overview</h1></div>
        </div>
        <div class="topbar-trailing">
          <div class="site-search-wrap admin-search-wrap" id="adminSearchWrap">
            <button class="site-search-button icon-btn" id="adminSearchButton" type="button" aria-label="Search admin records and pages" aria-controls="adminSearchPanel" aria-expanded="false">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
            </button>
            <section class="site-search-panel" id="adminSearchPanel" aria-label="Search admin records and pages" hidden>
              <label class="site-search-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="adminSearchInput" type="search" aria-label="Search admin records and pages" placeholder="Search students, courses, certificates" autocomplete="off"><kbd>ESC</kbd></label>
              <p class="site-search-caption">ADMIN SECTIONS</p>
              <div class="site-search-results" id="adminSearchResults" role="group" aria-label="Admin search results"></div>
              <p class="site-search-empty" id="adminSearchEmpty" hidden>No matches yet. Try a name, course, or certificate ID.</p>
              <span class="sr-only" id="adminSearchStatus" role="status" aria-live="polite"></span>
            </section>
          </div>
          <button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch theme" title="Switch theme">
            <svg class="theme-icon theme-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>
            <svg class="theme-icon theme-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20.3 15.3A8.5 8.5 0 0 1 8.7 3.7 8.7 8.7 0 1 0 20.3 15.3Z"/></svg>
          </button>
          <div class="notification-wrap">
            <button class="notification-button icon-btn" id="adminNotificationButton" type="button" aria-label="Open notifications" aria-controls="adminNotificationPanel" aria-expanded="false">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
              <span class="notification-dot" aria-hidden="true" hidden></span>
            </button>
            <section class="notification-panel" id="adminNotificationPanel" aria-labelledby="adminNotificationTitle" hidden>
              <div class="notification-panel-heading"><div><span class="section-kicker">PLATFORM UPDATES</span><h2 id="adminNotificationTitle">Notifications</h2></div><button class="notification-close icon-btn" id="adminNotificationClose" type="button" aria-label="Close notifications">×</button></div>
              <button class="admin-notification-clear" id="adminNotificationsClear" type="button" hidden>Clear all</button>
              <div class="admin-notifications" id="adminNotifications"></div>
            </section>
          </div>
          <span class="topbar-divider" aria-hidden="true"></span>
          <div class="profile-wrap">
            <button class="topbar-user" id="adminProfileButton" type="button" aria-label="Open administrator menu" aria-controls="adminProfilePanel" aria-expanded="false">
              <span class="student-avatar small" id="adminTopbarAvatar" aria-hidden="true">A</span>
              <span class="topbar-user-meta"><b id="adminTopbarName">AOTMS Admin</b><small>Administrator</small></span>
              <span class="profile-chevron" aria-hidden="true">⌄</span>
            </button>
            <section class="profile-panel" id="adminProfilePanel" aria-labelledby="adminProfilePanelTitle" hidden>
              <div class="profile-panel-head"><span class="student-avatar profile-panel-avatar" id="adminPanelAvatar" aria-hidden="true">A</span><div class="profile-panel-identity"><h2 id="adminProfilePanelTitle">AOTMS Admin</h2><span><i></i> Administrator</span></div><button class="notification-close icon-btn" id="adminProfileClose" type="button" aria-label="Close account menu">×</button></div>
              <div class="profile-stats" aria-label="Platform summary"><div><b id="profileStudentCount">0</b><span>Students</span></div><div><b id="profileCourseCount">0</b><span>Courses</span></div><div><b id="profileCertificateCount">0</b><span>Certificates</span></div></div>
              <nav class="profile-quick-links" aria-label="Admin shortcuts"><a href="#" data-open-view="students">Students <span aria-hidden="true">→</span></a><a href="#" data-open-view="courses">Courses <span aria-hidden="true">→</span></a><a href="#" data-open-view="certificates">Certificates <span aria-hidden="true">→</span></a></nav>
              <a class="profile-settings" href="settings.html" data-open-view="settings"><span aria-hidden="true">⚙</span> Settings</a>
              <a class="profile-signout" href="../../student/html/index.html"><span aria-hidden="true">↪</span> Exit admin area</a>
            </section>
          </div>
        </div>
      </header>`;
  function createAdminTopbar(title) {
    const header = render(adminTopbarMarkup);
    header.querySelector('#pageTitle').textContent = title;
    for (const link of header.querySelectorAll('a[data-open-view]')) {
      link.href = adminUrl(link.dataset.openView);
    }
    header.querySelector('.profile-signout').href = studentHome();
    decorateAccountIcons(header);
    decorateInterfaceIcons(header);
    return header;
  }
  function mountRebuiltAdmin(root = document) {
    const shell = root.querySelector('[data-rebuilt-admin-shell]');
    if (!shell) return;
    const sidebarSlot = shell.querySelector('[data-rebuilt-admin-sidebar]');
    const topbarSlot = shell.querySelector('[data-rebuilt-admin-topbar]');
    if (!sidebarSlot || !topbarSlot) return;

    const sidebar = render(studentLayouts.sidebar);
    sidebar.setAttribute('aria-label', 'Administrator navigation');
    sidebar.querySelector('.student-brand').href = new URL('/admin', frontend);
    sidebar.querySelector('.student-brand').setAttribute('aria-label', 'AOTMS admin overview');
    const logo = sidebar.querySelector('.brand-wordmark');
    logo.src = new URL('shared/assets/aotms-logo.png', frontend);
    sidebar.querySelector('.brand-icon').src = new URL('shared/assets/logo-icon.png', frontend);
    sidebar.querySelector('#sidebarAvatar').textContent = 'A';
    sidebar.querySelector('#sidebarName').textContent = 'Administrator';
    sidebar.querySelector('.student-profile-copy small').textContent = 'Admin portal';
    try {
      const cached = JSON.parse(sessionStorage.getItem('aotmsAdminProfileCache') || 'null');
      if (cached?.name && Date.now() - cached.at < 300000) {
        sidebar.querySelector('#sidebarName').textContent = cached.name;
        const avatar = sidebar.querySelector('#sidebarAvatar');
        avatar.textContent = cached.name.charAt(0).toUpperCase();
        if (/^data:image\/(png|jpeg|webp);base64,/i.test(cached.photo || '')) {
          const image = document.createElement('img');
          image.alt = '';
          image.src = cached.photo;
          avatar.replaceChildren(image);
        }
      }
    } catch { /* The profile will load after session verification. */ }
    sidebar.querySelector('.sidebar-help').remove();
    // FIX: UI-002 — use the same sidebar sign-out presentation for administrators.
    const sidebarSignOut = sidebar.querySelector('.student-signout');
    sidebarSignOut.id = 'adminSidebarSignout';
    sidebarSignOut.href = '/student/html/login.html';
    sidebarSignOut.setAttribute('aria-label', 'Sign out');

    const nav = sidebar.querySelector('.student-nav');
    nav.setAttribute('aria-label', 'Admin sections');
    const linkTemplate = nav.querySelector('.student-nav-link');
    const label = nav.querySelector('.student-nav-label');
    label.textContent = 'ADMINISTRATION';
    nav.replaceChildren(label);
    for (const [key, label, path, icon] of [
      ['overview', 'Overview', '/admin', '◫'],
      ['courses', 'Courses', '/admin/html/courses.html', '▤'],
      ['categories', 'Categories', '/admin/html/categories.html', '▦'],
      ['grading', 'Grading', '/admin/html/grading.html', '☑'],
      ['learners', 'Learners', '/admin/html/learners.html', '♙'],
      ['learner-log', 'Learners log', '/admin/html/learners.html?view=activity', '◷'],
      ['support', 'Support Tickets', '/admin/html/support.html', '◉'],
      ['certificates', 'Certificates', '/admin/html/certificates.html', '♧'],
      ['moderation', 'Moderation', '/admin/html/moderation.html', '◇'],
      ['orders', 'Orders', '/admin/html/orders.html', '▤'],
      ['plans', 'Plans and bundles', '/admin/html/plans.html', '▤'],
        ['coupons', 'Coupons', '/admin/html/coupons.html', '◇'],
        ['settings', 'Settings', '/admin/html/settings.html', '⚙'],
      ['audit', 'Audit log', '/admin/html/audit.html', '≡']
    ]) {
      const link = linkTemplate.cloneNode(true);
      link.dataset.navKey = key;
      link.href = new URL(path, frontend);
      link.querySelector('.nav-icon').textContent = icon;
      link.querySelector('.nav-label-copy').textContent = label;
      link.setAttribute('aria-label', label);
      link.title = label;
      if (key === shell.dataset.rebuiltAdminShell) {
        link.setAttribute('aria-current', 'page');
        link.classList.add('active');
      }
      nav.append(link);
    }
    groupNavigation(nav, [
      ['', ['overview']], ['Academics', ['courses', 'categories', 'grading', 'certificates']],
      ['People', ['learners', 'learner-log', 'support']], ['Commerce', ['orders', 'coupons', 'plans']],
      ['Operations', ['moderation']],
      ['System', ['settings', 'audit']]
    ], link => link.dataset.navKey);
    if (shell.dataset.rebuiltAdminShell === 'learners' && new URLSearchParams(location.search).get('view') === 'activity') {
      for (const key of ['learners', 'learner-log']) {
        const link = nav.querySelector('[data-nav-key="' + key + '"]');
        link.classList.toggle('active', key === 'learner-log');
        if (key === 'learner-log') link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    }

    const topbar = render(studentLayouts.topbar);
    topbar.querySelector('h1').textContent = topbarSlot.dataset.title;
    topbar.querySelector('.topbar-overline').textContent = 'AOTMS ADMINISTRATION';
    addTopbarBreadcrumb(topbar, true);
    const trailing = topbar.querySelector('.topbar-trailing');
    const theme = trailing.querySelector('[data-theme-toggle]');
    const signOut = document.createElement('button');
    signOut.type = 'button';
    signOut.id = 'logout';
    signOut.className = 'btn btn-outline btn-sm';
    signOut.textContent = 'Sign out';
    trailing.replaceChildren(theme, signOut);

    sidebarSlot.replaceWith(sidebar);
    topbarSlot.replaceWith(topbar);
    decorateInterfaceIcons(root);

    connectStudent(root, 'aotmsRebuiltAdminSidebarPinned');
    root.dispatchEvent(new CustomEvent('admin:editor-mounted'));
  }

  const studentControls = new WeakMap();
  const streakCards = new WeakSet();

  function connectStreak(card) {
    if (!card || streakCards.has(card)) return;
    streakCards.add(card);
    const label = card.querySelector('[data-streak-label]');
    let lastRequest = 0;
    let pending = false;
    async function refresh() {
      if (pending || Date.now() - lastRequest < 60000) return;
      pending = true;
      lastRequest = Date.now();
      try {
        if (typeof courseApi === 'undefined') throw new Error('Study activity unavailable');
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        const data = await courseApi.request('me/dashboard/streak?tz=' + encodeURIComponent(tz), { signedIn: true });
        const days = Math.max(0, Math.floor(Number(data.days) || 0));
        label.textContent = days ? days + ' day learning streak' : 'Start your learning streak';
        card.style.setProperty('--streak-progress', Math.min(days / 7 * 100, 100) + '%');
        card.dataset.streakState = 'ready';
      } catch {
        label.textContent = 'Learning streak unavailable';
        card.dataset.streakState = 'unavailable';
      } finally {
        pending = false;
      }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh, { once: true });
    else refresh();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }

  function connectStudent(root = document, pinKey = 'aotmsStudentSidebarPinnedV2') {
    const shell = root.querySelector('#studentShell');
    const sidebar = shell?.querySelector('#studentSidebar');
    const pin = sidebar?.querySelector('#sidebarPin');
    const toggle = shell?.querySelector('#sidebarToggle');
    const backdrop = root.querySelector('#sidebarBackdrop');
    if (!pin || !toggle || !backdrop || !shell.isConnected) return;
    connectStreak(sidebar.querySelector('.sidebar-help'));
    if (studentControls.has(shell)) {
      studentControls.get(shell)();
      return;
    }

    const desktop = window.matchMedia('(min-width: 821px)');
    const pinState = sidebarPin(pinKey, '1', '0', pinKey === 'aotmsStudentSidebarPinnedV2');
    let pinned = pinState.pinned;
    let drawer = false;

    function update() {
      document.documentElement.dataset.portalSidebarPinned = String(pinned);
      document.documentElement.classList.toggle('portal-drawer-open', drawer && !desktop.matches);
      shell.classList.toggle('sidebar-pinned', pinned);
      shell.classList.toggle('sidebar-open', drawer);
      sidebar.inert = !desktop.matches && !drawer;
      backdrop.hidden = !drawer;
      reflectDrawer(toggle, drawer, 'dashboard menu');
      reflectPin(pin, pinned, 'sidebar');
    }
    function closeDrawer(restoreFocus) {
      if (!drawer) return;
      drawer = false;
      update();
      if (restoreFocus) toggle.focus();
    }

    toggle.addEventListener('click', () => {
      drawer = !drawer && !desktop.matches;
      update();
      if (drawer) sidebar.querySelector('.student-nav-link')?.focus();
    });
    pin.addEventListener('click', () => {
      pinned = !pinned;
      pinState.store(pinned);
      update();
    });
    backdrop.addEventListener('click', () => closeDrawer(true));
    sidebar.addEventListener('click', (event) => {
      if (!event.defaultPrevented && event.target.closest('a[href]')) closeDrawer(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeDrawer(true);
      if (event.key === 'Tab' && drawer && !desktop.matches) {
        const targets = [...sidebar.querySelectorAll('a[href], button:not([disabled])'), toggle]
          .filter(node => node.getClientRects().length && !node.closest('[hidden]'));
        const first = targets[0], last = targets.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    desktop.addEventListener('change', () => { drawer = false; update(); });
    studentControls.set(shell, update);
    update();
  }

  return { mount, mountRebuiltAdmin, connectStudent, createAdminSidebar, createAdminTopbar, adminPages, adminUrl, studentHome, setNavAlert, setAdminLearnerView, setNotificationCount, decorateAccountIcons, icon:createIcon };
})();
window.PortalNavigation = PortalNavigation;
