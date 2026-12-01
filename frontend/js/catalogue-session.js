let studentName = '';
try {
  studentName = sessionStorage.getItem('aotmsStudentName') || '';
} catch {
  // Keep the public catalogue available if browser storage is unavailable.
}

if (studentName) {
  document.body.classList.add('student-catalogue');

  const brandLink = document.querySelector('.site-header-inner > .brand');
  if (brandLink) brandLink.href = 'dashboard.html';
  const footerBrandLink = document.querySelector('footer .footer-brand .brand');
  if (footerBrandLink) footerBrandLink.href = 'dashboard.html';

  function makeLink(label, href, current = false) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    if (current) link.setAttribute('aria-current', 'page');
    return link;
  }

  const dashboardLinks = [
    ['Dashboard', 'dashboard.html'],
    ['My courses', 'my-courses.html'],
    ['Browse courses', 'courses.html', true],
    ['Study planner', 'study-planner.html'],
    ['Certificates', 'certificates.html']
  ];

  const desktopNav = document.querySelector('.public-nav');
  desktopNav?.replaceChildren(...dashboardLinks.map(([label, href, current]) => makeLink(label, href, current)));

  const mobileNav = document.querySelector('.mobile-menu nav');
  mobileNav?.replaceChildren(...dashboardLinks.map(([label, href, current]) => makeLink(label, href, current)));

  const headerActions = document.querySelector('.header-actions');
  const dashboardButton = makeLink('Dashboard', 'dashboard.html');
  dashboardButton.className = 'btn btn-ghost btn-sm';
  const signOutButton = makeLink('Sign out', 'login.html');
  signOutButton.className = 'btn btn-primary btn-sm';
  signOutButton.id = 'catalogueSignOut';
  const themeButton = headerActions?.querySelector('[data-theme-toggle]');
  headerActions?.replaceChildren(...[themeButton, dashboardButton, signOutButton].filter(Boolean));

  const exploreFooter = document.querySelector('footer [aria-labelledby="footer-explore"]');
  exploreFooter?.replaceChildren(
    Object.assign(document.createElement('h2'), { id: 'footer-explore', textContent: 'Your learning' }),
    makeLink('Dashboard', 'dashboard.html'),
    makeLink('My courses', 'my-courses.html'),
    makeLink('Study planner', 'study-planner.html')
  );

  const accountFooter = document.querySelector('footer [aria-labelledby="footer-account"]');
  if (accountFooter) {
    const supportLink = accountFooter.querySelector('a[href^="mailto:"]');
    const footerLinks = [
      Object.assign(document.createElement('h2'), { id: 'footer-account', textContent: 'Account' }),
      makeLink(`Signed in as ${studentName}`, 'dashboard.html'),
      makeLink('Sign out', 'login.html')
    ];
    if (supportLink) footerLinks.push(supportLink);
    accountFooter.replaceChildren(...footerLinks);
  }

  const mobileSignOut = makeLink('Sign out', 'login.html');
  mobileNav?.append(mobileSignOut);

  [signOutButton, accountFooter?.querySelector('a[href="login.html"]'), mobileSignOut].filter(Boolean).forEach((link) => {
    link.addEventListener('click', () => {
      try { sessionStorage.removeItem('aotmsStudentName'); sessionStorage.removeItem('aotmsDemoSettings'); } catch { /* Navigation still works. */ }
    });
  });

}
