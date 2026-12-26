(() => {
  const $ = (id) => document.getElementById(id);
  const shell = window.AdminRebuildShell;
  const charts = window.AdminDashboardCharts;

  const el = (tag, text = '', cls = '') => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };

  const link = (text, href, cls = '') => {
    const a = el('a', text, cls);
    a.href = href;
    return a;
  };

  const num = new Intl.NumberFormat();
  const state = {
    range: '',
    start: '',
    end: '',
    revenueGroup: 'auto',
    growthGroup: 'auto',
    activityKind: 'all',
    coursesActivated: false,
    activityActivated: false
  };

  const controllers = {};
  const generations = {
    overview: 0,
    support: 0,
    pending: 0,
    health: 0,
    learners: 0,
    revenue: 0,
    courses: 0,
    activity: 0
  };

  function beginRequest(key) {
    if (controllers[key]) controllers[key].abort();
    const ctrl = new AbortController();
    controllers[key] = ctrl;
    generations[key] += 1;
    return { gen: generations[key], signal: ctrl.signal };
  }

  function isAborted(error) {
    return error?.name === 'AbortError';
  }

  function formatDelta(changePercent, suffix = 'vs prior period') {
    if (changePercent === null || changePercent === undefined) return 'New in selected period';
    const sign = changePercent > 0 ? '+' : '';
    return `${sign}${changePercent}% ${suffix}`;
  }

  function deltaClass(changePercent, invert = false) {
    if (changePercent === null || changePercent === undefined || changePercent === 0) return 'delta-neutral';
    const positive = invert ? changePercent < 0 : changePercent > 0;
    return positive ? 'delta-up' : 'delta-down';
  }

  function setStatusBanner(message, isError = false) {
    const banner = $('status');
    banner.textContent = message;
    banner.hidden = !message;
    banner.dataset.state = isError ? 'error' : 'ready';
  }

  function periodQuery(extra = {}, forceRefresh = false) {
    const params = { ...extra };
    if (state.range) params.range = state.range;
    const q = new URLSearchParams(params);
    if (state.range === 'custom' && state.start && state.end) {
      q.set('start', state.start);
      q.set('end', state.end);
    }
    if (forceRefresh) q.set('refresh', 'true');
    return q.toString();
  }

  function setSectionBusy(sectionId, busy, quiet = false) {
    const section = $(sectionId);
    if (!section) return;
    if (busy) {
      section.setAttribute('aria-busy', 'true');
      if (!quiet) section.dataset.loading = 'true';
      else delete section.dataset.loading;
    } else {
      section.removeAttribute('aria-busy');
      delete section.dataset.loading;
    }
  }

  function renderOverview(overview) {
    const { admin, period, kpis } = overview;
    if (!state.range && period?.range) {
      state.range = period.range;
      document.querySelectorAll('.dash-preset').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.range === state.range));
      });
    }
    shell.setAdminIdentity(admin?.name, admin?.email);
    $('adminWelcomeName').textContent = admin?.name || 'Administrator';
    window.portalPolish.count($('heroNetRevenue'), kpis.totalRevenue.valueMinor, n => shell.formatMoney(n));
    const tz = period.timezone || 'UTC';
    const presetLabels = { today: `Today (${tz})`, '7d': `Last 7 days (${tz})`, '30d': `Last 30 days (${tz})`, custom: `Custom range (${tz})` };
    $('heroPeriodLabel').textContent = presetLabels[period.range] || 'Selected period';
    $('heroRevenueBreakdown').textContent =
      `Gross ${shell.formatMoney(kpis.totalRevenue.grossMinor)} · Refunds ${shell.formatMoney(kpis.totalRevenue.refundMinor)} · All-time net ${shell.formatMoney(kpis.totalRevenue.allTimePaidMinor)}`;

    window.portalPolish.count($('kpiTotalLearners'), kpis.totalLearners.value, n => num.format(n));
    const learnersFoot = $('kpiTotalLearnersFoot');
    learnersFoot.className = 'stat-foot ' + deltaClass(kpis.totalLearners.changePercent);
    learnersFoot.textContent = `+${num.format(kpis.totalLearners.newInPeriod)} new · ${formatDelta(kpis.totalLearners.changePercent)}`;

    window.portalPolish.count($('kpiActiveToday'), kpis.activeLearnersToday.value, n => num.format(n));
    const activeFoot = $('kpiActiveTodayFoot');
    activeFoot.className = 'stat-foot ' + deltaClass(kpis.activeLearnersToday.changePercent);
    activeFoot.textContent = `${num.format(kpis.activeLearnersToday.previousValue)} yesterday · ${formatDelta(kpis.activeLearnersToday.changePercent, 'vs yesterday')}`;

    window.portalPolish.count($('kpiTotalCourses'), kpis.totalCourses.value, n => num.format(n));
    $('kpiTotalCoursesFoot').textContent = kpis.totalCourses.archived
      ? `${num.format(kpis.totalCourses.archived)} archived`
      : 'Across published & draft';

    window.portalPolish.count($('kpiPublishedCourses'), kpis.publishedCourses.value, n => num.format(n));
    const pubFoot = $('kpiPublishedCoursesFoot');
    pubFoot.className = 'stat-foot ' + deltaClass(kpis.publishedCourses.changePercent);
    pubFoot.textContent = `${num.format(kpis.publishedCourses.newInPeriod)} published in period`;

    window.portalPolish.count($('kpiDraftCourses'), kpis.draftCourses.value, n => num.format(n));
    $('kpiDraftCoursesFoot').textContent = kpis.draftCourses.value ? 'Unpublished drafts' : 'No pending drafts';

    window.portalPolish.count($('kpiRevenue'), kpis.totalRevenue.valueMinor, n => shell.formatMoney(n));
    const revFoot = $('kpiRevenueFoot');
    revFoot.className = 'stat-foot ' + deltaClass(kpis.totalRevenue.changePercent);
    revFoot.textContent =
      `Gross ${shell.formatMoney(kpis.totalRevenue.grossMinor)} · Refunds ${shell.formatMoney(kpis.totalRevenue.refundMinor)} · ${formatDelta(kpis.totalRevenue.changePercent)}`;

    window.portalPolish.count($('kpiPendingRefunds'), kpis.pendingRefunds.value, n => num.format(n));
    $('kpiPendingRefundsFoot').textContent = kpis.pendingRefunds.value
      ? `${shell.formatMoney(kpis.pendingRefunds.amountMinor)} awaiting review`
      : 'No pending refund requests';
  }

  function renderMiniStat(label, value, foot, accent = '') {
    const card = el('div', '', 'dash-mini-stat');
    if (accent) card.dataset.accent = accent;
    card.append(el('span', label, 'dash-mini-label'), el('strong', value, 'dash-mini-val'), el('small', foot, 'dash-mini-foot'));
    return card;
  }

  function renderLearnerAnalytics(learners) {
    const grid = $('learningStatsGrid');
    const completion = learners.courseCompletion;
    const pass = learners.assessmentPassRate;
    const certs = learners.certificatesIssued;

    const completionCard = renderMiniStat(
      'Course completion rate', completion.ratePercent === null ? '—' : `${completion.ratePercent}%`,
      `${num.format(completion.completedEnrollments)} of ${num.format(completion.totalEnrollments)} enrollments`
    );
    if (completion.ratePercent !== null) completionCard.append(charts.progress(completion.ratePercent,'Course completion rate'));
    const assessmentCard = renderMiniStat(
      'Quiz & exam pass rate', pass.ratePercent === null ? '—' : `${pass.ratePercent}%`,
      pass.total ? `${num.format(pass.passed)}/${num.format(pass.total)} passed (${pass.quizTotal} quiz, ${pass.examTotal} exam)` : 'No attempts in period'
    );
    const donut=charts.passDonut(pass);
    if(donut){assessmentCard.classList.add('dash-donut-stat');assessmentCard.querySelector('.dash-mini-val').hidden=true;assessmentCard.append(donut);}
    grid.replaceChildren(
      renderMiniStat('New registrations', num.format(learners.newRegistrations.value), formatDelta(learners.newRegistrations.changePercent)),
      renderMiniStat('Course enrollments', num.format(learners.enrollments.value), formatDelta(learners.enrollments.changePercent)),
      completionCard, assessmentCard,
      renderMiniStat('Certificates issued', num.format(certs.value), `${num.format(certs.totalActive)} active total`)
    );
    const granNames = {hour:'Hourly',day:'Daily',week:'Weekly',month:'Monthly'};
    const autoButton=document.querySelector('[data-growth-group="auto"]');
    if(state.growthGroup==='auto')autoButton.title='Automatic grouping: '+(granNames[learners.period?.granularity]||'Daily');
    charts.renderLearnerGrowthChart($('learnerGrowthChart'), learners.growthSeries, learners.period?.granularity || 'day');
  }

  function renderRevenueAnalytics(revenue) {
    const s = revenue.summary;
    $('revenueStatsGrid').replaceChildren(
      renderMiniStat('Gross revenue', shell.formatMoney(s.grossMinor), `${num.format(s.successfulPurchases)} successful purchase(s)`),
      renderMiniStat('Refunds', shell.formatMoney(s.refundMinor), `${num.format(s.refundedOrders)} refunded order(s)`, s.refundMinor > 0 ? 'warn' : ''),
      renderMiniStat('Net revenue', shell.formatMoney(s.netMinor), formatDelta(s.changePercent), 'brand'),
      renderMiniStat('Daily / Weekly / Monthly', shell.formatMoney(s.dailyNetMinor, true), `7d ${shell.formatMoney(s.weeklyNetMinor, true)} · 30d ${shell.formatMoney(s.monthlyNetMinor, true)}`),
      renderMiniStat('Failed payments', num.format(s.failedPayments), `${num.format(s.pendingOrders)} pending checkout(s) · excluded from revenue`)
    );

    const topBox = $('topSellingList');
    const top = revenue.topSellingCourses || [];
    if (!top.length) {
      topBox.replaceChildren(el('p', 'No paid course orders in this period.', 'muted'));
    } else {
      const positiveMax=Math.max(0,...top.map(item=>Number(item.netMinor)||0));
      const negativeMax=Math.max(0,...top.map(item=>-(Number(item.netMinor)||0)));
      topBox.replaceChildren(...top.map((item) => {
        const row = link('', `/admin/html/course.html?id=${encodeURIComponent(item.courseId)}`, 'dash-compact-row dash-ranked-row');
        const left = el('div');
        left.append(el('strong', item.title), el('small', `${num.format(item.purchases)} paid · ${num.format(item.refunds)} refunded`));
        row.append(left, el('span', shell.formatMoney(item.netMinor), 'dash-row-metric'), charts.rankBar(Number(item.netMinor)||0,positiveMax,negativeMax));
        return row;
      }));
    }

    charts.renderRevenueChart($('revenueChart'), revenue.series, shell.formatMoney, revenue.granularity === 'day');
  }

  const courseListSize = 5;
  const courseListDefaults = { popular: 2, top: courseListSize };
  const courseListLimits = { ...courseListDefaults };
  const courseListExpanded = { popular: false, top: false };
  let expandedCourseData = null;
  let expandedCourseQuery = '';
  let courseListData = null;
  let courseListQuery = '';
  let courseListRequest = null;

  function updateCourseListControls(courseData) {
    for (const [kind, items, control] of [
      ['popular', courseData.popularCourses || [], $('popularCoursesMore')],
      ['top', courseData.courses || [], $('topCoursesMore')]
    ]) {
      const expanded = courseListExpanded[kind];
      control.hidden = items.length <= courseListDefaults[kind] && !expanded;
      control.removeAttribute('data-retry');
      control.textContent = expanded ? 'Less' : 'More';
      control.setAttribute('aria-expanded', String(expanded));
    }
  }

  async function toggleCourseList(kind) {
    if (!courseListData) return;
    const control = $(kind === 'popular' ? 'popularCoursesMore' : 'topCoursesMore');
    if (courseListExpanded[kind]) {
      courseListLimits[kind] = courseListDefaults[kind];
      courseListExpanded[kind] = false;
      renderCoursesData(courseListData);
      return;
    }
    const query = courseListQuery;
    control.disabled = true; control.setAttribute('aria-busy', 'true');
    const oldLabel = control.textContent;
    
    try {
      let data = courseListData;
      if (expandedCourseQuery === query && expandedCourseData) data = expandedCourseData;
      else {
        if (!courseListRequest || courseListRequest.query !== query) {
          const params = new URLSearchParams(query);
          params.set('limit', '50');
          courseListRequest = { query, promise: shell.api('admin/dashboard/course-analytics?' + params.toString(), { useCache: true }) };
        }
        const request = courseListRequest;
        try { data = await request.promise; }
        finally { if (courseListRequest === request) courseListRequest = null; }
        if (courseListQuery !== query) return;
        expandedCourseData = data;
        expandedCourseQuery = query;
      }
      const items = kind === 'popular' ? data.popularCourses : data.courses;
      courseListLimits[kind] = Math.max(courseListDefaults[kind], (items || []).length);
      courseListExpanded[kind] = courseListLimits[kind] > courseListDefaults[kind];
      renderCoursesData(data);
    } catch {
      control.dataset.retry = 'true';
      control.textContent = 'Try again';
    } finally {
      control.disabled = false; control.removeAttribute('aria-busy');
      if (control.textContent === 'Loading…') control.textContent = oldLabel;
    }
  }

  function renderCoursesData(courseData) {
    courseListData = courseData;
    updateCourseListControls(courseData);
    const popularBox = $('popularCoursesList');
    const popular = courseData.popularCourses || [];
    if (!popular.length) {
      popularBox.replaceChildren(el('p', 'No enrolled courses yet.', 'muted'));
    } else {
      const maximum=Math.max(0,...popular.map(c=>Number(c.enrolledLearners)||0));
      popularBox.replaceChildren(...popular.slice(0, courseListLimits.popular).map((c) => {
        const row = link('', `/admin/html/course.html?id=${encodeURIComponent(c.id)}`, 'dash-compact-row dash-ranked-row');
        const left = el('div');
        left.append(el('strong', c.title), el('small', `${c.status} · ${c.completionRate === null ? 'No completion data' : c.completionRate + '% completed'}`));
        row.append(left, el('span', `${num.format(c.enrolledLearners)} enrolled`, 'dash-row-metric'), charts.rankBar(Number(c.enrolledLearners)||0,maximum));
        return row;
      }));
    }

    $('topCoursesSkeleton').hidden = true;
    const list = courseData.courses || [];
    $('topCoursesEmpty').hidden = list.length > 0;
    $('topCoursesWrap').hidden = list.length === 0;
    if (!list.length) return;

    const rows = list.slice(0, courseListLimits.top).map((course) => {
      const tr = document.createElement('tr');
      const nameCell = tr.insertCell();
      const titleLink = link(course.title, `/admin/html/course.html?id=${encodeURIComponent(course.id)}`, 'dash-table-link');
      const sub = el('small', `${course.lessonCount} lesson${course.lessonCount === 1 ? '' : 's'} · ${course.access === 'paid' ? shell.formatMoney(Math.round(course.price * 100)) : 'Free'}`);
      nameCell.append(titleLink, sub);

      const statusCell = tr.insertCell();
      const badge = el('span', course.status, 'course-status-badge');
      badge.dataset.status = course.status.toLowerCase();
      statusCell.append(badge);

      const enrollCell = tr.insertCell();
      enrollCell.append(
        el('strong', num.format(course.enrolledLearners)),
        el('small', course.newEnrollmentsInPeriod ? `+${num.format(course.newEnrollmentsInPeriod)} in period` : `${num.format(course.totalEnrollments)} total`)
      );

      const compCell = tr.insertCell();
      if (course.completionRate === null) {
        compCell.textContent = '—';
      } else {
        const compWrap = el('div', '', 'dash-progress-cell');
        const bar = charts.progress(course.completionRate, `${course.title} course completion rate`);
        compWrap.append(bar, el('span', `${course.completionRate}%`));
        compCell.append(compWrap);
      }

      tr.insertCell().textContent = course.access === 'free' && course.revenueMinor === 0 ? 'Free' : shell.formatMoney(course.revenueMinor);
      tr.insertCell().textContent = shell.formatDate(course.updatedAt);
      return tr;
    });

    $('topCoursesRows').replaceChildren(...rows);
  }

  function renderPendingActions(pending) {
    shell.syncNotifications(pending);
    const total = Number(pending.totalPending || 0);
    const badge = $('pendingTotalBadge');
    badge.textContent = `${num.format(total)} pending`;
    badge.dataset.hasPending = String(total > 0);

    $('pendingActionsList').replaceChildren(...(pending.items || []).map((item) => {
      const a = link('', item.href || '/admin/html/index.html', 'dash-pending-item');
      a.dataset.severity = item.severity || 'neutral';
      const copy = el('div', '', 'dash-pending-copy');
      copy.append(el('strong', item.label), el('small', item.description));
      a.append(copy, el('span', num.format(item.count), 'dash-pending-count'));
      return a;
    }));
  }

  // FIX: SUPPORT-DASHBOARD — refresh independently of the selected reporting period.
  async function loadSupportQueue(forceRefresh = false) {
    const { gen, signal } = beginRequest('support');
    const status = $('supportQueueStatus');
    const panel = $('sectionSupport');
    $('retrySupportQueue').hidden = true;
    if (!panel.dataset.state) status.textContent = 'Checking the support queue…';
    try {
      const data = await shell.api('support/summary', { forceRefresh, signal });
      if (gen !== generations.support) return;
      panel.querySelectorAll('[data-support-count]').forEach(node => {
        node.textContent = num.format(data[node.dataset.supportCount]);
      });
      panel.dataset.state = data.needsReply > 0 ? 'attention' : data.unresolved > 0 ? 'waiting' : 'clear';
      status.textContent = data.needsReply > 0
        ? `${num.format(data.needsReply)} ${data.needsReply === 1 ? 'ticket needs' : 'tickets need'} an admin reply.`
        : data.unresolved > 0 ? 'No replies needed. Active tickets may be waiting for students.' : 'The support queue is clear.';
    } catch (error) {
      if (isAborted(error) || gen !== generations.support) return;
      panel.dataset.state = 'error';
      status.textContent = 'Could not load the support queue.';
      panel.querySelectorAll('[data-support-count]').forEach(node => { node.textContent = '—'; });
      $('retrySupportQueue').hidden = false;
    }
  }

  function renderActivities(data) {
    const actList = $('recentActivityList');
    const items = data.activities || [];
    if (!items.length) {
      actList.replaceChildren(el('p', 'No matching platform activity recorded yet.', 'muted'));
    } else {
      actList.replaceChildren(...items.map((item) => {
        const row = el('div', '', 'dash-activity-row');
        const dot = el('span', item.category.charAt(0), 'dash-activity-badge');
        dot.dataset.category = item.category.toLowerCase();
        const body = el('div', '', 'dash-activity-body');
        const head = el('div', '', 'dash-activity-head');
        head.append(el('strong', item.type), el('time', shell.formatRelative(item.timestamp)));
        head.lastChild.title = shell.formatDateTime(item.timestamp);

        const meta = el('small', '');
        meta.append(link(item.learnerName, item.learnerHref));
        if (item.courseTitle) meta.append(' · ', link(item.courseTitle, item.href));
        else if (item.detail) meta.append(' · ' + item.detail);
        body.append(head, meta);
        row.append(dot, body);
        return row;
      }));
    }

    const auditList = $('auditPreviewList');
    const audits = data.auditPreview || [];
    if (!audits.length) {
      auditList.replaceChildren(el('p', 'No admin audit events recorded yet.', 'muted'));
    } else {
      auditList.replaceChildren(...audits.map((ev) => {
        const row = el('div', '', 'dash-activity-row');
        const dot = el('span', ev.category.charAt(0), 'dash-activity-badge');
        const body = el('div', '', 'dash-activity-body');
        const head = el('div', '', 'dash-activity-head');
        head.append(el('strong', ev.action), el('time', shell.formatRelative(ev.timestamp)));
        head.lastChild.title = shell.formatDateTime(ev.timestamp);
        body.append(head, el('small', `${ev.category} · ${ev.target} · by ${ev.actor}`));
        row.append(dot, body);
        return row;
      }));
    }
  }

  function renderPlatformHealth(health) {
    const box = $('platformHealthList');
    const services = health?.services || [];
    if (!services.length) {
      box.replaceChildren(el('p', 'Health status unavailable.', 'muted'));
      return;
    }
    box.replaceChildren(...services.map((svc) => {
      const card = el('div', '', 'dash-health-item');
      card.dataset.status = svc.status;
      const top = el('div', '', 'dash-health-top');
      top.append(el('strong', svc.name), el('span', svc.label, 'dash-health-badge'));
      card.append(top, el('small', svc.detail));
      return card;
    }));
  }

  async function loadOverviewSection(forceRefresh = false) {
    const { gen, signal } = beginRequest('overview');
    $('overviewError').hidden = true;
    setSectionBusy('sectionOverview', true);
    try {
      const data = await shell.api('admin/dashboard/overview?' + periodQuery({}, forceRefresh), { useCache: true, forceRefresh, signal });
      if (gen !== generations.overview) return;
      setStatusBanner('');
      renderOverview(data);
    } catch (error) {
      if (isAborted(error) || gen !== generations.overview) return;
      const msg = error?.message || 'Could not load KPI snapshot.';
      if (/Admin access required/i.test(msg)) {
        setStatusBanner('Admin access required. Sign in with the configured administrator account.', false);
      } else {
        $('overviewErrorMsg').textContent = msg;
        $('overviewError').hidden = false;
      }
    } finally {
      if (gen === generations.overview) setSectionBusy('sectionOverview', false);
    }
  }

  async function loadPendingSection(forceRefresh = false) {
    const { gen, signal } = beginRequest('pending');
    $('pendingError').hidden = true;
    setSectionBusy('sectionPending', true);
    try {
      const q = forceRefresh ? '?refresh=true' : '';
      const data = await shell.api('admin/dashboard/pending-actions' + q, { useCache: true, forceRefresh, signal });
      if (gen !== generations.pending) return;
      renderPendingActions(data);
    } catch (error) {
      if (isAborted(error) || gen !== generations.pending) return;
      $('pendingError').hidden = false;
      $('pendingTotalBadge').textContent = 'Unavailable';
    } finally {
      if (gen === generations.pending) setSectionBusy('sectionPending', false);
    }
  }

  async function loadHealthSection(forceRefresh = false) {
    const { gen, signal } = beginRequest('health');
    const btn = $('retryHealth');
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    setSectionBusy('sectionHealth', true);
    try {
      const q = forceRefresh ? '?refresh=true' : '';
      const health = await shell.api('admin/dashboard/platform-health' + q, { useCache: true, cacheTtlMs: 15000, forceRefresh, signal });
      if (gen !== generations.health) return;
      renderPlatformHealth(health);
    } catch (error) {
      if (isAborted(error) || gen !== generations.health) return;
      $('platformHealthList').replaceChildren(el('p', 'Could not verify service telemetry.', 'muted'));
    } finally {
      if (gen === generations.health) {
        btn.disabled = false; btn.removeAttribute('aria-busy');
        setSectionBusy('sectionHealth', false);
      }
    }
  }

  async function loadLearnersSection(forceRefresh = false, quiet = false) {
    const { gen, signal } = beginRequest('learners');
    $('learnersError').hidden = true;
    setSectionBusy('sectionLearning', true, quiet);
    try {
      const data = await shell.api('admin/dashboard/learner-analytics?' + periodQuery({ group_by: state.growthGroup }, forceRefresh), { useCache: true, forceRefresh, signal });
      if (gen !== generations.learners) return;
      renderLearnerAnalytics(data);
    } catch (error) {
      if (isAborted(error) || gen !== generations.learners) return;
      $('learnersError').hidden = false;
    } finally {
      if (gen === generations.learners) setSectionBusy('sectionLearning', false);
    }
  }

  async function loadRevenueSection(forceRefresh = false, quiet = false) {
    const { gen, signal } = beginRequest('revenue');
    $('revenueError').hidden = true;
    setSectionBusy('sectionRevenue', true, quiet);
    try {
      const data = await shell.api(
        'admin/dashboard/revenue-analytics?' + periodQuery({ group_by: state.revenueGroup }, forceRefresh),
        { useCache: true, forceRefresh, signal }
      );
      if (gen !== generations.revenue) return;
      renderRevenueAnalytics(data);
    } catch (error) {
      if (isAborted(error) || gen !== generations.revenue) return;
      $('revenueError').hidden = false;
    } finally {
      if (gen === generations.revenue) setSectionBusy('sectionRevenue', false);
    }
  }

  async function loadCoursesSection(forceRefresh = false) {
    state.coursesActivated = true;
    const { gen, signal } = beginRequest('courses');
    $('coursesError').hidden = true;
    setSectionBusy('sectionCourses', true);
    try {
      const query = periodQuery({}, forceRefresh);
      const normalizedQuery = periodQuery({}, false);
      if (courseListQuery !== normalizedQuery || forceRefresh) {
        courseListQuery = normalizedQuery;
        expandedCourseData = null;
        expandedCourseQuery = '';
        Object.assign(courseListLimits, courseListDefaults);
        courseListExpanded.popular = courseListExpanded.top = false;
      }
      const data = await shell.api('admin/dashboard/course-analytics?' + query, { useCache: true, forceRefresh, signal });
      if (gen !== generations.courses) return;
      renderCoursesData(data);
    } catch (error) {
      if (isAborted(error) || gen !== generations.courses) return;
      $('topCoursesSkeleton').hidden = true;
      $('coursesError').hidden = false;
    } finally {
      if (gen === generations.courses) setSectionBusy('sectionCourses', false);
    }
  }

  async function loadActivitySection(forceRefresh = false) {
    state.activityActivated = true;
    const { gen, signal } = beginRequest('activity');
    $('activityError').hidden = true;
    setSectionBusy('sectionActivity', true);
    try {
      const q = new URLSearchParams({ kind: state.activityKind, limit: '10' });
      if (forceRefresh) q.set('refresh', 'true');
      const data = await shell.api('admin/dashboard/recent-activities?' + q.toString(), { useCache: true, forceRefresh, signal });
      if (gen !== generations.activity) return;
      renderActivities(data);
    } catch (error) {
      if (isAborted(error) || gen !== generations.activity) return;
      $('activityError').hidden = false;
    } finally {
      if (gen === generations.activity) setSectionBusy('sectionActivity', false);
    }
  }

  async function loadDateSensitiveSections(forceRefresh = false) {
    // Priority 1 (KPIs + Pending) & Priority 2 (Learners + Revenue) run concurrently;
    // Below-the-fold sections refresh if already observed.
    const tasks = [
      loadOverviewSection(forceRefresh),
      loadLearnersSection(forceRefresh),
      loadRevenueSection(forceRefresh)
    ];
    if (forceRefresh) {
      tasks.push(loadPendingSection(true));
    }
    if (state.coursesActivated || forceRefresh) {
      tasks.push(loadCoursesSection(forceRefresh));
    }
    if (state.activityActivated && forceRefresh) {
      tasks.push(loadActivitySection(true));
    }
    await Promise.allSettled(tasks);
  }

  function setupLazyObservers() {
    if (!('IntersectionObserver' in window)) {
      loadCoursesSection(false);
      loadActivitySection(false);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (entry.target.id === 'sectionCourses' && !state.coursesActivated) {
            observer.unobserve(entry.target);
            loadCoursesSection(false);
          } else if (entry.target.id === 'sectionActivity' && !state.activityActivated) {
            observer.unobserve(entry.target);
            loadActivitySection(false);
          }
        }
      },
      { rootMargin: '260px 0px' }
    );
    observer.observe($('sectionCourses'));
    observer.observe($('sectionActivity'));
  }

  function bindControls() {
    const presets = [...document.querySelectorAll('.dash-preset')];
    const customForm = $('customRangeForm');

    presets.forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.range;
        state.range = next;
        presets.forEach((p) => p.setAttribute('aria-pressed', String(p === btn)));
        customForm.hidden = next !== 'custom';
        if (next === 'custom') {
          const todayIso = new Date().toISOString().slice(0, 10);
          if (!$('customEnd').value) $('customEnd').value = todayIso;
          if (!$('customStart').value) {
            const d = new Date();
            d.setUTCDate(d.getUTCDate() - 29);
            $('customStart').value = d.toISOString().slice(0, 10);
          }
          return;
        }
        loadDateSensitiveSections(false);
      });
    });

    customForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const s = $('customStart').value;
      const e = $('customEnd').value;
      if (!s || !e || s > e) {
        setStatusBanner('Choose a valid custom date range where start is on or before end.', true);
        return;
      }
      state.start = s;
      state.end = e;
      state.range = 'custom';
      loadDateSensitiveSections(false);
    });

    document.querySelectorAll('[data-growth-group]').forEach(btn=>{
      btn.addEventListener('click',()=>{
        state.growthGroup=btn.dataset.growthGroup;
        document.querySelectorAll('[data-growth-group]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
        loadLearnersSection(false, true);
      });
    });
    document.querySelectorAll('[data-rev-group]').forEach(btn=>{
      btn.addEventListener('click',()=>{
        state.revenueGroup=btn.dataset.revGroup;
        document.querySelectorAll('[data-rev-group]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
        loadRevenueSection(false, true);
      });
    });

    document.querySelectorAll('.dash-chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activityKind = btn.dataset.activityKind;
        document.querySelectorAll('.dash-chip-btn').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        loadActivitySection(false);
      });
    });

    $('refreshDashboard').addEventListener('click', async () => {
      const btn = $('refreshDashboard');
      btn.disabled = true; btn.setAttribute('aria-busy', 'true');
      
      shell.clearClientCache();
      try {
        await Promise.allSettled([loadDateSensitiveSections(true), loadHealthSection(true), loadSupportQueue(true)]);
      } finally {
        btn.disabled = false; btn.removeAttribute('aria-busy');
        btn.textContent = '↻ Refresh';
      }
    });

    $('retryOverview').addEventListener('click', () => loadOverviewSection(true));
    $('retryPending').addEventListener('click', () => loadPendingSection(true));
    $('retrySupportQueue').addEventListener('click', () => loadSupportQueue(true));
    $('retryHealth').addEventListener('click', () => loadHealthSection(true));
    $('retryLearners').addEventListener('click', () => loadLearnersSection(true));
    $('retryRevenue').addEventListener('click', () => loadRevenueSection(true));
    $('popularCoursesMore').addEventListener('click', () => toggleCourseList('popular'));
    $('topCoursesMore').addEventListener('click', () => toggleCourseList('top'));
    $('retryCourses').addEventListener('click', () => loadCoursesSection(true));
    $('retryActivity').addEventListener('click', () => loadActivitySection(true));
  }

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload();
  });

  bindControls();
  setupLazyObservers();
  setInterval(() => { if (!document.hidden) loadSupportQueue(true); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadSupportQueue(true); });
  // Fire Priority 1, Priority 2, and independent Platform Health concurrently on load
  Promise.allSettled([
    loadOverviewSection(false),
    loadSupportQueue(false),
    loadPendingSection(false),
    loadHealthSection(false),
    loadLearnersSection(false),
    loadRevenueSection(false)
  ]);
})();
