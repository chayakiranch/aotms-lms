function connectDashboardControls() {
const studentShell = document.querySelector('#studentShell');
if (!studentShell || studentShell.dataset.controlsConnected) return;
studentShell.dataset.controlsConnected = 'true';
const notificationWrap = document.querySelector('.notification-wrap');
const notificationButton = document.querySelector('#notificationButton');
const notificationPanel = document.querySelector('#notificationPanel');
const notificationClose = document.querySelector('#notificationClose');
const profileWrap = document.querySelector('.profile-wrap');
const profileButton = document.querySelector('#profileButton');
const profilePanel = document.querySelector('#profilePanel');
const profileClose = document.querySelector('#profileClose');
function setNotificationsOpen(open, restoreFocus = false) {
  notificationPanel.hidden = !open;
  notificationButton.setAttribute('aria-expanded', String(open));
  notificationButton.setAttribute('aria-label', open ? 'Close notifications' : 'Open notifications');
  if (open) notificationClose.focus();
  else if (restoreFocus) notificationButton.focus();
}

function setProfileOpen(open, restoreFocus = false) {
  profilePanel.hidden = !open;
  profileButton.setAttribute('aria-expanded', String(open));
  profileButton.setAttribute('aria-label', open ? 'Close account menu' : 'Open account menu');
  if (open) profileClose.focus();
  else if (restoreFocus) profileButton.focus();
}

if (notificationButton && notificationPanel && notificationClose) {
  notificationButton.addEventListener('click', () => {
    if (profilePanel && !profilePanel.hidden) setProfileOpen(false);
    setNotificationsOpen(notificationPanel.hidden, notificationPanel.hidden === false);
  });
  notificationClose.addEventListener('click', () => setNotificationsOpen(false, true));
}
if (profileButton && profilePanel && profileClose) {
  profileButton.addEventListener('click', () => {
    if (notificationPanel && !notificationPanel.hidden) setNotificationsOpen(false);
    setProfileOpen(profilePanel.hidden, profilePanel.hidden === false);
  });
  profileClose.addEventListener('click', () => setProfileOpen(false, true));
}
document.addEventListener('click', (event) => {
  if (notificationPanel && !notificationPanel.hidden && notificationWrap && !notificationWrap.contains(event.target)) {
    setNotificationsOpen(false);
  }
  if (profilePanel && !profilePanel.hidden && profileWrap && !profileWrap.contains(event.target)) {
    setProfileOpen(false);
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && notificationPanel && !notificationPanel.hidden) {
    setNotificationsOpen(false, true);
  }
  if (event.key === 'Escape' && profilePanel && !profilePanel.hidden) {
    setProfileOpen(false, true);
  }
});

let studentName = 'Student';
try {
  studentName = sessionStorage.getItem('aotmsStudentName') || studentName;
} catch {
  // Keep the dashboard usable if browser storage is unavailable.
}

document.querySelectorAll('#welcomeName, #sidebarName, #topbarName, #profilePanelTitle').forEach((element) => {
  element.textContent = studentName;
});
document.querySelectorAll('#sidebarAvatar, #topbarAvatar, #panelAvatar').forEach((element) => {
  if (!element.querySelector('img')) element.textContent = studentName.charAt(0).toUpperCase();
});

const certificateCount = document.querySelector('#dashboardCertificates');
if (!certificateCount) return;
document.addEventListener('DOMContentLoaded', async () => {
  const list = document.querySelector('#dashboardAchievementsList');
  const more = document.querySelector('#moreAchievements');
  const achievementIcon = kind => PortalNavigation.icon(kind === 'certificate' ? 'file-text' : 'award');
  const renderAchievements = (items = []) => {
    if (!list) return;
    list.replaceChildren();
    if (more) { more.hidden = true; more.setAttribute('aria-expanded', 'false'); more.textContent = 'More'; }
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'achievement-content achievement-empty';
      empty.innerHTML = '<span class="achievement-medal" aria-hidden="true"></span><div>' +
        '<h3>No achievements yet</h3>' +
        '<p>Complete lessons, pass assessments, or finish an eligible course to unlock your first achievement.</p>' +
        '<a class="text-link" href="courses.html">Explore courses <span aria-hidden="true">→</span></a></div>';
      empty.querySelector('.achievement-medal').append(achievementIcon('milestone'));
      list.append(empty);
      return;
    }
    const cards = [];
    for (const [index, item] of items.slice(0, 3).entries()) {
      const card = document.createElement('a');
      card.className = 'achievement-content achievement-entry';
      card.dataset.kind = item.kind;
      card.hidden = index >= 2;
      card.href = item.href || 'certificates.html';
      const medal = document.createElement('span');
      medal.className = 'achievement-medal';
      medal.setAttribute('aria-hidden', 'true');
      medal.append(achievementIcon(item.kind));
      const copy = document.createElement('div');
      const kicker = document.createElement('span');
      kicker.className = 'section-kicker';
      kicker.textContent = item.kind === 'certificate' ? 'CERTIFICATE' : 'MILESTONE';
      const title = document.createElement('h3');
      title.textContent = item.title;
      const desc = document.createElement('p');
      desc.textContent = item.subtitle || '';
      copy.append(kicker, title, desc);
      if (item.date) {
        const time = document.createElement('time');
        time.dateTime = item.date;
        time.textContent = new Date(item.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
        copy.append(time);
      }
      card.append(medal, copy);
      list.append(card);
      cards.push(card);
    }
    if (more && cards.length > 2) {
      more.hidden = false;
      more.onclick = () => {
        const expanded = more.getAttribute('aria-expanded') !== 'true';
        cards.slice(2).forEach(card => { card.hidden = !expanded; });
        more.setAttribute('aria-expanded', String(expanded));
        more.textContent = expanded ? 'Less' : 'More';
      };
    }
  };
  const loadCerts = async () => {
    try {
      const fetcher = window.StudentDashboardData?.fetchCached
        ? window.StudentDashboardData.fetchCached('certificates', 'me/dashboard/certificates')
        : courseApi.request('me/dashboard/certificates', { signedIn: true });
      const certificates = await fetcher;
      certificateCount.textContent = certificates.count;
      document.querySelector('#dashboardCertificateTypes').textContent = certificates.count
        ? 'Across ' + certificates.typeCount + (certificates.typeCount === 1 ? ' course type' : ' course types')
        : 'No certificates yet';
      renderAchievements(certificates.achievements || []);
    } catch {
      certificateCount.textContent = '—';
      document.querySelector('#dashboardCertificateTypes').textContent = 'Certificates unavailable';
      if (list) {
        list.replaceChildren();
        const err = document.createElement('p');
        err.textContent = 'Achievements could not be loaded. ';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-outline btn-sm';
        retry.textContent = 'Retry';
        retry.addEventListener('click', loadCerts);
        err.append(retry);
        list.append(err);
      }
    }
  };
  loadCerts();
});
}
document.addEventListener('student:portal-mounted', connectDashboardControls);
connectDashboardControls();
