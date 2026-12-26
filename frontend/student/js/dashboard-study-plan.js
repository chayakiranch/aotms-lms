(() => {
  const summary = document.querySelector('#plannerSummary');
  const bars = document.querySelector('#dashboardActivityBars');
  const goalsHost = document.querySelector('#dashboardGoals');
  const goalCount = document.querySelector('#dashboardGoalCount');
  const goalProgress = document.querySelector('#dashboardGoalProgress');
  const plannerCta = document.querySelector('#plannerCta');
  if (!summary && !bars) return;

  const date = new Date();
  const localDay = value => [value.getFullYear(), value.getMonth() + 1, value.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
  const dateKey = localDay(date);

  function fetchActivity(period, day) {
    const path = 'me/dashboard/activity?period=' + encodeURIComponent(period) + '&today=' + day;
    return window.StudentDashboardData?.fetchCached
      ? window.StudentDashboardData.fetchCached('activity:' + period + ':' + day, path)
      : courseApi.request(path, { signedIn: true });
  }

  function previousActivity(period) {
    const day = new Date(date);
    if (period === 'month') {
      day.setDate(1);
      day.setDate(0);
      return fetchActivity('month', localDay(day));
    }
    if (period === 'last_week') day.setDate(day.getDate() - 7);
    return fetchActivity('last_week', localDay(day));
  }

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
    const comparison = document.querySelector('#activityComparison');
    const studyStat = document.querySelector('#dashboardStudyTime');

    if (statusEl) statusEl.textContent = 'Loading study activity…';
    if (comparison) comparison.hidden = true;
    try {
      const data = await fetchActivity(period, dateKey);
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
        const isToday = period === 'week' && bucket.date === dateKey;
        col.className = 'chart-day' + (isToday ? ' chart-today' : '');
        const bar = document.createElement('span');
        const pct = bucket.minutes > 0 ? Math.round((bucket.minutes / scaleMax) * 100) : 0;
        bar.className = 'bar' + (bucket.minutes > 0 ? ' active-bar' : '');
        bar.style.setProperty('--bar-height', pct + '%');
        bar.title = `${isToday ? 'Today · ' : ''}${bucket.label}: ${bucket.minutes} min`;
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', `${isToday ? 'Today, ' : ''}${bucket.label}: ${bucket.minutes} minutes`);
        const slot = document.createElement('span');
        slot.className = 'chart-bar-slot';
        slot.append(bar);
        const label = document.createElement('small');
        label.textContent = bucket.label;
        col.append(slot, label);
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
      if (comparison) previousActivity(period).then(previous => {
        if (requestId !== activityRequest || !(previous.totalMinutes > 0)) return;
        const difference = (data.totalMinutes || 0) - previous.totalMinutes;
        const reference = period === 'month' ? 'last month' : period === 'last_week' ? 'the week before' : 'last week';
        const amount = formatDuration(Math.abs(difference));
        comparison.textContent = difference === 0 ? 'Same as ' + reference
          : amount.value + ' ' + amount.unit + (difference > 0 ? ' more than ' : ' less than ') + reference;
        comparison.hidden = false;
      }).catch(() => { /* The chart remains available if comparison data cannot be loaded. */ });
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
      const completed = data.completedCount ?? goals.filter(goal => goal.completed).length;
      const total = data.totalCount ?? goals.length;
      if (goalCount) goalCount.textContent = completed + ' of ' + total + ' completed';
      if (goalProgress) {
        const percent = total ? Math.min(100, Math.round(completed * 100 / total)) : 0;
        goalProgress.hidden = !total;
        goalProgress.setAttribute('aria-valuenow', String(percent));
        goalProgress.setAttribute('aria-valuetext', completed + ' of ' + total + ' goals completed');
        goalProgress.firstElementChild.style.width = percent + '%';
      }
      if (!goals.length) {
        const more = document.querySelector('#showAllDashboardGoals');
        if (more) more.hidden = true;
        summary.hidden = false;
        summary.textContent = 'No study goals scheduled for this week yet.';
        if (goalsHost) {
          goalsHost.replaceChildren();
          goalsHost.hidden = true;
        }
        if (plannerCta) setPlannerCta('Create study goal');
        return;
      }

      summary.textContent = '';
      summary.hidden = true;
      if (plannerCta) setPlannerCta('Open Study Plan');
      if (goalsHost) {
        goalsHost.hidden = false;
        goalsHost.replaceChildren();
        const more = document.querySelector('#showAllDashboardGoals');
        let expanded = false;
        const groupFor = goal => goal.completed ? 'Completed' : goal.day === dateKey ? 'Today'
          : goal.day < dateKey ? 'Earlier this week' : 'Upcoming';
        const ordered = ['Today', 'Earlier this week', 'Upcoming', 'Completed']
          .map(label => ({ label, goals: goals.filter(goal => groupFor(goal) === label) }));
        const renderGoals = () => {
          goalsHost.replaceChildren();
          let remaining = expanded ? Infinity : 4;
          for (const group of ordered) {
            const visible = group.goals.slice(0, remaining);
            if (!visible.length) continue;
            const section = document.createElement('section');
            section.className = 'goal-group';
            const heading = document.createElement('h3');
            heading.textContent = group.label;
            section.append(heading);
            for (const goal of visible) {
              const row = document.createElement('a');
              row.className = 'goal-row' + (goal.completed ? ' goal-complete' : '');
              row.href = 'learning.html?course=' + encodeURIComponent(goal.courseId) + '&lessonId=' + encodeURIComponent(goal.lessonId);
              const check = document.createElement('span');
              check.className = 'goal-check' + (goal.completed ? ' done' : '');
              if (goal.completed) {
                if (window.PortalNavigation?.icon) check.append(window.PortalNavigation.icon('check'));
                else check.textContent = '✓';
              }
              check.setAttribute('aria-hidden', 'true');
              const copy = document.createElement('span');
              const title = document.createElement('b');
              title.textContent = goal.title;
              const due = goal.day === dateKey ? 'Today' : new Date(goal.day + 'T12:00:00')
                .toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
              const sub = document.createElement('small');
              sub.textContent = `${goal.kind === 'review' ? 'Review · ' : ''}${goal.courseTitle} · ${due} · ${goal.minutes} min`;
              copy.append(title, sub);
              const badge = document.createElement('span');
              badge.className = 'goal-status ' + (goal.completed ? 'done-status' : 'upcoming-status');
              badge.textContent = goal.completed ? 'Done' : group.label === 'Earlier this week' ? 'Past due' : 'Scheduled';
              row.append(check, copy, badge);
              section.append(row);
            }
            goalsHost.append(section);
            remaining -= visible.length;
            if (remaining <= 0) break;
          }
        };
        if (more) {
          more.hidden = goals.length <= 4;
          more.textContent = 'More';
          more.setAttribute('aria-expanded', 'false');
          more.onclick = () => {
            expanded = !expanded;
            more.textContent = expanded ? 'Less' : 'More';
            more.setAttribute('aria-expanded', String(expanded));
            renderGoals();
          };
        }
        renderGoals();
      }
    } catch {
      summary.hidden = false;
      if (goalProgress) goalProgress.hidden = true;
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

  function setPlannerCta(label) {
    if (!plannerCta) return;
    const arrow = document.createElement('span');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    plannerCta.replaceChildren(document.createTextNode(label + ' '), arrow);
  }

  loadActivity('week');
  loadGoals();
})();
