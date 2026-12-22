function mountCataloguePortal(content, title = 'Browse Courses') {
  const publicHeader = document.querySelector('.site-header');
  if (!content || !publicHeader) return;

  const template = document.createElement('template');
  template.innerHTML = `
  <div class="student-shell" id="studentShell">
    <div data-student-navigation="sidebar"></div>

    <div class="student-main">
      <div data-student-navigation="topbar"></div>

    </div>
  </div>
  <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close dashboard menu" hidden></button>
  `;
  const portal = template.content;
  portal.querySelector('[data-student-navigation="sidebar"]').dataset.current = 'courses.html';
  portal.querySelector('[data-student-navigation="topbar"]').dataset.title = title;
  PortalNavigation.mount(portal);
  if (content.classList.contains('catalogue')) {
    content.querySelector('h1').remove();
    content.classList.add('dashboard-content');
  } else {
    const heading = portal.querySelector('.student-topbar h1');
    const label = document.createElement('p');
    label.className = 'course-topbar-label';
    label.textContent = title;
    heading.replaceWith(label);
  }
  content.tabIndex = -1;
  portal.querySelector('.student-main').append(content);
  publicHeader.replaceWith(portal);
  PortalNavigation.connectStudent();
  document.querySelector('.site-footer')?.remove();
  document.body.classList.add('dashboard-body', 'student-catalogue');
  document.dispatchEvent(new Event('student:portal-mounted'));
}

const catalogue = document.querySelector('#view.catalogue');
if (catalogue) {
  try {
    if (sessionStorage.getItem('aotmsStudentName')) mountCataloguePortal(catalogue);
  } catch { /* The public catalogue still works when session storage is unavailable. */ }
}

const courseFallback = document.querySelector('#courseFallback');
if (courseFallback) {
  try {
    if (sessionStorage.getItem('aotmsStudentId')) {
      const header = document.createElement('div');
      header.className = 'site-header';
      courseFallback.before(header);
      mountCataloguePortal(courseFallback, 'Course details');
    }
  } catch { /* Public course access is still available. */ }
}
