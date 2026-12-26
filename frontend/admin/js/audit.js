(() => {
  const Shell = window.AdminRebuildShell;
  const $ = (id) => document.getElementById(id);

  const CATEGORIES = [
    ['all', 'Everything'],
    ['Accounts', 'Accounts'],
    ['Security', 'Security'],
    ['Enrollments', 'Enrollments'],
    ['Courses', 'Courses'],
    ['Categories', 'Categories'],
    ['Grading', 'Grading'],
    ['Orders', 'Orders'],
    ['Refunds', 'Refunds'],
    ['Certificates', 'Certificates'],
    ['Coupons', 'Coupons'],
    ['Moderation', 'Moderation'],
    ['Settings', 'Settings'],
  ];

  const filtersEl = $('filters');
  const searchEl = $('audit-search');
  const actorEl = $('audit-actor');
  const actionEl = $('audit-action');
  const entityTypeEl = $('audit-entity-type');
  const entityIdEl = $('audit-entity-id');
  const outcomeEl = $('audit-outcome');
  const fromEl = $('audit-from');
  const toEl = $('audit-to');
  const activeFiltersEl = $('audit-active-filters');
  const countEl = $('audit-count');
  const tzEl = $('audit-tz');
  const clearBtn = $('audit-clear');
  const refreshBtn = $('audit-refresh');
  const errorBox = $('audit-error');
  const errorText = $('audit-error-text');
  const retryBtn = $('audit-retry');
  const skeletonEl = $('audit-skeleton');
  const feedEl = $('audit-feed');
  const noticeEl = $('notice');
  const moreBtn = $('more');
  const endEl = $('audit-end');

  let categoryFilter = 'all';
  let auditView = 'all';
  let filterGeneration = 0;
  let actorLabelOverride = '';
  let nextCursor = null;
  let total = 0;
  let loadedCount = 0;
  let reportingTz = 'Asia/Kolkata';
  let debounceTimer = null;
  let requestCtrl = null;
  let requestGen = 0;
  const viewRoles = { all: '', learners: 'student', admins: 'admin' };

  function renderView() {
    document.querySelectorAll('[data-audit-view]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.auditView === auditView));
    });
    $('audit-view-help').textContent = {
      all: 'All recorded audit events, including system events.',
      learners: 'Audit events performed by learners. Lesson and assessment history is available in full learner activity.',
      admins: 'Audit events performed by administrators.'
    }[auditView];
    $('audit-learner-activity').hidden = auditView !== 'learners';
  }

  const el = (tag, className = '', text = '') => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  function safeTimeZone(tz) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
      return tz;
    } catch {
      return 'UTC';
    }
  }

  function formatFull(isoStr, tz) {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat(undefined, {
      timeZone: safeTimeZone(tz),
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(d);
  }

  function formatRelative(isoStr) {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '—';
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return `${diffSec}s`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `${diffDay}d`;
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(d);
  }

  function zoneDateToIso(dateStr, addDays = 0, tz = 'UTC') {
    const [y, m, d] = dateStr.split('-').map(Number);
    const utcGuess = new Date(Date.UTC(y, m - 1, d + addDays, 0, 0, 0));
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTimeZone(tz),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(utcGuess);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(map.hour === '24' ? 0 : map.hour),
      Number(map.minute),
      Number(map.second)
    );
    return new Date(utcGuess.getTime() - (asUtc - utcGuess.getTime())).toISOString();
  }

  function syncUrlFromState() {
    const p = new URLSearchParams();
    if (auditView !== 'all') p.set('view', auditView);
    if (categoryFilter !== 'all') p.set('category', categoryFilter);
    if (searchEl.value.trim()) p.set('search', searchEl.value.trim());
    if (actorEl.value) {
      p.set('actor', actorEl.value);
      if (actorLabelOverride) p.set('actorName', actorLabelOverride);
    }
    if (actionEl.value) p.set('action', actionEl.value);
    if (entityTypeEl.value) p.set('entityType', entityTypeEl.value);
    if (entityIdEl.value.trim()) p.set('entityId', entityIdEl.value.trim());
    if (outcomeEl.value) p.set('outcome', outcomeEl.value);
    if (fromEl.value) p.set('from', fromEl.value);
    if (toEl.value) p.set('to', toEl.value);
    const qs = p.toString();
    const nextUrl = location.pathname + (qs ? '?' + qs : '');
    if (location.pathname + location.search !== nextUrl) {
      history.replaceState(null, '', nextUrl);
    }
  }

  function readStateFromUrl() {
    const p = new URLSearchParams(location.search);
    const view = p.get('view') || 'all';
    auditView = Object.hasOwn(viewRoles, view) ? view : 'all';
    const cat = p.get('category') || 'all';
    categoryFilter = CATEGORIES.some(([k]) => k === cat) ? cat : 'all';
    searchEl.value = p.get('search') || '';
    actorLabelOverride = p.get('actorName') || '';
    for (const [control, key, label] of [
      [actorEl, 'actor', actorLabelOverride], [actionEl, 'action', ''], [entityTypeEl, 'entityType', '']
    ]) {
      const value = p.get(key) || '';
      if (value && ![...control.options].some(option => option.value === value)) {
        control.add(new Option(label || value, value));
      }
      control.value = value;
    }
    entityIdEl.value = p.get('entityId') || '';
    outcomeEl.value = p.get('outcome') || '';
    fromEl.value = p.get('from') || '';
    toEl.value = p.get('to') || '';
  }

  function renderCategoryTabs() {
    filtersEl.replaceChildren();
    CATEGORIES.forEach(([key, label]) => {
      const btn = el('button', 'audit-tab', label);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(categoryFilter === key));
      btn.addEventListener('click', () => {
        if (categoryFilter === key) return;
        categoryFilter = key;
        nextCursor = null;
        feedEl.replaceChildren();
        feedEl.hidden = true;
        loadedCount = 0;
        skeletonEl.hidden = false;
        countEl.textContent = 'Loading records…';
        renderCategoryTabs();
        syncUrlFromState();
        loadAudit(false);
      });
      filtersEl.append(btn);
    });
  }

  function renderActiveFilterChips() {
    activeFiltersEl.replaceChildren();
    const chips = [];
    if (actorEl.value) {
      const label = actorEl.selectedOptions?.[0]?.textContent || actorLabelOverride || actorEl.value;
      chips.push({ label: `Actor: ${label}`, clear: () => { actorEl.value = ''; actorLabelOverride = ''; } });
    }
    if (actionEl.value) chips.push({ label: `Action: ${actionEl.value}`, clear: () => { actionEl.value = ''; } });
    if (entityTypeEl.value) chips.push({ label: `Type: ${entityTypeEl.value}`, clear: () => { entityTypeEl.value = ''; } });
    if (entityIdEl.value.trim()) chips.push({ label: `Entity: ${entityIdEl.value.trim()}`, clear: () => { entityIdEl.value = ''; } });
    if (outcomeEl.value) chips.push({ label: `Outcome: ${outcomeEl.value}`, clear: () => { outcomeEl.value = ''; } });
    if (searchEl.value.trim()) chips.push({ label: `Search: "${searchEl.value.trim()}"`, clear: () => { searchEl.value = ''; } });
    if (fromEl.value || toEl.value) {
      chips.push({
        label: `Dates: ${fromEl.value || '…'} → ${toEl.value || '…'}`,
        clear: () => { fromEl.value = ''; toEl.value = ''; },
      });
    }

    activeFiltersEl.hidden = chips.length === 0;
    clearBtn.hidden = chips.length === 0 && categoryFilter === 'all';
    chips.forEach((chip) => {
      const btn = el('button', 'audit-chip');
      btn.type = 'button';
      btn.setAttribute('aria-label', `Remove filter ${chip.label}`);
      btn.append(el('span', '', chip.label), el('span', 'audit-chip-x', '×'));
      btn.addEventListener('click', () => {
        chip.clear();
        nextCursor = null;
        syncUrlFromState();
        loadAudit(false);
      });
      activeFiltersEl.append(btn);
    });
  }

  function avatarNode(item) {
    const span = el('span', 'audit-avatar');
    if (item.actorRole === 'system') {
      span.classList.add('is-system');
      span.textContent = 'SYS';
      return span;
    }
    if (item.actorAvatarUrl) {
      const img = document.createElement('img');
      img.src = item.actorAvatarUrl;
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = () => {
        img.remove();
        span.textContent = (item.actorName || 'A').trim().charAt(0).toUpperCase();
      };
      span.append(img);
      return span;
    }
    const initials = (item.actorName || 'A')
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s.charAt(0).toUpperCase())
      .join('') || 'A';
    span.textContent = initials;
    return span;
  }

  function formatDiffVal(v) {
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'boolean') return v ? 'Enabled' : 'Disabled';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }

  function buildInlineDetail(item) {
    const box = el('div', 'audit-inline-detail');
    box.id = `audit-detail-${item.id}`;
    box.hidden = true;

    const metaGrid = el('dl', 'audit-inline-meta');
    const roleLabel = item.actorRole === 'system' ? 'System' : item.actorRole === 'student' ? 'Student' : 'Administrator';
    const fields = [
      ['Actor', `${item.actorName || item.actor || roleLabel} (${roleLabel})`],
      ['Category', item.category],
      ['Affected resource', item.entityName || item.target || '—'],
      item.targetId ? ['Resource ID', item.targetId] : null,
      ['Timestamp', `${formatFull(item.time, reportingTz)} (${reportingTz})`],
      ['Outcome', item.outcome === 'failure' ? 'Failed' : 'Success'],
      ['Event ID', item.id],
    ].filter(Boolean);

    for (const [label, val] of fields) {
      metaGrid.append(el('dt', '', label), el('dd', '', val));
    }
    box.append(metaGrid);

    if (item.details?.summary) {
      box.append(el('p', 'audit-detail-summary', item.details.summary));
    }

    const prev = item.details?.previous && typeof item.details.previous === 'object' ? item.details.previous : {};
    const next = item.details?.updated && typeof item.details.updated === 'object' ? item.details.updated : {};
    const keys = [...new Set([...Object.keys(prev), ...Object.keys(next)])];
    if (keys.length) {
      const table = el('table', 'audit-diff-table');
      const thead = table.createTHead().insertRow();
      ['Field', 'Previous value', 'Updated value'].forEach((h) => thead.append(el('th', '', h)));
      const tbody = table.createTBody();
      for (const k of keys) {
        const tr = tbody.insertRow();
        tr.append(
          el('td', 'audit-diff-field', k),
          el('td', 'audit-diff-prev', formatDiffVal(prev[k])),
          el('td', 'audit-diff-next', formatDiffVal(next[k]))
        );
      }
      box.append(table);
    } else if (!item.details?.summary) {
      box.append(el('p', 'section-help', 'Historical event — no additional change payload recorded.'));
    }

    return box;
  }

  function buildFeedItem(item) {
    const li = el('li', 'audit-feed-item');
    const row = el('div', 'audit-feed-row');
    const detailBox = buildInlineDetail(item);

    const copy = el('div', 'audit-feed-copy');
    const line1 = el('p', 'audit-feed-primary');
    if (item.actorRole === 'system') {
      line1.append(el('strong', 'audit-actor-static', 'System'));
    } else {
      const actorBtn = el('button', 'audit-link-btn', item.actorName || 'Administrator');
      actorBtn.type = 'button';
      actorBtn.title = 'Filter by this actor';
      actorBtn.addEventListener('click', () => {
        const val = item.actorId || item.actor;
        actorLabelOverride = item.actorName || val;
        if (![...actorEl.options].some((o) => o.value === val)) {
          actorEl.add(new Option(actorLabelOverride, val));
        }
        actorEl.value = val;
        nextCursor = null;
        syncUrlFromState();
        loadAudit(false);
      });
      line1.append(actorBtn);
    }
    line1.append(el('span', 'audit-action-text', ` · ${item.action}`));
    if (item.outcome === 'failure') {
      line1.append(el('span', 'settings-pill is-warn audit-outcome-pill', 'Failed'));
    }

    const line2 = el('p', 'audit-feed-secondary');
    line2.append(el('span', 'audit-mono', item.actionKey || item.category));
    line2.append(document.createTextNode(' · '));
    const entityLabel = `${item.entityType || ''}${item.targetId ? ' ' + item.targetId : item.entityName ? ' ' + item.entityName : ''}`.trim();
    if (item.targetId || item.entityType) {
      const entBtn = el('button', 'audit-link-btn audit-mono', entityLabel);
      entBtn.type = 'button';
      entBtn.title = 'Filter by this entity';
      entBtn.addEventListener('click', () => {
        if (item.entityType) {
          if (![...entityTypeEl.options].some((o) => o.value === item.entityType)) {
            entityTypeEl.add(new Option(item.entityType, item.entityType));
          }
          entityTypeEl.value = item.entityType;
        }
        entityIdEl.value = item.targetId || item.entityName || '';
        nextCursor = null;
        syncUrlFromState();
        loadAudit(false);
      });
      line2.append(entBtn);
    } else {
      line2.append(el('span', 'audit-mono', item.target || '—'));
    }

    copy.append(line1, line2);

    const right = el('div', 'audit-feed-right');
    const timeEl = el('time', 'audit-rel-time', formatRelative(item.time));
    timeEl.dateTime = item.time;
    timeEl.title = `${formatFull(item.time, reportingTz)} (${reportingTz})`;
    timeEl.tabIndex = 0;

    const expandBtn = el('button', 'audit-expand-btn');
    expandBtn.type = 'button';
    expandBtn.setAttribute('aria-expanded', 'false');
    expandBtn.setAttribute('aria-controls', detailBox.id);
    expandBtn.setAttribute('aria-label', 'Show activity details');
    expandBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
    expandBtn.addEventListener('click', () => {
      const open = expandBtn.getAttribute('aria-expanded') === 'true';
      expandBtn.setAttribute('aria-expanded', String(!open));
      expandBtn.setAttribute('aria-label', open ? 'Show activity details' : 'Hide activity details');
      detailBox.hidden = open;
    });

    right.append(timeEl, expandBtn);
    row.append(avatarNode(item), copy, right);
    li.append(row, detailBox);
    return li;
  }

  async function loadAudit(append = false) {
    renderActiveFilterChips();
    if (requestCtrl) requestCtrl.abort();
    const gen = ++requestGen;
    if (fromEl.value && toEl.value && fromEl.value > toEl.value) {
      feedEl.replaceChildren();
      feedEl.hidden = true;
      loadedCount = 0;
      skeletonEl.hidden = true;
      countEl.textContent = 'No records shown';
      errorBox.hidden = true;
      noticeEl.textContent = 'From date must be on or before To date.';
      noticeEl.hidden = false;
      return;
    }
    requestCtrl = new AbortController();

    errorBox.hidden = true;
    noticeEl.hidden = true;
    endEl.hidden = true;
    moreBtn.disabled = true; if (append) moreBtn.setAttribute('aria-busy', 'true');
    if (!append && loadedCount > 0) feedEl.dataset.loading = 'true';

    const q = new URLSearchParams({ limit: '30' });
    if (viewRoles[auditView]) q.set('actorRole', viewRoles[auditView]);
    if (append && nextCursor) q.set('cursor', nextCursor);
    if (categoryFilter !== 'all') q.set('category', categoryFilter);
    if (searchEl.value.trim()) q.set('search', searchEl.value.trim());
    if (actorEl.value) q.set('actor', actorEl.value);
    if (actionEl.value) q.set('action', actionEl.value);
    if (entityTypeEl.value) q.set('entityType', entityTypeEl.value);
    if (entityIdEl.value.trim()) q.set('entityId', entityIdEl.value.trim());
    if (outcomeEl.value) q.set('outcome', outcomeEl.value);
    if (fromEl.value) q.set('start', zoneDateToIso(fromEl.value, 0, reportingTz));
    if (toEl.value) q.set('end', zoneDateToIso(toEl.value, 1, reportingTz));

    try {
      const data = await Shell.api('admin/audit?' + q.toString(), { signal: requestCtrl.signal });
      if (gen !== requestGen) return;

      if (data.timezone) {
        reportingTz = data.timezone;
        tzEl.textContent = reportingTz;
        tzEl.hidden = false;
      }

      skeletonEl.hidden = true;
      delete feedEl.dataset.loading;

      if (!append) {
        feedEl.replaceChildren();
        loadedCount = 0;
      }
      for (const item of data.events || []) {
        feedEl.append(buildFeedItem(item));
        loadedCount += 1;
      }

      total = Number(data.total || 0);
      nextCursor = data.nextCursor || null;
      const hasMore = Boolean(data.hasMore && nextCursor);

      feedEl.hidden = loadedCount === 0;
      moreBtn.hidden = !hasMore;
      endEl.hidden = hasMore || loadedCount === 0;
      countEl.textContent = `${total} ${total === 1 ? 'record' : 'records'}`;

      if (loadedCount === 0) {
        const hasFilters = categoryFilter !== 'all' || !activeFiltersEl.hidden;
        noticeEl.textContent = hasFilters
          ? 'No audit events match the current filters.'
          : 'No audit events have been recorded yet.';
        noticeEl.hidden = false;
      }
    } catch (err) {
      if (err?.name === 'AbortError' || gen !== requestGen) return;
      skeletonEl.hidden = true;
      delete feedEl.dataset.loading;
      errorText.textContent = err.message || 'Unable to load audit records.';
      errorBox.hidden = false;
      if (loadedCount === 0) {
        feedEl.hidden = true;
        countEl.textContent = '0 records';
      }
    } finally {
      if (gen === requestGen) { moreBtn.disabled = false; moreBtn.removeAttribute('aria-busy'); }
    }
  }

  async function loadFilters() {
    const generation = ++filterGeneration;
    const role = viewRoles[auditView];
    try {
      const data = await Shell.api('admin/audit/filters' + (role ? '?actorRole=' + role : ''));
      if (generation !== filterGeneration) return;
      if (data.timezone) {
        reportingTz = data.timezone;
        tzEl.textContent = reportingTz;
        tzEl.hidden = false;
      }
      const curActor = actorEl.value;
      actorEl.replaceChildren(new Option('All actors', ''));
      for (const act of data.actors || []) {
        if (!act.value) continue;
        actorEl.add(new Option(act.label || act.value, act.value));
      }
      if (curActor && ![...actorEl.options].some((o) => o.value === curActor)) {
        actorEl.add(new Option(actorLabelOverride || curActor, curActor));
      }
      actorEl.value = curActor;

      const curAction = actionEl.value;
      actionEl.replaceChildren(new Option('All actions', ''));
      for (const actName of [...new Set((data.actions || []).map((a) => a.action).filter(Boolean))]) {
        actionEl.add(new Option(actName, actName));
      }
      actionEl.value = curAction;

      const curType = entityTypeEl.value;
      entityTypeEl.replaceChildren(new Option('All types', ''));
      for (const et of data.entityTypes || []) {
        entityTypeEl.add(new Option(et, et));
      }
      if (curType && ![...entityTypeEl.options].some((o) => o.value === curType)) {
        entityTypeEl.add(new Option(curType, curType));
      }
      entityTypeEl.value = curType;
    } catch (err) {
      if (generation !== filterGeneration) return;
      errorText.textContent = err.message || 'Could not load audit filter options.';
      errorBox.hidden = false;
    }
  }

  function resetAllFilters() {
    clearTimeout(debounceTimer);
    categoryFilter = 'all';
    searchEl.value = '';
    actorEl.value = '';
    actorLabelOverride = '';
    actionEl.value = '';
    entityTypeEl.value = '';
    entityIdEl.value = '';
    outcomeEl.value = '';
    fromEl.value = '';
    toEl.value = '';
    nextCursor = null;
    renderCategoryTabs();
    syncUrlFromState();
    loadAudit(false);
  }

  retryBtn.addEventListener('click', () => {
    loadFilters();
    loadAudit(false);
  });
  refreshBtn.addEventListener('click', async () => {
    if (refreshBtn.getAttribute('aria-busy') === 'true') return;
    refreshBtn.setAttribute('aria-busy', 'true');
    nextCursor = null;
    try { await Promise.all([loadFilters(), loadAudit(false)]); }
    finally { refreshBtn.removeAttribute('aria-busy'); }
  });
  clearBtn.addEventListener('click', resetAllFilters);
  moreBtn.addEventListener('click', () => loadAudit(true));

  document.querySelectorAll('[data-audit-view]').forEach(button => {
    button.addEventListener('click', () => {
      const view = button.dataset.auditView;
      if (view === auditView || !Object.hasOwn(viewRoles, view)) return;
      auditView = view;
      renderView();
      feedEl.replaceChildren();
      feedEl.hidden = true;
      loadedCount = 0;
      skeletonEl.hidden = false;
      countEl.textContent = 'Loading records…';
      actorEl.replaceChildren(new Option('All actors', ''));
      actionEl.replaceChildren(new Option('All actions', ''));
      entityTypeEl.replaceChildren(new Option('All types', ''));
      resetAllFilters();
      loadFilters();
    });
  });

  const onDebouncedInput = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      nextCursor = null;
      syncUrlFromState();
      loadAudit(false);
    }, 250);
  };
  searchEl.addEventListener('input', onDebouncedInput);
  entityIdEl.addEventListener('input', onDebouncedInput);

  [actorEl, actionEl, entityTypeEl, outcomeEl, fromEl, toEl].forEach((ctrl) => {
    ctrl.addEventListener('change', () => {
      if (ctrl === actorEl) actorLabelOverride = '';
      nextCursor = null;
      syncUrlFromState();
      loadAudit(false);
    });
  });

  window.addEventListener('popstate', () => {
    readStateFromUrl();
    renderView();
    renderCategoryTabs();
    nextCursor = null;
    feedEl.replaceChildren();
    feedEl.hidden = true;
    loadedCount = 0;
    skeletonEl.hidden = false;
    loadFilters();
    loadAudit(false);
  });

  readStateFromUrl();
  renderView();
  renderCategoryTabs();
  Promise.allSettled([loadFilters(), loadAudit(false)]);
})();
