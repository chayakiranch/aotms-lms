(() => {
  const summary = document.querySelector('#plannerSummary');
  const bars = document.querySelector('#dashboardActivityBars');
  const goalsHost = document.querySelector('#dashboardGoals');
  const goalCount = document.querySelector('#dashboardGoalCount');
  const plannerCta = document.querySelector('#plannerCta');
  if (!summary && !bars) return;

  const date = new Date();
  const dateKey = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');

  const formatDuration = minutes => {
    if (!minutes) return { value: '0', unit: 'hrs' };
    if (minutes < 60) return { value: String(minutes), unit: 'min' };
    const hrs = Math.round((minutes / 60) * 10) / 10;
    return { value: String(hrs), unit: hrs === 1 ? 'hr' : 'hrs' };
  };

  let activityRequest = 0;
  let currentPeriod = 'week';

  async function loadActivity(period = 'week') {
    if (!bars) return;
    currentPeriod = period;
    const requestId = ++activityRequest;
    const statusEl = document.querySelector('#activityStatus');
    const hoursEl = document.querySelector('#activityHours');
    const unitEl = document.querySelector('#activityUnit');
    const emptyEl = document.querySelector('#activityEmptyState');
    const chartWrap = document.querySelector('#activityChartWrap');
    const yLabels = document.querySelector('#activityYLabels');
    const legend = document.querySelector('#activityLegend');
    const studyStat = document.querySelector('#dashboardStudyTime');

    if (statusEl) statusEl.textContent = 'Loading study activity…';
    try {
      const path = 'me/dashboard/activity?period=' + encodeURIComponent(period) + '&today=' + dateKey;
      const data = window.StudentDashboardData?.fetchCached
        ? await window.StudentDashboardData.fetchCached('activity:' + period + ':' + dateKey, path)
        : await courseApi.request(path, { signedIn: true });
      if (requestId !== activityRequest) return;

      const formatted = formatDuration(data.totalMinutes || 0);
      if (hoursEl) hoursEl.textContent = formatted.value;
      if (unitEl) unitEl.textContent = formatted.unit;
      if (period === 'week' && studyStat) {
        studyStat.textContent = formatted.value;
        const unitSmall = studyStat.parentElement?.querySelector('small');
        if (unitSmall) unitSmall.textContent = formatted.unit;
      }

      const days = data.days || [];
      const maxMins = Math.max(60, ...days.map(d => d.minutes || 0));
      const maxHours = Math.ceil(maxMins / 60);
      const scaleMax = maxHours * 60;
      if (yLabels) {
        yLabels.replaceChildren(
          ...[maxHours + 'h', Math.round(maxHours * 2 / 3 * 10) / 10 + 'h', Math.round(maxHours / 3 * 10) / 10 + 'h', '0'].map(t => {
            const s = document.createElement('span');
            s.textContent = t;
            return s;
          })
        );
      }

      bars.style.gridTemplateColumns = `repeat(${Math.max(1, days.length)}, 1fr)`;
      bars.replaceChildren();
      for (const bucket of days) {
        const col = document.createElement('div');
        col.className = 'chart-day';
        const bar = document.createElement('span');
        const pct = bucket.minutes > 0 ? Math.max(8, Math.round((bucket.minutes / scaleMax) * 100)) : 4;
        bar.className = 'bar' + (bucket.minutes > 0 ? ' active-bar' : '');
        bar.style.setProperty('--bar-height', pct + '%');
        bar.title = `${bucket.label}: ${bucket.minutes} min`;
        bar.setAttribute('aria-label', `${bucket.label}: ${bucket.minutes} minutes`);
        const label = document.createElement('small');
        label.textContent = bucket.label;
        col.append(bar, label);
        bars.append(col);
      }

      const hasActivity = (data.totalMinutes || 0) > 0;
      if (emptyEl) emptyEl.hidden = hasActivity;
      if (chartWrap) chartWrap.hidden = !hasActivity;
      if (legend) legend.hidden = !hasActivity;
      if (statusEl) {
        const labelMap = { week: 'this week', last_week: 'last week', month: 'this month' };
        statusEl.textContent = hasActivity
          ? 'Estimated time for completed tasks ' + (labelMap[period] || '')
          : 'No completed scheduled tasks ' + (labelMap[period] || '');
      }
    } catch (error) {
      if (requestId !== activityRequest || error.name === 'AbortError') return;
      if (hoursEl) hoursEl.textContent = '—';
      if (period === 'week' && studyStat) studyStat.textContent = '—';
      if (chartWrap) chartWrap.hidden = true;
      if (legend) legend.hidden = true;
      if (emptyEl) emptyEl.hidden = true;
      if (statusEl) {
        statusEl.textContent = 'Activity unavailable. ';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-outline btn-sm';
        retry.textContent = 'Retry';
        retry.addEventListener('click', () => loadActivity(currentPeriod));
        statusEl.append(retry);
      }
    }
  }

  document.querySelectorAll('[data-activity-period]').forEach(btn => {
    btn.addEventListener('click', () => {
      const period = btn.dataset.activityPeriod;
      if (!period || period === currentPeriod) return;
      document.querySelectorAll('[data-activity-period]').forEach(other => {
        const active = other === btn;
        other.classList.toggle('active', active);
        other.setAttribute('aria-pressed', String(active));
      });
      loadActivity(period);
    });
  });

  async function loadGoals() {
    if (!summary) return;
    try {
      const path = 'me/dashboard/goals?today=' + dateKey;
      const data = window.StudentDashboardData?.fetchCached
        ? await window.StudentDashboardData.fetchCached('goals:' + dateKey, path)
        : await courseApi.request(path, { signedIn: true });

      const goals = data.goals || [];
      if (goalCount) goalCount.textContent = (data.completedCount || 0) + ' of ' + (data.totalCount || 0) + ' done';
      if (!goals.length) {
        const more = document.querySelector('#showAllDashboardGoals');
        if (more) more.hidden = true;
        summary.hidden = false;
        summary.textContent = 'No study goals scheduled for this week yet.';
        if (goalsHost) {
          goalsHost.replaceChildren();
          goalsHost.hidden = true;
        }
        if (plannerCta) plannerCta.textContent = 'Create study goal';
        return;
      }

      summary.textContent = '';
      summary.hidden = true;
      if (plannerCta) plannerCta.textContent = 'Open Study Plan';
      if (goalsHost) {
        goalsHost.hidden = false;
        goalsHost.replaceChildren();
        const more = document.querySelector('#showAllDashboardGoals');
        let expanded = false;
        const renderGoals = () => {
          goalsHost.replaceChildren();
          for (const goal of (expanded ? goals : goals.slice(0, 4))) {
          const row = document.createElement('a');
          row.className = 'goal-row';
          row.href = 'learning.html?course=' + encodeURIComponent(goal.courseId) + '&lessonId=' + encodeURIComponent(goal.lessonId);
          const check = document.createElement('span');
          check.className = 'goal-check' + (goal.completed ? ' done' : '');
          check.textContent = goal.completed ? '✓' : '';
          check.setAttribute('aria-hidden', 'true');
          const copy = document.createElement('span');
          const title = document.createElement('b');
          title.textContent = goal.title;
          const due = new Date(goal.day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
          const sub = document.createElement('small');
          sub.textContent = `${goal.courseTitle} · Due ${due} · ${goal.minutes} min`;
          copy.append(title, sub);
          const badge = document.createElement('span');
          badge.className = 'goal-status ' + (goal.completed ? 'done-status' : 'upcoming-status');
          badge.textContent = goal.completed ? 'Done' : 'Scheduled';
          row.append(check, copy, badge);
            goalsHost.append(row);
          }
        };
        if (more) {
          more.hidden = goals.length <= 4;
          more.textContent = 'Show all goals';
          more.setAttribute('aria-expanded', 'false');
          more.onclick = () => {
            expanded = !expanded;
            more.textContent = expanded ? 'Show fewer goals' : 'Show all goals';
            more.setAttribute('aria-expanded', String(expanded));
            renderGoals();
          };
        }
        renderGoals();
      }
    } catch {
      summary.hidden = false;
      if (goalCount) goalCount.textContent = 'Unavailable';
      summary.textContent = 'Study goals could not be loaded. ';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-outline btn-sm';
      retry.textContent = 'Retry';
      retry.addEventListener('click', loadGoals);
      summary.append(retry);
    }
  }

  loadActivity('week');
  loadGoals();
})();
