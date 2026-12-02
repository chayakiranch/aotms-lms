(() => {
  const content = document.querySelector('#view');
  const planner = content?.classList.contains('planner');
  const learning = content?.classList.contains('learning-page');
  try {
    if (!planner && !learning && !sessionStorage.getItem('aotmsStudentName')) return;
  } catch {
    if (!planner && !learning) return;
  }

  const publicHeader = document.querySelector('.site-header');
  if (!content || !publicHeader) return;

  const template = document.createElement('template');
  template.innerHTML = `
  <div class="student-shell" id="studentShell">
    <aside class="student-sidebar" id="studentSidebar" aria-label="Student navigation">
      <div class="student-sidebar-head">
        <a class="student-brand" href="dashboard.html" aria-label="AOTMS dashboard">
          <img class="brand-icon" src="../assets/logo-icon.png" alt=""><span class="student-brand-copy"><span class="nav-brand-logo"><img class="brand-wordmark" src="../assets/aotms-logo.png" width="720" height="183" alt="AOTMS Global Pvt. Ltd."><span class="nav-brand-emblem" aria-hidden="true"></span></span></span>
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
        <a class="student-nav-link" href="my-courses.html"><span class="nav-icon" aria-hidden="true">▤</span><span class="nav-label-copy">My courses</span><span class="nav-count">4</span></a>
        <a class="student-nav-link" href="courses.html" aria-label="Browse courses" aria-current="page"><span class="nav-icon" aria-hidden="true">⌕</span><span class="nav-label-copy">Browse courses</span></a>
        <a class="student-nav-link" href="study-planner.html" aria-label="Study planner"><span class="nav-icon" aria-hidden="true">◷</span><span class="nav-label-copy">Study planner</span></a>
        <a class="student-nav-link" href="certificates.html"><span class="nav-icon" aria-hidden="true">✧</span><span class="nav-label-copy">Certificates</span></a>

      </nav>

      <div class="sidebar-help">
        <span class="help-spark" aria-hidden="true">✦</span>
        <span class="streak-rail-track" aria-label="Weekly learning streak"><i></i></span>
        <div class="sidebar-help-copy"><b>Keep your streak going</b><span class="streak-track" aria-label="Weekly learning streak"><i></i></span><a href="study-planner.html" aria-label="View your study plan">View your plan <span aria-hidden="true">→</span></a></div>
      </div>
      <a class="student-signout" id="signOutLink" href="login.html"><span class="signout-icon" aria-hidden="true">↪</span><span class="signout-label">Sign out</span></a>
    </aside>

    <div class="student-main">
      <header class="student-topbar">
        <div class="topbar-leading">
          <button class="sidebar-toggle icon-btn" id="sidebarToggle" type="button" aria-label="Open dashboard menu" aria-controls="studentSidebar" aria-expanded="false">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
          </button>
          <div><span class="topbar-overline">YOUR LEARNING SPACE</span><h1>Browse Courses</h1></div>
        </div>
        <div class="topbar-trailing">
          <div class="site-search-wrap" id="siteSearchWrap">
            <button class="site-search-button icon-btn" id="siteSearchButton" type="button" aria-label="Search the website" aria-controls="siteSearchPanel" aria-expanded="false">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
            </button>
            <section class="site-search-panel" id="siteSearchPanel" aria-label="Search the website" hidden>
              <label class="site-search-field"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="siteSearchInput" type="search" placeholder="Search courses, pages, and tools" autocomplete="off"><kbd>ESC</kbd></label>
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
              <span class="notification-dot" aria-hidden="true"></span>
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
              <span class="topbar-user-meta"><b id="topbarName">Student</b><small>Keep it up!</small></span>
              <span class="profile-chevron" aria-hidden="true">⌄</span>
            </button>
            <section class="profile-panel" id="profilePanel" aria-labelledby="profilePanelTitle" hidden>
              <div class="profile-panel-head">
                <span class="student-avatar profile-panel-avatar" id="panelAvatar" aria-hidden="true">S</span>
                <div class="profile-panel-identity"><h2 id="profilePanelTitle">Student</h2><span><i></i> Student account</span></div>
                <button class="notification-close icon-btn" id="profileClose" type="button" aria-label="Close account menu">×</button>
              </div>
              <div class="profile-stats" aria-label="Learning summary">
                <div><b>3</b><span>Courses</span></div><div><b>28</b><span>Lessons</span></div><div><b>3</b><span>Certificates</span></div>
              </div>
              <div class="profile-course-progress">
                <div class="profile-section-title"><b>Your course progress</b><span>3 active</span></div>
                <div class="profile-course-row"><span>Web Development Foundations</span><b>68%</b><div class="profile-progress-track"><i style="width:68%"></i></div></div>
                <div class="profile-course-row python-progress"><span>Python Programming</span><b>32%</b><div class="profile-progress-track"><i style="width:32%"></i></div></div>
                <div class="profile-course-row sql-progress"><span>SQL Essentials</span><b>15%</b><div class="profile-progress-track"><i style="width:15%"></i></div></div>
              </div>
              <nav class="profile-quick-links" aria-label="Account shortcuts">
                <a href="dashboard.html">Dashboard <span aria-hidden="true">→</span></a>
                <a href="my-courses.html">My courses <span aria-hidden="true">→</span></a>
                <a href="certificates.html">Certificates <span aria-hidden="true">→</span></a>
              </nav>
              <a class="profile-settings" href="settings.html" aria-current="page"><span aria-hidden="true">⚙</span> Settings</a>
              <a class="profile-signout" id="profileSignout" href="login.html"><span aria-hidden="true">↪</span> Sign out</a>
            </section>
          </div>
        </div>
      </header>

    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
  `;
  const portal = template.content;
  if (content.classList.contains('catalogue')) {
    content.querySelector('h1').remove();
    content.classList.add('dashboard-content');
  } else {
    const heading = portal.querySelector('.student-topbar h1');
    const label = document.createElement('p');
    label.className = 'course-topbar-label';
    label.textContent = planner ? 'Study Planner' : learning ? 'Course learning' : 'Course details';
    heading.replaceWith(label);
    if (planner || learning) {
      portal.querySelector('.student-nav-link[aria-current="page"]').removeAttribute('aria-current');
      const activePage = planner ? 'study-planner.html' : 'my-courses.html';
      portal.querySelector(`.student-nav-link[href="${activePage}"]`).setAttribute('aria-current', 'page');
    }
  }
  content.tabIndex = -1;
  portal.querySelector('.student-main').append(content);
  publicHeader.replaceWith(portal);
  document.querySelector('.site-footer')?.remove();
  document.body.classList.add('dashboard-body', 'student-catalogue');
})();
