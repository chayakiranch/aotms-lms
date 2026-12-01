(() => {
const studentShell = document.querySelector('#studentShell');
if (!studentShell) return;
const sidebarToggle = document.querySelector('#sidebarToggle');
const sidebarBackdrop = document.querySelector('#sidebarBackdrop');
const sidebarPin = document.querySelector('#sidebarPin');
const notificationWrap = document.querySelector('.notification-wrap');
const notificationButton = document.querySelector('#notificationButton');
const notificationPanel = document.querySelector('#notificationPanel');
const notificationClose = document.querySelector('#notificationClose');
const profileWrap = document.querySelector('.profile-wrap');
const profileButton = document.querySelector('#profileButton');
const profilePanel = document.querySelector('#profilePanel');
const profileClose = document.querySelector('#profileClose');
const profileSignout = document.querySelector('#profileSignout');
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

notificationButton.addEventListener('click', () => {
  if (!profilePanel.hidden) setProfileOpen(false);
  setNotificationsOpen(notificationPanel.hidden, notificationPanel.hidden === false);
});
notificationClose.addEventListener('click', () => setNotificationsOpen(false, true));
profileButton.addEventListener('click', () => {
  if (!notificationPanel.hidden) setNotificationsOpen(false);
  setProfileOpen(profilePanel.hidden, profilePanel.hidden === false);
});
profileClose.addEventListener('click', () => setProfileOpen(false, true));
document.addEventListener('click', (event) => {
  if (!notificationPanel.hidden && !notificationWrap.contains(event.target)) {
    setNotificationsOpen(false);
  }
  if (!profilePanel.hidden && !profileWrap.contains(event.target)) {
    setProfileOpen(false);
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !notificationPanel.hidden) {
    setNotificationsOpen(false, true);
  }
  if (event.key === 'Escape' && !profilePanel.hidden) {
    setProfileOpen(false, true);
  }
});

let studentName = 'Student';
let studentPhoto = '';
try {
  studentName = sessionStorage.getItem('aotmsStudentName') || studentName;
  const profile = JSON.parse(sessionStorage.getItem('aotmsDemoSettings'));
  studentName = profile?.name || studentName;
  studentPhoto = profile?.photo || '';
} catch {
  // Keep the dashboard usable if browser storage is unavailable.
}

document.querySelectorAll('#welcomeName, #sidebarName, #topbarName, #profilePanelTitle').forEach((element) => {
  element.textContent = studentName;
});
document.querySelectorAll('#sidebarAvatar, #topbarAvatar, #panelAvatar').forEach((element) => {
  if (studentPhoto) {
    const image = document.createElement('img');
    image.src = studentPhoto;
    image.alt = '';
    element.replaceChildren(image);
  } else {
    element.textContent = studentName.charAt(0).toUpperCase();
  }
});

const featuredLearningItem = document.querySelector('.learning-item');
const welcomeProgressCard = document.querySelector('.welcome-progress-card');
if (featuredLearningItem && welcomeProgressCard) {
  const sourceTrack = featuredLearningItem.querySelector('.progress-track');
  const sourceTitle = featuredLearningItem.querySelector('.learning-info h3');
  const progress = Number(sourceTrack?.getAttribute('aria-valuenow')) || 0;
  const value = welcomeProgressCard.querySelector('.welcome-progress-value');
  const bar = welcomeProgressCard.querySelector('.welcome-progress-track');
  const title = welcomeProgressCard.querySelector('h3');
  value.firstChild.textContent = String(progress);
  bar.setAttribute('aria-valuenow', String(progress));
  bar.querySelector('i').style.width = `${progress}%`;
  title.textContent = sourceTitle.textContent;
  welcomeProgressCard.setAttribute('aria-label', `${sourceTitle.textContent} course progress, ${progress} percent`);
}

function setSidebarOpen(open) {
  studentShell.classList.toggle('sidebar-open', open);
  sidebarBackdrop.hidden = !open;
  sidebarToggle.setAttribute('aria-expanded', String(open));
  sidebarToggle.setAttribute('aria-label', open ? 'Close dashboard menu' : 'Open dashboard menu');
}

const sidebarPinned = (() => {
  try { return localStorage.getItem('aotmsSidebarPinned') === '1'; }
  catch { return false; }
})();
function setSidebarPinned(pinned) {
  studentShell.classList.toggle('sidebar-pinned', pinned);
  sidebarPin.setAttribute('aria-pressed', String(pinned));
  sidebarPin.setAttribute('aria-label', pinned ? 'Unpin sidebar' : 'Pin sidebar open');
  sidebarPin.title = pinned ? 'Unpin sidebar' : 'Pin sidebar open';
  try { localStorage.setItem('aotmsSidebarPinned', pinned ? '1' : '0'); }
  catch { /* Pinning still works for this page if storage is unavailable. */ }
}
setSidebarPinned(sidebarPinned);
sidebarPin.addEventListener('click', () => setSidebarPinned(!studentShell.classList.contains('sidebar-pinned')));

sidebarToggle.addEventListener('click', () => {
  setSidebarOpen(!studentShell.classList.contains('sidebar-open'));
});
sidebarBackdrop.addEventListener('click', () => setSidebarOpen(false));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && studentShell.classList.contains('sidebar-open')) {
    setSidebarOpen(false);
    sidebarToggle.focus();
  }
});
document.querySelectorAll('.student-nav-link').forEach((link) => {
  link.addEventListener('click', () => setSidebarOpen(false));
});

const goalRows = [...document.querySelectorAll('.goal-row')];
const goalBadge = document.querySelector('.goal-badge');
function updateGoals() {
  const completed = goalRows.filter((row) => row.querySelector('input').checked).length;
  goalRows.forEach((row) => {
    const done = row.querySelector('input').checked;
    row.classList.toggle('complete', done);
    row.querySelector('.goal-status').textContent = done ? 'DONE' : 'UP NEXT';
    row.querySelector('.goal-status').classList.toggle('upcoming-status', !done);
  });
  goalBadge.textContent = `${completed} of ${goalRows.length} done`;
}
goalRows.forEach((row) => row.querySelector('input').addEventListener('change', updateGoals));

document.querySelector('#signOutLink').addEventListener('click', () => {
  try {
    sessionStorage.removeItem('aotmsStudentName');
    sessionStorage.removeItem('aotmsDemoSettings');
  } catch {
    // Navigation still works if browser storage is unavailable.
  }
});

profileSignout.addEventListener('click', (event) => {
  try {
    sessionStorage.removeItem('aotmsStudentName');
    sessionStorage.removeItem('aotmsDemoSettings');
  } catch {
    // The sign-out link can still navigate if browser storage is unavailable.
  }
});
})();
