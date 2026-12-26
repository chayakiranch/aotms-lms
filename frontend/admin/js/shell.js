(() => {
  // FIX: SESSION-RESTORE — reaching the protected shell confirms the cookie worked.
  try { sessionStorage.removeItem('aotmsAdminRecoveryAttempt'); } catch { /* Optional storage. */ }
  if (typeof PortalNavigation !== 'undefined' && PortalNavigation.mountRebuiltAdmin) {
    PortalNavigation.mountRebuiltAdmin();
  }

  const LOGIN_URL = '/student/html/login.html';
  const SECTION_LINKS = [
    { key: 'overview', label: 'Overview', desc: 'KPIs, charts, activity, and health', href: '/admin/html/index.html', icon: '◫' },
    { key: 'courses', label: 'Courses', desc: 'Manage and edit academy courses', href: '/admin/html/courses.html', icon: '▤' },
    { key: 'categories', label: 'Categories', desc: 'Catalog grouping and display order', href: '/admin/html/categories.html', icon: '▦' },
    { key: 'grading', label: 'Grading & Exams', desc: 'Assessments and coding results', href: '/admin/html/grading.html', icon: '☑' },
    { key: 'learners', label: 'Learners', desc: 'Student directory and enrollments', href: '/admin/html/learners.html', icon: '♙' },
    { key: 'support', label: 'Support Tickets', desc: 'Respond to student support requests', href: '/admin/html/support.html', icon: '◉' },
    { key: 'learner-log', label: 'Learners Log', desc: 'Platform-wide learner events', href: '/admin/html/learner-log.html', icon: '◷' },
    { key: 'certificates', label: 'Certificates', desc: 'Issued credentials and verification', href: '/admin/html/certificates.html', icon: '♧' },
    { key: 'moderation', label: 'Moderation', desc: 'Community reports and hidden items', href: '/admin/html/moderation.html', icon: '◇' },
    { key: 'orders', label: 'Orders & Payments', desc: 'Transactions, receipts, and refunds', href: '/admin/html/orders.html', icon: '₹' },
    { key: 'coupons', label: 'Coupons', desc: 'Discount codes and expiry rules', href: '/admin/html/coupons.html', icon: '◈' },
    { key: 'plans', label: 'Plans and bundles', desc: 'Manage commerce plans and bundles', href: '/admin/html/plans.html', icon: '▤' },
    { key: 'settings', label: 'Settings', desc: 'Academy profile, branding, and services', href: '/admin/html/settings.html', icon: '⚙' },
    { key: 'audit', label: 'Audit Log', desc: 'Recorded administrative actions', href: '/admin/html/audit.html', icon: '≡' }
  ];

  const el = (tag, text = '', cls = '') => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };

  function svgEl(pathData, viewBox = '0 0 24 24', cls = 'icon') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);
    for (const d of pathData) {
      if (d.circle) {
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('cx', d.circle[0]);
        c.setAttribute('cy', d.circle[1]);
        c.setAttribute('r', d.circle[2]);
        svg.append(c);
      } else {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', d);
        svg.append(p);
      }
    }
    return svg;
  }

  const READ_CACHE = new Map();
  const READ_CACHE_TTL_MS = 30000;

  function clearClientCache() {
    READ_CACHE.clear();
    try { sessionStorage.removeItem('aotmsAdminPendingCache'); } catch { /* ignore */ }
  }

  async function api(path, options = {}) {
    if (!window.studentAuthClient && document.readyState !== 'complete') {
      await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once:true }));
    }
    const client = await window.studentAuthClient;
    if (!client) throw new Error('Authentication unavailable.');
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (!data.session) {
      window.location.replace(LOGIN_URL);
      throw new Error('Sign-in required.');
    }
    const method = (options.method || 'GET').toUpperCase();
    const rawPath = path === 'me/account' ? '/api/v1/admin/account' : path.startsWith('/') ? path : '/api/v1/' + path;
    const cacheKey = data.session.user?.id + ':' + rawPath;
    if (method === 'GET' && options.useCache && !options.forceRefresh) {
      const cached = READ_CACHE.get(cacheKey);
      if (cached && Date.now() - cached.at < (options.cacheTtlMs || READ_CACHE_TTL_MS)) {
        return cached.value;
      }
    }
    if (method !== 'GET') {
      READ_CACHE.clear();
    }
    const timeoutSig = AbortSignal.timeout(options.timeoutMs || 15000);
    const signal = options.signal
      ? (AbortSignal.any ? AbortSignal.any([options.signal, timeoutSig]) : options.signal)
      : timeoutSig;

    const headers = {
      Authorization: 'Bearer ' + data.session.access_token,
      ...(options.headers || {}),
      ...(options.body && !(options.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {})
    };
    const response = await fetch(rawPath, {
      ...options,
      headers,
      cache: 'no-store',
      signal
    });
    if (response.status === 401) {
      clearClientCache();
      window.location.replace(LOGIN_URL);
      throw new Error('Sign-in required.');
    }
    if (response.status === 204) return null;
    const result = await response.json();
    if (!response.ok) {
      const detail = result?.detail;
      throw new Error(
        typeof detail === 'string'
          ? detail
          : detail?.map?.((item) => item.msg?.replace(/^Value error, /, '')).join(' ') || 'Request failed.'
      );
    }
    if (method === 'GET' && options.useCache) {
      READ_CACHE.set(cacheKey, { at: Date.now(), value: result });
    }
    return result;
  }

  const numberFmt = new Intl.NumberFormat();
  const currencyFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  const currencyCompactFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

  function formatMoney(minor, compact = false) {
    const amount = Number(minor || 0) / 100;
    return (compact && Math.abs(amount) >= 1000 && Number.isInteger(amount))
      ? currencyCompactFmt.format(amount)
      : currencyFmt.format(amount);
  }

  function formatDate(value, opts = { dateStyle: 'medium' }) {
    if (!value) return '—';
    const raw = typeof value === 'string' && value.length === 10 ? value + 'T00:00:00Z' : value;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, opts).format(d);
  }

  function formatDateTime(value) {
    if (!value) return '—';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  }

  function formatRelative(value) {
    if (!value) return '—';
    const ts = Date.parse(value);
    if (Number.isNaN(ts)) return '—';
    const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (mins < 1) return 'Just now';
    if (mins < 60) return mins + 'm ago';
    if (mins < 1440) return Math.floor(mins / 60) + 'h ago';
    if (mins < 43200) return Math.floor(mins / 1440) + 'd ago';
    return formatDate(value);
  }

  let notifyDot = null;
  let notifyList = null;
  let notifyLoaded = false;
  let supportAlertCount = 0;
  let lastPendingData = null;

  function syncNotifications(pendingData) {
    if (!notifyList || !notifyDot) return;
    lastPendingData = pendingData;
    notifyLoaded = true;
    const items = (pendingData?.items || []).filter((item) => item.count > 0);
    if (supportAlertCount) items.unshift({label:'Support updates', count:supportAlertCount,
      description:'Student tickets and replies need attention.', href:'/admin/html/support.html'});
    const total = Number(pendingData?.totalPending || 0) + supportAlertCount;
    notifyDot.hidden = total <= 0;
    window.PortalNavigation?.setNotificationCount(document.querySelector('#adminNotifyBtn'), total, true);
    window.PortalNavigation?.setNavAlert('support', supportAlertCount);
    for (const [key, page] of [['orders','orders.html'], ['moderation','moderation.html']]) {
      const count = items.filter(item => item.href && new URL(item.href, location.origin).pathname.endsWith('/' + page))
        .reduce((sum, item) => sum + Number(item.count || 0), 0);
      window.PortalNavigation?.setNavAlert(key, count);
    }

    if (!items.length) {
      const empty = el('div', '', 'notification-empty');
      empty.append(
        el('span', '✓', 'notification-empty-icon'),
        el('b', 'All caught up'),
        el('p', 'No pending refunds, moderation reports, or failed payments.')
      );
      notifyList.replaceChildren(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of items) {
      const link = el('a', '', 'admin-notify-item');
      link.href = item.href || '/admin/html/index.html';
      link.dataset.severity = item.severity || 'neutral';
      const head = el('div', '', 'admin-notify-head');
      head.append(el('strong', item.label), el('span', numberFmt.format(item.count), 'admin-notify-count'));
      link.append(head, el('small', item.description));
      frag.append(link);
    }
    notifyList.replaceChildren(frag);
  }

  async function loadNotifications() {
    if (!notifyList) return;
    notifyList.replaceChildren(el('p', 'Checking platform alerts…', 'admin-notify-status'));
    try {
      const [data, support] = await Promise.all([
        api('admin/dashboard/pending-actions'), api('support/notifications').catch(() => [])
      ]);
      supportAlertCount = support.length;
      syncNotifications(data);
    } catch {
      notifyList.replaceChildren(el('p', 'Notifications unavailable right now.', 'admin-notify-status'));
    }
  }

  function setAdminIdentity(name, email, photo) {
    const display = (name || 'Administrator').trim();
    const initial = display.charAt(0).toUpperCase() || 'A';
    for (const id of ['sidebarName', 'adminTopbarName', 'adminProfilePanelTitle']) {
      const node = document.getElementById(id);
      if (node) node.textContent = display;
    }
    for (const id of ['sidebarAvatar', 'adminTopbarAvatar', 'adminPanelAvatar']) {
      const node = document.getElementById(id);
      if (!node) continue;
      if (photo) {
        const img = document.createElement('img');
        img.src = photo;
        img.alt = '';
        img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block;';
        node.replaceChildren(img);
      } else {
        node.textContent = initial;
      }
    }
    const emailNode = document.getElementById('adminProfileEmail');
    if (emailNode) { emailNode.textContent = email || ''; emailNode.hidden = !email; }
    try {
      sessionStorage.setItem('aotmsAdminProfileCache', JSON.stringify({ at: Date.now(), name: display, email: email || '', photo: photo || '' }));
    } catch { /* ignore */ }
  }

  window.addEventListener('admin:profile-updated', (event) => {
    const detail = event.detail || {};
    setAdminIdentity(detail.name, detail.email, detail.photo);
  });

  async function signOutAdmin(button) {
    if (button.dataset.signingOut === 'true') return;
    if (window.UnsavedChanges && !await window.UnsavedChanges.confirmNavigation({
      message:'You have unsaved changes. Signing out will discard them.',
      confirmLabel:'Sign out without saving'
    })) return;
    if (button.dataset.signingOut === 'true') return;
    button.nextElementSibling?.matches('.signout-feedback') && button.nextElementSibling.remove();
    button.dataset.signingOut = 'true';
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    button.setAttribute('aria-disabled', 'true');
    clearClientCache();
    try {
      const response = await fetch('/api/v1/admin/session', { method: 'DELETE' });
      if (!response.ok) throw new Error('Sign-out unavailable');
      const client = await window.studentAuthClient;
      if (client) await client.auth.signOut({ scope: 'local' });
      try { sessionStorage.removeItem('aotmsAdminProfileCache'); } catch { /* Storage is optional. */ }
      window.location.replace(LOGIN_URL);
    } catch {
      window.UnsavedChanges?.disallowNavigation();
      button.dataset.signingOut = 'false';
      button.disabled = false; button.removeAttribute('aria-busy');
      button.removeAttribute('aria-disabled');
      const feedback = el('span', 'Sign-out could not be completed. Please try again.', 'signout-feedback');
      feedback.setAttribute('role', 'alert');
      button.after(feedback);
    }
  }

  function enhanceTopbar() {
    const topbar = document.querySelector('.student-topbar');
    const trailing = topbar?.querySelector('.topbar-trailing');
    if (!trailing || topbar.dataset.adminShellEnhanced === 'true') return;
    topbar.dataset.adminShellEnhanced = 'true';

    const themeBtn = trailing.querySelector('[data-theme-toggle]');
    const existingLogout = trailing.querySelector('#logout');

    const todayLabel = el(
      'span',
      new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date()),
      'today-label admin-today-label'
    );

    // 1. Global Search
    const searchWrap = el('div', '', 'site-search-wrap admin-search-wrap');
    const searchBtn = el('button', '', 'site-search-button icon-btn');
    searchBtn.type = 'button';
    searchBtn.id = 'adminGlobalSearchBtn';
    searchBtn.setAttribute('aria-label', 'Search admin portal (Ctrl+K)');
    searchBtn.title = 'Search admin portal (Ctrl+K)';
    searchBtn.setAttribute('aria-expanded', 'false');
    searchBtn.setAttribute('aria-controls', 'adminGlobalSearchPanel');
    searchBtn.append(svgEl([{ circle: ['10.8', '10.8', '6.8'] }, 'm16 16 5 5'], '0 0 24 24', ''));

    const searchPanel = el('section', '', 'site-search-panel');
    searchPanel.id = 'adminGlobalSearchPanel';
    searchPanel.hidden = true;
    searchPanel.setAttribute('aria-label', 'Global admin search');

    const searchField = el('label', '', 'site-search-field');
    const searchInput = el('input');
    searchInput.type = 'search';
    searchInput.id = 'adminGlobalSearchInput';
    searchInput.placeholder = 'Search courses, learners, orders, certificates…';
    searchInput.autocomplete = 'off';
    const kbd = el('kbd', 'ESC');
    searchField.append(svgEl([{ circle: ['10.8', '10.8', '6.8'] }, 'm16 16 5 5'], '0 0 24 24', ''), searchInput, kbd);

    const searchCaption = el('p', 'QUICK NAVIGATION', 'site-search-caption');
    const searchResults = el('div', '', 'site-search-results');
    searchResults.setAttribute('role', 'list');
    const searchEmpty = el('p', 'No matching admin records found.', 'site-search-empty');
    searchEmpty.hidden = true;
    searchPanel.append(searchField, searchCaption, searchResults, searchEmpty);
    searchWrap.append(searchBtn, searchPanel);

    // 2. Notifications
    const notifyWrap = el('div', '', 'notification-wrap');
    const notifyBtn = el('button', '', 'notification-button icon-btn');
    notifyBtn.type = 'button';
    notifyBtn.id = 'adminNotifyBtn';
    notifyBtn.setAttribute('aria-label', 'Open notifications');
    notifyBtn.setAttribute('aria-expanded', 'false');
    notifyBtn.setAttribute('aria-controls', 'adminNotifyPanel');
    notifyDot = el('span', '', 'notification-dot');
    notifyDot.hidden = true;
    notifyBtn.append(svgEl(['M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9', 'M10 21h4']), notifyDot);

    const notifyPanel = el('section', '', 'notification-panel');
    notifyPanel.id = 'adminNotifyPanel';
    notifyPanel.hidden = true;
    notifyPanel.setAttribute('aria-labelledby', 'adminNotifyTitle');
    const notifyHeading = el('div', '', 'notification-panel-heading');
    const notifyTitleWrap = el('div');
    const notifyTitle = el('h2', 'Notifications');
    notifyTitle.id = 'adminNotifyTitle';
    notifyTitleWrap.append(el('span', 'PLATFORM ALERTS', 'section-kicker'), notifyTitle);
    const notifyClose = el('button', '×', 'notification-close icon-btn');
    notifyClose.type = 'button';
    notifyClose.setAttribute('aria-label', 'Close notifications');
    notifyHeading.append(notifyTitleWrap, notifyClose);
    notifyList = el('div', '', 'admin-notify-list');
    notifyPanel.append(notifyHeading, notifyList);
    notifyWrap.append(notifyBtn, notifyPanel);

    // 3. Profile Menu (houses #logout cleanly so existing scripts find it)
    const divider = el('span', '', 'topbar-divider');
    divider.setAttribute('aria-hidden', 'true');

    const profileWrap = el('div', '', 'profile-wrap');
    const profileBtn = el('button', '', 'topbar-user');
    profileBtn.type = 'button';
    profileBtn.id = 'adminProfileBtn';
    profileBtn.setAttribute('aria-label', 'Open administrator menu');
    profileBtn.setAttribute('aria-expanded', 'false');
    profileBtn.setAttribute('aria-controls', 'adminProfilePanel');
    const topAvatar = el('span', 'A', 'student-avatar small');
    topAvatar.id = 'adminTopbarAvatar';
    topAvatar.setAttribute('aria-hidden', 'true');
    const topMeta = el('span', '', 'topbar-user-meta');
    const topName = el('b', 'Administrator');
    topName.id = 'adminTopbarName';
    topMeta.append(topName, el('small', 'Admin portal'));
    profileBtn.append(topAvatar, topMeta);

    const profilePanel = el('section', '', 'profile-panel');
    profilePanel.id = 'adminProfilePanel';
    profilePanel.hidden = true;
    profilePanel.setAttribute('aria-labelledby', 'adminProfilePanelTitle');

    const pHead = el('div', '', 'profile-panel-head');
    const pAvatar = el('span', 'A', 'student-avatar profile-panel-avatar');
    pAvatar.id = 'adminPanelAvatar';
    const pIdentity = el('div', '', 'profile-panel-identity');
    const pTitle = el('h2', 'Administrator');
    pTitle.id = 'adminProfilePanelTitle';
    const pRole = el('span', 'Admin account');
    const pEmail = el('span', '', 'profile-account-email');
    pEmail.id = 'adminProfileEmail';
    pEmail.hidden = true;
    pRole.prepend(el('i'));
    pIdentity.append(pTitle, pRole, pEmail);
    const pClose = el('button', '', 'notification-close icon-btn');
    const closeIcon = el('span');
    closeIcon.dataset.accountIcon = 'close';
    pClose.append(closeIcon);
    pClose.type = 'button';
    pClose.setAttribute('aria-label', 'Close account menu');
    pHead.append(pAvatar, pIdentity, pClose);

    const pLinks = el('nav', '', 'profile-quick-links');
    pLinks.setAttribute('aria-label', 'Admin shortcuts');
    for (const [label, href, iconKey] of [
      ['Overview', '/admin/html/index.html', 'overview'],
      ['Courses', '/admin/html/courses.html', 'courses'],
      ['Learners', '/admin/html/learners.html', 'learners'],
      ['Audit log', '/admin/html/audit.html', 'audit']
    ]) {
      const a = el('a', label);
      a.href = href;
      const icon = el('span');
      icon.dataset.accountIcon = iconKey;
      a.prepend(icon);
      pLinks.append(a);
    }

    const pSettings = el('a', '', 'profile-settings');
    pSettings.href = '/admin/html/settings.html';
    const settingsIcon = el('span'); settingsIcon.dataset.accountIcon = 'settings';
    pSettings.append(settingsIcon, ' Settings');
    const security = el('a', '', 'profile-settings');
    security.href = '/admin/html/settings.html#security';
    const securityIcon = el('span'); securityIcon.dataset.accountIcon = 'security';
    security.append(securityIcon, ' Account security');

    const logoutBtn = existingLogout || el('button', 'Sign out');
    logoutBtn.type = 'button';
    logoutBtn.id = 'logout';
    logoutBtn.className = 'profile-signout admin-profile-signout';
    logoutBtn.textContent = '';
    const signoutIcon = el('span'); signoutIcon.dataset.accountIcon = 'signout';
    logoutBtn.append(signoutIcon, ' Sign out');
    logoutBtn.addEventListener('click', () => signOutAdmin(logoutBtn));

    const studentView = el('a', '', 'profile-settings');
    studentView.href = '/student/html/dashboard.html?portalPreview=1';
    studentView.target = '_blank';
    studentView.rel = 'noopener';
    const studentIcon = el('span'); studentIcon.dataset.accountIcon = 'external';
    studentView.append(studentIcon, ' View as student');
    profilePanel.append(pHead, pLinks, pSettings, security, studentView, logoutBtn);
    window.PortalNavigation?.decorateAccountIcons(profilePanel);
    profileWrap.append(profileBtn, profilePanel);

    trailing.replaceChildren(todayLabel, searchWrap, ...(themeBtn ? [themeBtn] : []), notifyWrap, divider, profileWrap);

    function renderQuickLinks(filterText = '') {
      const q = filterText.trim().toLowerCase();
      const matches = SECTION_LINKS.filter(
        (item) => !q || item.label.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q)
      ).slice(0, 6);
      const nodes = matches.map((item) => {
        const a = el('a', '', 'site-search-result');
        a.href = item.href;
        a.setAttribute('role', 'listitem');
        const copy = el('div');
        copy.append(el('b', item.label), el('small', item.desc));
        a.append(el('span', item.icon, 'site-search-result-icon'), copy, el('span', '→'));
        return a;
      });
      searchResults.replaceChildren(...nodes);
      searchCaption.textContent = q ? 'ADMIN SECTIONS' : 'QUICK NAVIGATION';
      searchEmpty.hidden = nodes.length > 0;
    }

    let searchTimer;
    let searchGen = 0;

    function runGlobalSearch(raw) {
      const q = raw.trim();
      const current = ++searchGen;
      if (!q) {
        renderQuickLinks('');
        return;
      }
      renderQuickLinks(q);
      clearTimeout(searchTimer);
      if (q.length < 2) return;
      searchTimer = setTimeout(async () => {
        try {
          const data = await api('admin/dashboard/search?' + new URLSearchParams({ q }));
          if (current !== searchGen || searchInput.value.trim() !== q) return;
          const dbNodes = (data.results || []).map((item) => {
            const a = el('a', '', 'site-search-result');
            a.href = item.href;
            a.setAttribute('role', 'listitem');
            const copy = el('div');
            copy.append(el('b', item.title), el('small', item.type + ' · ' + item.subtitle));
            const badge = item.type.charAt(0);
            a.append(el('span', badge, 'site-search-result-icon'), copy, el('span', '↗'));
            return a;
          });
          const secMatches = SECTION_LINKS.filter(
            (s) => s.label.toLowerCase().includes(q.toLowerCase())
          ).slice(0, 3).map((item) => {
            const a = el('a', '', 'site-search-result');
            a.href = item.href;
            a.setAttribute('role', 'listitem');
            const copy = el('div');
            copy.append(el('b', item.label), el('small', 'Section · ' + item.desc));
            a.append(el('span', item.icon, 'site-search-result-icon'), copy, el('span', '→'));
            return a;
          });
          const combined = [...dbNodes, ...secMatches];
          searchResults.replaceChildren(...combined);
          searchCaption.textContent = dbNodes.length ? 'MATCHING RECORDS & SECTIONS' : 'ADMIN SECTIONS';
          searchEmpty.hidden = combined.length > 0;
        } catch {
          // Keep section matches visible if search endpoint is unavailable.
        }
      }, 220);
    }

    function closeAll(except) {
      if (except !== 'search') {
        searchPanel.hidden = true;
        searchBtn.setAttribute('aria-expanded', 'false');
      }
      if (except !== 'notify') {
        notifyPanel.hidden = true;
        notifyBtn.setAttribute('aria-expanded', 'false');
      }
      if (except !== 'profile') {
        profilePanel.hidden = true;
        profileBtn.setAttribute('aria-expanded', 'false');
      }
    }

    searchBtn.addEventListener('click', () => {
      const opening = searchPanel.hidden;
      closeAll(opening ? 'search' : null);
      searchPanel.hidden = !opening;
      searchBtn.setAttribute('aria-expanded', String(opening));
      if (opening) {
        renderQuickLinks(searchInput.value);
        searchInput.focus();
      }
    });
    searchInput.addEventListener('input', () => runGlobalSearch(searchInput.value));
    searchInput.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') { event.preventDefault(); searchResults.querySelector('a')?.focus(); }
      if (event.key === 'Enter') { event.preventDefault(); searchResults.querySelector('a')?.click(); }
    });

    notifyBtn.addEventListener('click', () => {
      const opening = notifyPanel.hidden;
      closeAll(opening ? 'notify' : null);
      notifyPanel.hidden = !opening;
      notifyBtn.setAttribute('aria-expanded', String(opening));
      if (opening) {
        if (!notifyLoaded) loadNotifications();
        notifyClose.focus();
      }
    });
    notifyClose.addEventListener('click', () => {
      closeAll(null);
      notifyBtn.focus();
    });

    profileBtn.addEventListener('click', () => {
      const opening = profilePanel.hidden;
      closeAll(opening ? 'profile' : null);
      profilePanel.hidden = !opening;
      profileBtn.setAttribute('aria-expanded', String(opening));
      if (opening) pClose.focus();
    });
    pClose.addEventListener('click', () => {
      closeAll(null);
      profileBtn.focus();
    });

    document.addEventListener('click', (event) => {
      if (!searchWrap.contains(event.target) && !notifyWrap.contains(event.target) && !profileWrap.contains(event.target)) {
        closeAll(null);
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        const opener = !searchPanel.hidden ? searchBtn : !notifyPanel.hidden ? notifyBtn : !profilePanel.hidden ? profileBtn : null;
        closeAll(null);
        opener?.focus();
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        closeAll('search');
        searchPanel.hidden = false;
        searchBtn.setAttribute('aria-expanded', 'true');
        renderQuickLinks(searchInput.value);
        searchInput.focus();
      }
    });

    // Hydrate notification badge gently on non-overview pages using short session cache.
    const isOverview = document.querySelector('[data-rebuilt-admin-shell]')?.dataset.rebuiltAdminShell === 'overview';
    if (!isOverview) {
      try {
        const raw = sessionStorage.getItem('aotmsAdminPendingCache');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Date.now() - parsed.at < READ_CACHE_TTL_MS) {
            syncNotifications(parsed.data);
            return;
          }
        }
      } catch { /* ignore */ }
      setTimeout(() => {
        if (!notifyLoaded) {
          api('admin/dashboard/pending-actions', { useCache: true })
            .then((data) => {
              syncNotifications(data);
              try { sessionStorage.setItem('aotmsAdminPendingCache', JSON.stringify({ at: Date.now(), data })); } catch { /* ignore */ }
            })
            .catch(() => {});
        }
      }, 300);
    }
  }

  // The shared top bar provides the page breadcrumb.
  enhanceTopbar();
  async function refreshSupportAlerts() {
    if (document.hidden) return;
    try {
      const alerts = await api('support/notifications');
      supportAlertCount = alerts.length;
      if (lastPendingData) syncNotifications(lastPendingData);
      else if (notifyDot) {
        notifyDot.hidden = !supportAlertCount;
        window.PortalNavigation?.setNotificationCount(document.querySelector('#adminNotifyBtn'), supportAlertCount, true);
        window.PortalNavigation?.setNavAlert('support', supportAlertCount);
      }
    } catch { /* The rest of the portal remains available if support is offline. */ }
  }
  refreshSupportAlerts();
  document.addEventListener('visibilitychange', refreshSupportAlerts);
  setInterval(refreshSupportAlerts, 60000);
  // FIX: UI-002 — sidebar and account menu share the administrator sign-out flow.
  const sidebarSignOut = document.querySelector('#adminSidebarSignout');
  sidebarSignOut?.addEventListener('click', event => {
    event.preventDefault();
    signOutAdmin(sidebarSignOut);
  });

  try {
    const cachedProf = JSON.parse(sessionStorage.getItem('aotmsAdminProfileCache') || 'null');
    if (cachedProf && Date.now() - cachedProf.at < 300000) {
      setAdminIdentity(cachedProf.name, cachedProf.email, cachedProf.photo);
    } else {
      api('me/account', { useCache: true })
        .then((prof) => setAdminIdentity(prof.name, prof.email, prof.photo))
        .catch(() => {});
    }
  } catch { /* ignore */ }

  window.AdminRebuildShell = {
    api,
    clearClientCache,
    formatMoney,
    formatDate,
    formatDateTime,
    formatRelative,
    syncNotifications,
    setAdminIdentity,
    numberFmt
  };
})();
