(() => {
  const STORAGE_KEY = 'aotmsAdminDemoData';
  const initialData = {
    students: [
      { id: 'ST-1048', name: 'Maya Patel', email: 'maya.patel@example.test', courses: 2, currentCourse: 'Web Development Foundations', currentVideo: 'Flexbox layouts', progress: 72, lastActive: 'Today, 10:42 AM', status: 'Active' },
      { id: 'ST-1031', name: 'Arjun Rao', email: 'arjun.rao@example.test', courses: 3, currentCourse: 'Python Programming', currentVideo: 'Functions and parameters', progress: 54, lastActive: 'Today, 9:18 AM', status: 'Active' },
      { id: 'ST-0987', name: 'Nina Shah', email: 'nina.shah@example.test', courses: 1, currentCourse: 'Web Development Foundations', currentVideo: 'Responsive images', progress: 100, lastActive: 'Yesterday', status: 'Active' },
      { id: 'ST-0964', name: 'Ishaan Mehta', email: 'ishaan.mehta@example.test', courses: 2, currentCourse: 'SQL Essentials', currentVideo: 'Filtering rows with WHERE', progress: 28, lastActive: 'Nov 30', status: 'Suspended' },
      { id: 'ST-0912', name: 'Sara Thomas', email: 'sara.thomas@example.test', courses: 2, currentCourse: 'SQL Essentials', currentVideo: 'Working with joins', progress: 41, lastActive: 'Today, 8:07 AM', status: 'Active' },
      { id: 'ST-0881', name: 'Ravi Kumar', email: 'ravi.kumar@example.test', courses: 1, currentCourse: 'Python Programming', currentVideo: 'Working with dictionaries', progress: 22, lastActive: '12 days ago', status: 'Active' }
    ],
    courses: [
      { id: 'CR-001', name: 'Web Development Foundations', category: 'Web development', students: 248, price: '₹1,499', status: 'Published' },
      { id: 'CR-002', name: 'Python Programming', category: 'Programming', students: 193, price: '₹1,799', status: 'Published' },
      { id: 'CR-003', name: 'SQL Essentials', category: 'Databases', students: 126, price: '₹999', status: 'Published' },
      { id: 'CR-004', name: 'JavaScript Projects', category: 'Web development', students: 0, price: '₹1,299', status: 'Draft' }
    ],
    certificates: [
      { id: 'AOTMS-2026-0117', student: 'Nina Shah', course: 'Web Development Foundations', date: 'Nov 28, 2026', status: 'Issued' },
      { id: 'AOTMS-2026-0098', student: 'Maya Patel', course: 'Python Programming', date: 'Nov 21, 2026', status: 'Issued' },
      { id: 'AOTMS-2026-0001', student: 'Ishaan Mehta', course: 'SQL Essentials', date: 'Oct 14, 2026', status: 'Revoked' },
    ],
    activity: [
      { id: 'EV-101', student: 'Maya Patel', course: 'Web Development Foundations', event: 'Studying', duration: '18 min', time: 'Today, 10:42 AM' },
      { id: 'EV-102', student: 'Arjun Rao', course: 'Python Programming', event: 'Signed in', duration: '—', time: 'Today, 9:18 AM' },
      { id: 'EV-103', student: 'Sara Thomas', course: 'SQL Essentials', event: 'Completed', duration: '12 min', time: 'Today, 8:07 AM' },
      { id: 'EV-104', student: 'Nina Shah', course: 'Web Development Foundations', event: 'Signed in', duration: '—', time: 'Yesterday, 6:34 PM' },
      { id: 'EV-105', student: 'Ishaan Mehta', course: 'Python Programming', event: 'Studying', duration: '24 min', time: 'Nov 30, 4:12 PM' }
    ],
    admins: [
      { id: 'AD-001', name: 'AOTMS Admin', email: 'admin@aotms.example.test', role: 'Owner', status: 'Active' }
    ],
    payments: [
      { id: 'PM-0042', student: 'Maya Patel', course: 'Web Development Foundations', amount: 1499, method: 'UPI', status: 'Paid', date: 'Dec 2, 2026' },
      { id: 'PM-0041', student: 'Arjun Rao', course: 'Python Programming', amount: 1799, method: 'Card', status: 'Paid', date: 'Dec 2, 2026' },
      { id: 'PM-0040', student: 'Sara Thomas', course: 'SQL Essentials', amount: 999, method: 'UPI', status: 'Pending', date: 'Dec 1, 2026' },
      { id: 'PM-0038', student: 'Nina Shah', course: 'Web Development Foundations', amount: 1499, method: 'Card', status: 'Refunded', date: 'Nov 28, 2026' },
      { id: 'PM-0036', student: 'Ishaan Mehta', course: 'SQL Essentials', amount: 999, method: 'UPI', status: 'Failed', date: 'Nov 26, 2026' }
    ],
    audit: [
      { id: 'AU-004', actor: 'AOTMS Admin', action: 'Reviewed course catalogue', target: '4 courses', category: 'Record', time: 'Today, 9:35 AM' },
      { id: 'AU-003', actor: 'AOTMS Admin', action: 'Checked student activity', target: 'Activity reports', category: 'Record', time: 'Today, 9:12 AM' },
      { id: 'AU-002', actor: 'AOTMS Admin', action: 'Updated course visibility', target: 'JavaScript Projects', category: 'Course', time: 'Yesterday, 4:20 PM' },
      { id: 'AU-001', actor: 'AOTMS Admin', action: 'Signed in', target: 'Admin workspace', category: 'Administrator', time: 'Yesterday, 9:10 AM' }
    ],
    supportTickets: [
      { id: 'TK-2408', studentId: 'ST-1048', student: 'Maya Patel', topic: 'Video will not load', course: 'Web Development Foundations', status: 'Open', time: 'Today, 10:16 AM' },
      { id: 'TK-2397', studentId: 'ST-0912', student: 'Sara Thomas', topic: 'Course progress did not update', course: 'SQL Essentials', status: 'In progress', time: 'Yesterday, 3:42 PM' },
      { id: 'TK-2384', studentId: 'ST-1031', student: 'Arjun Rao', topic: 'Need help accessing a quiz', course: 'Python Programming', status: 'Open', time: 'Nov 30, 1:20 PM' }
    ]
  };

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  let data = clone(initialData);
  let shouldSeedInsightRecords = true;
  try {
    shouldSeedInsightRecords = localStorage.getItem('aotmsAdminInsightSamplesSeeded') !== '1';
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      for (const key of Object.keys(data)) if (Array.isArray(parsed[key])) data[key] = parsed[key];
      if (Array.isArray(parsed.students)) {
        const defaults = new Map(initialData.students.map((student) => [student.id, student]));
        data.students = parsed.students.map((student) => ({ ...defaults.get(student.id), ...student }));
        if (shouldSeedInsightRecords) {
          const sample = initialData.students.find((student) => student.id === 'ST-0881');
          if (sample && !data.students.some((student) => student.id === sample.id)) data.students.push(sample);
        }
      }
      if (Array.isArray(parsed.certificates)) data.certificates = parsed.certificates.filter((certificate) => certificate.status !== 'Review');
      if (Array.isArray(parsed.audit)) data.audit = parsed.audit.map((entry) => ({ ...entry, category: entry.category || (/student/i.test(entry.action) ? 'Student account' : /course/i.test(entry.action) ? 'Course' : /certificate/i.test(entry.action) ? 'Certificate' : /admin|profile/i.test(entry.action) ? 'Administrator' : 'Record') }));
    }
    localStorage.setItem('aotmsAdminInsightSamplesSeeded', '1');
  } catch {
    // A browser with storage disabled can still use this demo for the current page.
  }

  const status = document.querySelector('#adminStatus');
  const dialog = document.querySelector('#recordDialog');
  const form = document.querySelector('#recordForm');
  const fields = document.querySelector('#recordFields');
  let editing = null;

  function announce(message) { status.textContent = message; }
  function persist(message = 'Demo changes are saved in this browser only.') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      announce(message);
    } catch {
      announce('This browser blocked local storage. The change is temporary and will reset when you leave.');
    }
  }
  function addAudit(action, target) {
    const category = /student/i.test(action) ? 'Student account' : /course/i.test(action) ? 'Course' : /certificate/i.test(action) ? 'Certificate' : /admin|profile/i.test(action) ? 'Administrator' : 'Record';
    data.audit.unshift({ id: `AU-${Date.now()}`, actor: document.querySelector('#adminTopbarName')?.textContent || 'AOTMS Admin', action, target, category, time: 'Just now' });
    data.audit = data.audit.slice(0, 60);
  }
  function syncCompletedCourseCertificates() {
    const completed = data.students.filter((student) => Number(student.progress) >= 100 && student.currentCourse);
    completed.forEach((student) => {
      const exists = data.certificates.some((certificate) => certificate.student === student.name && certificate.course === student.currentCourse);
      if (exists) return;
      const now = new Date();
      const date = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      const certificate = { id: `AOTMS-${now.getFullYear()}-${String(Date.now()).slice(-6)}`, student: student.name, course: student.currentCourse, date, status: 'Issued' };
      data.certificates.unshift(certificate);
      addAudit('Automatically issued course certificate', certificate.id);
      persist('A course completion automatically issued a certificate in this browser.');
    });
  }
  function addEvent(student, course, event, duration = '—') {
    const entry = {
      id: `EV-${Date.now()}`,
      student,
      course,
      event,
      duration,
      time: 'Just now'
    };
    data.activity.unshift(entry);
    data.activity = data.activity.slice(0, 30);
  }
  function pill(value) {
    const cls = value === 'Active' || value === 'Published' || value === 'Issued' || value === 'Studying' || value === 'Paid'
      ? '' : value === 'Suspended' || value === 'Draft' || value === 'Pending' ? 'is-warn' : value === 'Revoked' || value === 'Failed' ? 'is-danger' : 'is-muted';
    return `<span class="status-pill ${cls}">${escapeHTML(value)}</span>`;
  }

  function renderStats() {
    const active = data.students.filter((student) => student.status === 'Active').length;
    const current = new Set(data.activity.filter((event) => event.event === 'Studying' && /^(Today|Just now)/.test(event.time)).map((event) => event.student)).size;
    const issued = data.certificates.filter((certificate) => certificate.status === 'Issued').length;
    const stats = [
      ['♙', 'Total students', data.students.length, 'Registered accounts', 'students'],
      ['●', 'Active now', current, 'Students currently studying', 'activity'],
      ['▤', 'Courses', data.courses.length, `${data.courses.filter((course) => course.status === 'Published').length} published · ${active} active students`, 'courses'],
      ['✧', 'Certificates', issued, 'Currently issued credentials', 'certificates']
    ];
    document.querySelector('#adminStats').innerHTML = stats.map(([icon, label, value, note, view]) =>
      `<button class="admin-stat" type="button" data-stat-view="${view}" aria-label="${escapeHTML(label)}: ${value}. Open ${escapeHTML(view)}"><span class="admin-stat-head"><span class="admin-stat-icon" aria-hidden="true">${icon}</span>${escapeHTML(label)}</span><strong>${value}</strong><small>${escapeHTML(note)}</small></button>`
    ).join('');
  }

  function renderOverview() {
    const recent = data.activity.slice(0, 4);
    document.querySelector('#recentSignins').innerHTML = recent.length ? recent.map((event) =>
      `<div class="admin-event"><span class="admin-event-icon" aria-hidden="true">${event.event === 'Completed' ? '✓' : event.event === 'Studying' ? '◷' : '↗'}</span><span><b>${escapeHTML(event.student)} · ${escapeHTML(event.event.toLowerCase())}</b><small>${escapeHTML(event.course)}</small></span><time>${escapeHTML(event.time)}</time></div>`
    ).join('') : '<p class="admin-empty">No recent activity.</p>';

    const courses = data.courses.filter((course) => course.status === 'Published');
    const max = Math.max(1, ...courses.map((course) => Number(course.students) || 0));
    document.querySelector('#enrollmentSummary').innerHTML = courses.length ? courses.slice(0, 5).map((course) => {
      const count = Number(course.students) || 0;
      return `<div><div class="enrollment-row-head"><b>${escapeHTML(course.name)}</b><span>${count} students</span></div><div class="enrollment-track" role="img" aria-label="${count} students enrolled"><i style="width:${Math.max(3, Math.round(count / max * 100))}%"></i></div></div>`;
    }).join('') : '<p class="admin-empty">No published courses yet.</p>';

    const needsAttention = data.students.filter((student) => student.status === 'Suspended' || Number(student.progress) < 30 || /(?:[7-9]|[1-9]\d+) days ago/i.test(student.lastActive || ''));
    document.querySelector('#attentionList').innerHTML = needsAttention.length ? needsAttention.slice(0, 5).map((student) => {
      const reason = student.status === 'Suspended' ? 'Account suspended' : /days ago/i.test(student.lastActive || '') ? `Inactive ${student.lastActive}` : `Progress is ${Number(student.progress) || 0}%`;
      return `<article class="attention-row"><span class="record-avatar" aria-hidden="true">${escapeHTML(student.name.slice(0,1).toUpperCase())}</span><div class="overview-row-copy"><b>${escapeHTML(student.name)}</b><small>${escapeHTML(reason)} · ${escapeHTML(student.currentCourse || 'No course')}</small><small>Current lesson: ${escapeHTML(student.currentVideo || 'Not started')}</small></div><button class="row-action" type="button" data-attention-student="${escapeHTML(student.id)}">Review</button></article>`;
    }).join('') : '<div class="overview-empty"><b>All learners are on track</b><span>No accounts need attention right now.</span></div>';

    const issued = data.certificates.filter((certificate) => certificate.status === 'Issued').slice(0, 4);
    document.querySelector('#certificateReviewList').innerHTML = issued.length ? issued.map((certificate) => `<article class="review-row"><div class="overview-row-copy"><b>${escapeHTML(certificate.student)}</b><small>${escapeHTML(certificate.course)} · ${escapeHTML(certificate.id)}</small></div><span class="certificate-auto-pill">Issued</span></article>`).join('') : '<div class="overview-empty"><b>No certificates issued yet</b><span>They will appear here when course completions are recorded.</span></div>';

    const tickets = data.supportTickets || [];
    document.querySelector('#supportTicketCount').textContent = `${tickets.filter((ticket) => ticket.status !== 'Resolved').length} open`;
    document.querySelector('#supportTicketList').innerHTML = tickets.length ? tickets.slice(0, 3).map((ticket) => `<article class="support-ticket-row"><span class="ticket-icon" aria-hidden="true">!</span><div class="overview-row-copy"><b>${escapeHTML(ticket.topic)}</b><small>${escapeHTML(ticket.student)} · ${escapeHTML(ticket.course)} · ${escapeHTML(ticket.id)}</small></div><span class="ticket-status">${escapeHTML(ticket.status)}</span><button class="row-action" type="button" data-ticket-student="${escapeHTML(ticket.studentId)}">View</button></article>`).join('') : '<div class="overview-empty"><b>No student issues</b><span>New support tickets will appear here.</span></div>';

    const paid = data.payments.filter((payment) => payment.status === 'Paid').reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const pending = data.payments.filter((payment) => payment.status === 'Pending').length;
    document.querySelector('#paymentOverview').innerHTML = `<div class="payment-summary"><div><span>Paid in demo records</span><b>₹${paid.toLocaleString('en-IN')}</b></div><div><span>Pending</span><b>${pending}</b></div></div><div class="overview-payment-list">${data.payments.slice(0,3).map((payment) => `<div class="overview-payment"><span><b>${escapeHTML(payment.student)}</b><small>${escapeHTML(payment.course)}</small></span><span class="overview-payment-value"><b>₹${Number(payment.amount || 0).toLocaleString('en-IN')}</b>${pill(payment.status)}</span></div>`).join('') || '<p class="admin-empty">No payment records.</p>'}</div>`;
    document.querySelector('#paymentsDialogRows').innerHTML = data.payments.map((payment) => `<tr><td><b>${escapeHTML(payment.id)}</b></td><td><div class="course-cell"><b>${escapeHTML(payment.student)}</b><small>${escapeHTML(payment.course)}</small></div></td><td>₹${Number(payment.amount || 0).toLocaleString('en-IN')}</td><td>${escapeHTML(payment.method)}</td><td>${pill(payment.status)}</td><td>${escapeHTML(payment.date)}</td></tr>`).join('');

    document.querySelector('#auditPreview').innerHTML = data.audit.slice(0,4).map((entry) => `<div class="audit-preview-row"><span class="audit-dot" aria-hidden="true"></span><span><b>${escapeHTML(entry.action)}</b><small>${escapeHTML(entry.actor)} · ${escapeHTML(entry.target)}</small></span><time>${escapeHTML(entry.time)}</time></div>`).join('') || '<div class="overview-empty"><b>No admin actions yet</b><span>Admin changes will appear here.</span></div>';
  }

  function visibleRecords(type) {
    const query = document.querySelector(`[data-search="${type}"]`)?.value.trim().toLowerCase() || '';
    const filter = document.querySelector(`[data-filter="${type}"]`)?.value || '';
    return data[type].filter((record) => {
      const text = Object.values(record).join(' ').toLowerCase();
      const matchesQuery = !query || text.includes(query);
      const statusValue = type === 'courses' ? record.status : type === 'activity' ? record.event : type === 'audit' ? record.category : record.status;
      return matchesQuery && (!filter || statusValue === filter);
    });
  }

  function studentRow(student) {
    const progress = Math.max(0, Math.min(100, Number(student.progress) || 0));
    const control = student.status === 'Active'
      ? '<button class="row-action" data-action="suspend">Suspend</button>'
      : '<button class="row-action" data-action="activate">Restore</button>';
    return `<tr><td><div class="record-name"><span class="record-avatar" aria-hidden="true">${escapeHTML(student.name.slice(0, 1).toUpperCase())}</span><span><b>${escapeHTML(student.name)}</b><small>${escapeHTML(student.email)} · ${escapeHTML(student.id)} · ${escapeHTML(student.courses)} courses</small></span></div></td><td><div class="course-cell"><b>${escapeHTML(student.currentCourse || 'Not started')}</b><small>Video: ${escapeHTML(student.currentVideo || 'No current video')}</small></div></td><td><div class="table-progress" role="img" aria-label="${progress}% progress"><i style="width:${progress}%"></i></div><span class="table-progress-value">${progress}% course progress</span></td><td>${escapeHTML(student.lastActive)}</td><td>${pill(student.status)}</td><td><div class="row-actions"><button class="row-action" data-action="edit">Edit</button><button class="row-action" data-action="reset">Reset access</button>${control}<button class="row-action is-danger" data-action="remove">Remove</button></div></td></tr>`;
  }

  function courseRow(course) {
    return `<tr><td><div class="course-cell"><b>${escapeHTML(course.name)}</b><small>${escapeHTML(course.id)}</small></div></td><td>${escapeHTML(course.category)}</td><td>${escapeHTML(course.students)}</td><td>${escapeHTML(course.price)}</td><td>${pill(course.status)}</td><td><div class="row-actions"><button class="row-action" data-action="edit">Edit</button><button class="row-action" data-action="learners">View learners</button><button class="row-action" data-action="toggle">${course.status === 'Published' ? 'Unpublish' : 'Publish'}</button><button class="row-action is-danger" data-action="remove">Remove</button></div></td></tr>`;
  }

  function certificateRow(certificate) {
    const action = certificate.status === 'Issued'
      ? '<button class="row-action is-danger" data-action="revoke">Revoke</button>'
      : '<button class="row-action" data-action="reinstate">Restore</button>';
    return `<tr><td><b>${escapeHTML(certificate.id)}</b></td><td>${escapeHTML(certificate.student)}</td><td>${escapeHTML(certificate.course)}</td><td>${escapeHTML(certificate.date)}</td><td>${pill(certificate.status)}${certificate.reason ? `<small class="table-subnote">${escapeHTML(certificate.reason)}</small>` : ''}</td><td><div class="row-actions"><button class="row-action" data-action="edit">Correct</button>${action}</div></td></tr>`;
  }

  function activityRow(event) {
    return `<tr><td><b>${escapeHTML(event.student)}</b></td><td>${escapeHTML(event.course)}</td><td>${pill(event.event)}</td><td>${escapeHTML(event.duration)}</td><td>${escapeHTML(event.time)}</td></tr>`;
  }
  function auditRow(entry) {
    return `<tr><td><b>${escapeHTML(entry.actor)}</b></td><td>${escapeHTML(entry.action)}</td><td>${escapeHTML(entry.target)}</td><td>${escapeHTML(entry.time)}</td></tr>`;
  }

  function renderTable(type, rowBuilder) {
    const rows = visibleRecords(type);
    const target = document.querySelector(`#${type}Rows`);
    target.innerHTML = rows.map(rowBuilder).join('');
    document.querySelector(`[data-count="${type}"]`).textContent = `${rows.length} of ${data[type].length} records`;
    document.querySelector(`[data-empty="${type}"]`).hidden = rows.length > 0;
  }
  function render() {
    renderStats();
    renderOverview();
    renderTable('students', studentRow);
    renderTable('courses', courseRow);
    renderTable('certificates', certificateRow);
    renderTable('activity', activityRow);
    renderTable('audit', auditRow);
    renderAdminAccounts();
    renderNotifications();
    document.querySelector('#profileStudentCount').textContent = data.students.length;
    document.querySelector('#profileCourseCount').textContent = data.courses.length;
    document.querySelector('#profileCertificateCount').textContent = data.certificates.filter((certificate) => certificate.status === 'Issued').length;
  }
  syncCompletedCourseCertificates();
  render();

  const titles = { overview: 'Overview', students: 'Students', courses: 'Courses', certificates: 'Certificates', activity: 'Activity reports', audit: 'Admin activity log', settings: 'Settings' };
  function showView(name) {
    document.querySelectorAll('[data-panel]').forEach((panel) => {
      const active = panel.dataset.panel === name;
      panel.hidden = !active;
      panel.classList.toggle('is-visible', active);
    });
    document.querySelectorAll('[data-view]').forEach((button) => {
      const active = button.dataset.view === name;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    document.querySelector('#pageTitle').textContent = titles[name] || titles.overview;
    document.querySelector('#adminContent').focus({ preventScroll: true });
  }
  document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => showView(button.dataset.view)));
  document.querySelectorAll('[data-open-view]').forEach((button) => button.addEventListener('click', (event) => {
    event.preventDefault();
    showView(button.dataset.openView);
    closePopover(adminProfilePanel, adminProfileButton);
  }));
  document.querySelector('#adminStats').addEventListener('click', (event) => {
    const card = event.target.closest('[data-stat-view]');
    if (!card) return;
    if (card.dataset.statView === 'activity') {
      document.querySelector('[data-filter="activity"]').value = 'Studying';
      renderTable('activity', activityRow);
    }
    showView(card.dataset.statView);
  });

  const adminProfile = (() => {
    try {
      return { name: 'AOTMS Admin', email: 'admin@aotms.example.test', ...JSON.parse(localStorage.getItem('aotmsAdminProfile') || '{}') };
    } catch {
      return { name: 'AOTMS Admin', email: 'admin@aotms.example.test' };
    }
  })();
  function syncAdminProfile() {
    const initial = adminProfile.name.trim().charAt(0).toUpperCase() || 'A';
    document.querySelectorAll('#adminTopbarName, #adminProfilePanelTitle').forEach((node) => { node.textContent = adminProfile.name; });
    document.querySelectorAll('#adminTopbarAvatar, #adminPanelAvatar').forEach((node) => { node.textContent = initial; });
    document.querySelector('#adminSettingName').value = adminProfile.name;
    document.querySelector('#adminSettingEmail').value = adminProfile.email;
  }
  function renderAdminAccounts() {
    document.querySelector('#adminAccounts').innerHTML = data.admins.map((admin) =>
      `<div class="admin-account-row"><span class="admin-account-avatar" aria-hidden="true">${escapeHTML(admin.name.slice(0,1).toUpperCase())}</span><span class="admin-account-copy"><b>${escapeHTML(admin.name)}</b><small>${escapeHTML(admin.email)} · ${escapeHTML(admin.role)}</small></span>${pill(admin.status)}<button class="row-action is-danger" type="button" data-remove-admin="${escapeHTML(admin.id)}" aria-label="Remove ${escapeHTML(admin.name)}">Remove</button></div>`
    ).join('') || '<p class="admin-empty">No administrator entries.</p>';
  }
  renderAdminAccounts();
  syncAdminProfile();

  const profileForm = document.querySelector('#adminProfileForm');
  profileForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = profileForm.elements.name.value.trim();
    const email = profileForm.elements.email.value.trim();
    const password = profileForm.elements.password.value;
    const confirmPassword = profileForm.elements.confirmPassword.value;
    const message = document.querySelector('#profileSaveStatus');
    if (password && password.length < 8) {
      message.textContent = 'Use at least 8 characters for the new password.';
      profileForm.elements.password.focus();
      return;
    }
    if (password !== confirmPassword) {
      message.textContent = password ? 'The new passwords do not match.' : 'Enter a new password in both fields, or leave both blank.';
      profileForm.elements.confirmPassword.focus();
      return;
    }
    adminProfile.name = name;
    adminProfile.email = email;
    addAudit('Updated administrator profile', name);
    const owner = data.admins.find((account) => account.role === 'Owner');
    if (owner) {
      owner.name = name;
      owner.email = email;
      renderAdminAccounts();
    }
    persist('Profile details saved in this browser.');
    try { localStorage.setItem('aotmsAdminProfile', JSON.stringify(adminProfile)); } catch { /* Keep the page working for this session. */ }
    syncAdminProfile();
    profileForm.elements.password.value = '';
    profileForm.elements.confirmPassword.value = '';
    message.textContent = password
      ? 'Name and email saved in this browser. Password changes require a connected account service.'
      : 'Name and email saved in this browser.';
  });

  const adminDialog = document.querySelector('#adminDialog');
  const adminAccountForm = document.querySelector('#adminAccountForm');
  document.querySelector('#addAdminButton').addEventListener('click', () => {
    adminAccountForm.reset();
    adminDialog.showModal();
  });
  document.querySelectorAll('[data-close-admin-dialog]').forEach((button) => button.addEventListener('click', () => adminDialog.close()));
  adminAccountForm.querySelectorAll('input').forEach((input) => input.addEventListener('input', () => input.setCustomValidity('')));
  adminAccountForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(adminAccountForm);
    const name = String(formData.get('name')).trim();
    const email = String(formData.get('email')).trim().toLowerCase();
    const password = String(formData.get('password'));
    const confirmPassword = String(formData.get('confirmPassword'));
    if (password.length < 8) {
      adminAccountForm.elements.password.setCustomValidity('Use at least 8 characters.');
      adminAccountForm.elements.password.reportValidity();
      return;
    }
    adminAccountForm.elements.password.setCustomValidity('');
    if (password !== confirmPassword) {
      adminAccountForm.elements.confirmPassword.setCustomValidity('The passwords do not match.');
      adminAccountForm.elements.confirmPassword.reportValidity();
      return;
    }
    adminAccountForm.elements.confirmPassword.setCustomValidity('');
    if (data.admins.some((admin) => admin.email.toLowerCase() === email)) {
      adminAccountForm.elements.email.setCustomValidity('An admin entry already uses this email.');
      adminAccountForm.elements.email.reportValidity();
      return;
    }
    const account = {
      id: `AD-${Date.now().toString().slice(-6)}`,
      name,
      email,
      role: String(formData.get('role')),
      status: 'Invited'
    };
    data.admins.push(account);
    addAudit('Added administrator entry', account.name);
    persist('Added a demo administrator entry. No invitation was sent and the password was discarded.');
    renderAdminAccounts();
    adminDialog.close();
  });
  document.querySelector('#adminAccounts').addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-admin]');
    if (!button) return;
    const account = data.admins.find((admin) => admin.id === button.dataset.removeAdmin);
    if (!account || account.role === 'Owner') return;
    if (!window.confirm(`Remove ${account.name} from the local demo list?`)) return;
    data.admins = data.admins.filter((admin) => admin.id !== account.id);
    addAudit('Removed administrator entry', account.name);
    persist('Removed the demo administrator entry from this browser.');
    renderAdminAccounts();
  });

  const adminShell = document.querySelector('.admin-shell');
  const adminSidebarPin = document.querySelector('#adminSidebarPin');
  function setAdminSidebarPinned(pinned) {
    adminShell.classList.toggle('sidebar-pinned', pinned);
    adminSidebarPin.setAttribute('aria-pressed', String(pinned));
    adminSidebarPin.setAttribute('aria-label', pinned ? 'Unpin sidebar' : 'Pin sidebar open');
    adminSidebarPin.title = pinned ? 'Unpin sidebar' : 'Pin sidebar open';
    try { localStorage.setItem('aotmsAdminSidebarPinned', pinned ? '1' : '0'); } catch { /* Pinning works for this page. */ }
  }
  let adminSidebarPinned = false;
  try { adminSidebarPinned = localStorage.getItem('aotmsAdminSidebarPinned') === '1'; } catch { /* Use collapsed default. */ }
  setAdminSidebarPinned(adminSidebarPinned);
  adminSidebarPin.addEventListener('click', () => setAdminSidebarPinned(!adminShell.classList.contains('sidebar-pinned')));

  const adminProfilePanel = document.querySelector('#adminProfilePanel');
  const adminProfileButton = document.querySelector('#adminProfileButton');
  const adminNotificationPanel = document.querySelector('#adminNotificationPanel');
  const adminNotificationButton = document.querySelector('#adminNotificationButton');
  const adminSearchPanel = document.querySelector('#adminSearchPanel');
  const adminSearchButton = document.querySelector('#adminSearchButton');
  function closePopover(panel, button) {
    if (!panel) return;
    panel.hidden = true;
    button?.setAttribute('aria-expanded', 'false');
  }
  function openPopover(panel, button) {
    const open = panel.hidden;
    [adminProfilePanel, adminNotificationPanel, adminSearchPanel].forEach((other) => {
      if (other !== panel) closePopover(other, other === adminProfilePanel ? adminProfileButton : other === adminNotificationPanel ? adminNotificationButton : adminSearchButton);
    });
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) panel.querySelector('input, button, a')?.focus();
  }
  adminProfileButton.addEventListener('click', () => openPopover(adminProfilePanel, adminProfileButton));
  adminNotificationButton.addEventListener('click', () => openPopover(adminNotificationPanel, adminNotificationButton));
  adminSearchButton.addEventListener('click', () => {
    openPopover(adminSearchPanel, adminSearchButton);
    if (!adminSearchPanel.hidden) document.querySelector('#adminSearchInput').focus();
  });
  document.querySelector('#adminNotificationClose').addEventListener('click', () => closePopover(adminNotificationPanel, adminNotificationButton));
  document.querySelector('#adminProfileClose').addEventListener('click', () => closePopover(adminProfilePanel, adminProfileButton));

  function renderNotifications() {
    const events = data.activity.slice(0, 4);
    document.querySelector('#adminNotifications').innerHTML = events.length
      ? events.map((event) => `<div class="admin-notification-item"><b>${escapeHTML(event.student)} · ${escapeHTML(event.event.toLowerCase())}</b><small>${escapeHTML(event.course)} · ${escapeHTML(event.time)}</small></div>`).join('')
      : '<div class="notification-empty"><span class="notification-empty-icon" aria-hidden="true">✓</span><b>No new notifications</b><p>You’re all caught up.</p></div>';
  }
  renderNotifications();

  const sectionLinks = [
    ['Overview', 'overview'], ['Students', 'students'], ['Courses', 'courses'],
    ['Certificates', 'certificates'], ['Activity reports', 'activity'], ['Admin activity log', 'audit'], ['Settings', 'settings']
  ];
  function renderAdminSearch(query = '') {
    const normalized = query.trim().toLowerCase();
    const matches = [];
    sectionLinks.forEach(([label, view]) => {
      if (!normalized || label.toLowerCase().includes(normalized)) matches.push({ label, meta: 'Admin section', view });
    });
    if (normalized) {
      data.students.filter((record) => `${record.name} ${record.email} ${record.currentCourse} ${record.currentVideo}`.toLowerCase().includes(normalized)).forEach((record) => matches.push({ label: record.name, meta: `Student · ${record.currentCourse}`, view: 'students', type: 'students', query: record.name }));
      data.courses.filter((record) => `${record.name} ${record.category}`.toLowerCase().includes(normalized)).forEach((record) => matches.push({ label: record.name, meta: `Course · ${record.students} students`, view: 'courses', type: 'courses', query: record.name }));
      data.certificates.filter((record) => `${record.id} ${record.student} ${record.course}`.toLowerCase().includes(normalized)).forEach((record) => matches.push({ label: record.id, meta: `Certificate · ${record.student}`, view: 'certificates', type: 'certificates', query: record.id }));
    }
    const unique = matches.slice(0, 10);
    document.querySelector('#adminSearchResults').innerHTML = unique.map((match, index) =>
      `<button type="button" class="site-search-result" data-search-view="${match.view}" data-search-type="${match.type || ''}" data-search-query="${escapeHTML(match.query || '')}"><span class="site-search-result-icon" aria-hidden="true">${index < sectionLinks.length ? '↗' : '⌕'}</span><span><b>${escapeHTML(match.label)}</b><small>${escapeHTML(match.meta)}</small></span></button>`
    ).join('');
    document.querySelector('#adminSearchEmpty').hidden = unique.length > 0;
  }
  renderAdminSearch();
  document.querySelector('#adminSearchInput').addEventListener('input', (event) => renderAdminSearch(event.target.value));
  document.querySelector('#adminSearchResults').addEventListener('click', (event) => {
    const result = event.target.closest('[data-search-view]');
    if (!result) return;
    showView(result.dataset.searchView);
    const type = result.dataset.searchType;
    if (type) {
      document.querySelector(`[data-filter="${type}"]`).value = '';
      document.querySelector(`[data-search="${type}"]`).value = result.dataset.searchQuery;
      renderTable(type, { students: studentRow, courses: courseRow, certificates: certificateRow }[type]);
    }
    closePopover(adminSearchPanel, adminSearchButton);
  });
  document.addEventListener('click', (event) => {
    const popovers = [
      [adminSearchPanel, document.querySelector('#adminSearchWrap'), adminSearchButton],
      [adminNotificationPanel, adminNotificationPanel.closest('.notification-wrap'), adminNotificationButton],
      [adminProfilePanel, adminProfilePanel.closest('.profile-wrap'), adminProfileButton]
    ];
    popovers.forEach(([panel, wrap, button]) => {
      if (!panel.hidden && !wrap.contains(event.target)) closePopover(panel, button);
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    closePopover(adminSearchPanel, adminSearchButton);
    closePopover(adminNotificationPanel, adminNotificationButton);
    closePopover(adminProfilePanel, adminProfileButton);
  });

  const schemas = {
    students: [
      ['name', 'Full name', 'text'], ['email', 'Email address', 'email'], ['courses', 'Enrolled courses', 'number'], ['currentCourse', 'Current course', 'text'], ['currentVideo', 'Current video or lesson', 'text'], ['progress', 'Course progress (%)', 'number'], ['lastActive', 'Last active', 'text'], ['status', 'Account status', 'select', ['Active', 'Suspended']]
    ],
    courses: [
      ['name', 'Course title', 'text'], ['category', 'Category', 'text'], ['students', 'Enrolled students', 'number'], ['price', 'Price', 'text'], ['status', 'Visibility', 'select', ['Published', 'Draft']]
    ],
    certificates: [
      ['id', 'Certificate ID', 'text'], ['student', 'Student name', 'text'], ['course', 'Course name', 'text'], ['date', 'Issue date', 'text'], ['status', 'Credential status', 'select', ['Issued', 'Revoked']]
    ]
  };
  function openEditor(type, record = null) {
    editing = { type, id: record?.id || null };
    document.querySelector('#recordDialogTitle').textContent = record ? `Edit ${type.slice(0, -1)}` : `Add ${type.slice(0, -1)}`;
    fields.innerHTML = schemas[type].map(([key, label, inputType, options]) => {
      const value = record?.[key] ?? (inputType === 'select' ? options[0] : '');
      const control = inputType === 'select'
        ? `<select name="${key}" required>${options.map((option) => `<option ${value === option ? 'selected' : ''}>${escapeHTML(option)}</option>`).join('')}</select>`
        : `<input name="${key}" type="${inputType}" value="${escapeHTML(value)}" ${inputType === 'number' ? 'min="0" max="100000"' : ''} required>`;
      return `<label>${escapeHTML(label)}${control}</label>`;
    }).join('');
    dialog.showModal();
  }

  document.querySelectorAll('[data-add]').forEach((button) => button.addEventListener('click', () => openEditor(button.dataset.add)));
  document.querySelectorAll('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => dialog.close()));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!editing) return;
    const value = Object.fromEntries(new FormData(form).entries());
    for (const [key, , type] of schemas[editing.type]) {
      if (type === 'number') value[key] = Number(value[key]) || 0;
    }
    const records = data[editing.type];
    const original = editing.id ? records.find((record) => record.id === editing.id) : null;
    if (original) {
      Object.assign(original, value);
      if (editing.type === 'students') syncCompletedCourseCertificates();
      addAudit(`Updated ${editing.type.slice(0,-1)} record`, value.name || value.id || value.student || 'Demo record');
      announce(`Updated ${value.name || value.id || 'demo record'}. Saved in this browser only.`);
    } else {
      const idField = editing.type === 'certificates' ? 'id' : null;
      const record = { ...value };
      if (!idField) record.id = `${editing.type.slice(0, -1).toUpperCase()}-${Date.now().toString().slice(-6)}`;
      if (editing.type === 'students') addEvent(record.name, 'Account management', 'Account created');
      records.unshift(record);
      if (editing.type === 'students') syncCompletedCourseCertificates();
      addAudit(`Added ${editing.type.slice(0,-1)} record`, record.name || record.id || record.student || 'Demo record');
      announce('Added demo record. Saved in this browser only.');
    }
    persist();
    render();
    dialog.close();
    editing = null;
  });

  const paymentsDialog = document.querySelector('#paymentsDialog');
  document.querySelectorAll('[data-open-payments]').forEach((button) => button.addEventListener('click', () => paymentsDialog.showModal()));
  document.querySelectorAll('[data-close-payments]').forEach((button) => button.addEventListener('click', () => paymentsDialog.close()));
  paymentsDialog.addEventListener('click', (event) => { if (event.target === paymentsDialog) paymentsDialog.close(); });

  document.querySelectorAll('[data-search], [data-filter]').forEach((control) => {
    control.addEventListener('input', render);
    control.addEventListener('change', render);
  });

  document.querySelector('#adminContent').addEventListener('click', (event) => {
    const attentionButton = event.target.closest('[data-attention-student]');
    if (attentionButton) {
      showView('students');
      document.querySelector('[data-search="students"]').value = attentionButton.dataset.attentionStudent;
      document.querySelector('[data-filter="students"]').value = '';
      const student = data.students.find((item) => item.id === attentionButton.dataset.attentionStudent);
      document.querySelector('[data-search="students"]').value = student?.name || '';
      renderTable('students', studentRow);
      return;
    }
    const ticketButton = event.target.closest('[data-ticket-student]');
    if (ticketButton) {
      const student = data.students.find((item) => item.id === ticketButton.dataset.ticketStudent);
      if (!student) return;
      showView('students');
      document.querySelector('[data-search="students"]').value = student.name;
      document.querySelector('[data-filter="students"]').value = '';
      renderTable('students', studentRow);
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const row = button.closest('tr');
    const table = button.closest('[data-panel]')?.dataset.panel;
    const type = table;
    if (!row || !type || !data[type]) return;
    const rows = visibleRecords(type);
    const rowIndex = [...row.parentElement.children].indexOf(row);
    const record = rows[rowIndex];
    if (!record) return;
    const action = button.dataset.action;
    const label = record.name || record.id || record.student;

    if (action === 'learners') {
      showView('students');
      document.querySelector('[data-filter="students"]').value = '';
      document.querySelector('[data-search="students"]').value = record.name;
      renderTable('students', studentRow);
      return;
    }
    if (action === 'edit') {
      openEditor(type, record);
      return;
    }
    if (action === 'reset') {
      if (!window.confirm(`Reset access for ${label}? This is a demo action and will not change a real account.`)) return;
      addEvent(label, 'Account access', 'Access reset');
      addAudit('Reset student access', label);
      persist('Demo access reset recorded locally. No real account was changed.');
    } else if (action === 'suspend' || action === 'activate') {
      const next = action === 'suspend' ? 'Suspended' : 'Active';
      if (!window.confirm(`${next === 'Suspended' ? 'Suspend' : 'Restore'} ${label} in this demo?`)) return;
      record.status = next;
      addAudit(`Student ${next.toLowerCase()}`, label);
      persist(`Student marked ${next.toLowerCase()} in this browser only.`);
    } else if (action === 'toggle') {
      const next = record.status === 'Published' ? 'Draft' : 'Published';
      if (!window.confirm(`${next === 'Draft' ? 'Unpublish' : 'Publish'} “${label}” in this demo?`)) return;
      record.status = next;
      addAudit(`Course ${next.toLowerCase()}`, label);
      persist(`Course visibility changed to ${next.toLowerCase()} locally.`);
    } else if (action === 'revoke' || action === 'reinstate') {
      const next = action === 'revoke' ? 'Revoked' : 'Issued';
      if (!window.confirm(`${next === 'Revoked' ? 'Revoke' : 'Restore'} certificate ${record.id} in this demo?`)) return;
      record.status = next;
      addAudit(`Certificate ${next.toLowerCase()}`, record.id);
      persist(`Certificate marked ${next.toLowerCase()} in this browser only.`);
    } else if (action === 'remove') {
      if (!window.confirm(`Remove ${label} from the local demo data? This cannot be undone here.`)) return;
      data[type] = data[type].filter((item) => item.id !== record.id);
      addAudit(`Removed ${type.slice(0,-1)} record`, label);
      persist('Demo record removed from this browser.');
    }
    render();
  });
})();
