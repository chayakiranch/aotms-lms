function connectDashboardSearch() {
  const wrap = document.querySelector('#siteSearchWrap');
  if (!wrap || wrap.dataset.searchConnected) return;
  wrap.dataset.searchConnected = 'true';
  const button = wrap.querySelector('button');
  const panel = wrap.querySelector('#siteSearchPanel');
  const input = wrap.querySelector('input');
  const results = wrap.querySelector('#siteSearchResults');
  const caption = wrap.querySelector('#siteSearchCaption');
  const empty = wrap.querySelector('#siteSearchEmpty');
  const status = wrap.querySelector('#siteSearchStatus');
  const pages = [
    ['Overview','Your learning dashboard','dashboard.html','home dashboard'],
    ['My courses','Continue enrolled courses','my-courses.html','learning enrolled'],
    ['Browse courses','Explore the course catalogue','courses.html','catalogue search'],
    ['Study Plan','Your weekly study sessions','study-planner.html','schedule goals'],
    ['Certificates','View earned certificates','certificates.html','awards'],
    ['My Purchases','Orders and receipts','my-purchases.html','payments'],
    ['Compiler','Open the coding workspace','compiler.html','code tools'],
    ['Support Center','View and raise support tickets','support.html','help contact issues'],
    ['Settings','Manage your account','settings.html','profile password']
  ];
  let version = 0, timer;
  function display(items, query) {
    results.replaceChildren(...items.map(([title, detail, href]) => {
      const row = document.createElement('div');
      row.setAttribute('role','listitem');
      const link = document.createElement('a');
      link.className = 'site-search-result';
      link.href = href;
      const copy = document.createElement('span');
      const name = document.createElement('b'), sub = document.createElement('small');
      name.textContent = title; sub.textContent = detail;
      copy.append(name, sub);
      const icon = document.createElement('span');
      icon.className = 'site-search-result-icon'; icon.textContent = '→';
      icon.setAttribute('aria-hidden','true');
      link.append(icon,copy); row.append(link); return row;
    }));
    caption.textContent = query ? 'SEARCH RESULTS' : 'QUICK LINKS';
    empty.hidden = items.length > 0;
    status.textContent = items.length + ' results';
  }
  function render() {
    const query = input.value.trim(), id = ++version;
    clearTimeout(timer);
    const matches = pages.filter(p => !query || p.join(' ').toLowerCase().includes(query.toLowerCase()));
    display(matches, query);
    if (!query) return;
    timer = setTimeout(async () => {
      try {
        const data = await courseApi.request('navigation/courses?q=' + encodeURIComponent(query)).catch(async () => { const hits = []; for (let offset = 0; offset < 1000; offset += 100) { const batch = await courseApi.publicCourses('courses?limit=100&offset=' + offset); hits.push(...batch.filter(c => c.title.toLowerCase().includes(query.toLowerCase()))); if (batch.length < 100 || hits.length >= 10) break; } return hits.slice(0,10); });
        if (id !== version) return;
        display([...matches, ...data.map(c => [c.title,'Course', 'course.html?course=' + encodeURIComponent(c.id)])], query);
      } catch {
        if (id === version) status.textContent = 'Course search unavailable. Page results are still available.';
      }
    }, 220);
  }
  function open(value, focus = false) {
    if (value) document.querySelectorAll('#profileButton[aria-expanded="true"], #notificationButton[aria-expanded="true"]')
      .forEach(button => button.click());
    panel.hidden = !value; button.setAttribute('aria-expanded',String(value));
    if (value) { render(); input.focus(); }
    else { ++version; clearTimeout(timer); if (focus) button.focus(); }
  }
  button.addEventListener('click', () => open(panel.hidden));
  input.addEventListener('input', render);
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); results.querySelector('a')?.focus(); }
    if (event.key === 'Enter') { event.preventDefault(); results.querySelector('a')?.click(); }
  });
  document.addEventListener('click', event => { if (!panel.hidden && !wrap.contains(event.target)) open(false); });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); open(true); }
    else if (event.key === 'Escape' && !panel.hidden) open(false,true);
  });
  display(pages, '');
}
document.addEventListener('student:portal-mounted', connectDashboardSearch);
connectDashboardSearch();

function connectStudentNotifications() {
  const button = document.querySelector('#notificationButton');
  const panel = document.querySelector('#notificationPanel');
  if (!button || !panel || button.dataset.feedConnected) return;
  button.dataset.feedConnected = 'true';
  const dot = button.querySelector('.notification-dot');
  const empty = panel.querySelector('.notification-empty');
  const emptyTitle = empty.querySelector('b');
  const emptyDescription = empty.querySelector('p');
  const defaultTitle = emptyTitle.textContent;
  const defaultDescription = emptyDescription.textContent;
  const list = document.createElement('div');
  list.className = 'student-notification-list';
  list.hidden = true;
  panel.append(list);
  let events = [], key = '', pending = false;
  const readIds = () => {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
  };
  function render() {
    emptyTitle.textContent = defaultTitle;
    emptyDescription.textContent = defaultDescription;
    list.replaceChildren();
    list.hidden = !events.length;
    empty.hidden = !!events.length;
    for (const item of events) {
      const link = document.createElement('a');
      link.href = item.href;
      const title = document.createElement('b'), detail = document.createElement('small');
      title.textContent = item.title;
      detail.textContent = [item.detail, item.time ? new Date(item.time).toLocaleDateString() : ''].filter(Boolean).join(' · ');
      link.append(title, detail); list.append(link);
    }
    const read = readIds();
    const unread = events.filter(item => !read.includes(item.id)).length;
    dot.hidden = !unread;
    window.PortalNavigation?.setNotificationCount(button, unread);
    window.PortalNavigation?.setNavAlert('support', events.filter(item => String(item.id).startsWith('support:') && !read.includes(item.id)).length);
  }
  async function load() {
    if (pending || typeof courseApi === 'undefined') return;
    pending = true;
    try {
      if (!window.studentAuthClient && document.readyState !== 'complete') {
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once:true }));
      }
      const session = await courseApi.session();
      const context = window.studentPortalContext ? await window.studentPortalContext : null;
      if (!session || context?.preview) { events = []; render(); return; }
      key = 'aotms-notifications-read:' + session.user.id;
      const [learningEvents, supportEvents] = await Promise.all([
        courseApi.request('me/notifications', { signedIn: true }),
        courseApi.request('support/notifications', { signedIn: true }).catch(() => [])
      ]);
      events = [...learningEvents, ...supportEvents.map(item => ({
        id:'support:' + item.id, title:item.label, detail:'Ticket #' + item.ticketId,
        time:item.time, href:'support.html?ticket=' + item.ticketId
      }))].sort((a,b) => new Date(b.time) - new Date(a.time)).slice(0, 20);
      render();
      if (!panel.hidden) markRead();
    } catch {
      dot.hidden = true;
      if (!panel.hidden) {
        empty.hidden = false;
        emptyTitle.textContent = 'Notifications unavailable';
        emptyDescription.textContent = 'Close and reopen to retry.';
      }
    } finally { pending = false; }
  }
  function markRead() {
    if (!key) return;
    try { localStorage.setItem(key, JSON.stringify(events.map(item => item.id))); } catch {}
    dot.hidden = true;
    window.PortalNavigation?.setNotificationCount(button, 0);
    window.PortalNavigation?.setNavAlert('support', 0);
  }
  button.addEventListener('click', () => {
    if (!panel.hidden) { markRead(); load(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  setInterval(() => { if (!document.hidden) load(); }, 60000);
  load();
}
document.addEventListener('student:portal-mounted', connectStudentNotifications);
connectStudentNotifications();
