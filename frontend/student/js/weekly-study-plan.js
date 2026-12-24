(() => {
  const get = id => document.getElementById(id);
  const status = get('planStatus');
  const settings = get('planSettings');
  const settingsDialog = get('planSettingsDialog');
  const content = get('planContent');
  const courseSelect = get('planCourse');
  const move = get('planMove');
  const today = new Date();
  const offsetDate = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const monday = offsetDate(today, -((today.getDay() + 6) % 7));
  const iso = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
  const dateLabel = value => new Date(value + 'T12:00:00').toLocaleDateString(undefined,
    { weekday: 'short', month: 'short', day: 'numeric' });
  const kinds = {learn: 'New lesson', practice: 'Coding practice', quiz: 'Quiz', review: 'Review'};
  const statusLabels = {completed: 'Completed ✓', missed: 'Missed', today: 'Today', scheduled: 'Scheduled'};
  const defaultDays = [0, 2, 4];
  let week = monday;
  let plan;
  let currentPlan;
  let moving;
  let loading = 0;
  // [NEW] Serialize writes across every action in this view.
  let saving = false;
  const dateQuery = () => '?today=' + iso(new Date());
  const asDate = value => new Date(value + 'T12:00:00');
  const signIn = error => {
    if (error.status === 401) {
      location.replace('login.html');
      return true;
    }
    return false;
  };

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function endpoint() {
    return 'me/study-plans/' + encodeURIComponent(courseSelect.value);
  }

  for (let index = 0; index < 7; index++) {
    const label = node('label');
    const field = node('input');
    field.type = 'checkbox';
    field.name = 'study-day';
    field.value = index;
    const weekday = offsetDate(monday, index).toLocaleDateString(undefined, { weekday: 'long' });
    field.setAttribute('aria-label', weekday);
    label.append(field, weekday.slice(0, 3));
    get('planDays').append(label);
  }

  const minutesSelect = get('planMinutes');
  const minus = get('planMinuteMinus'), plus = get('planMinutePlus');
  function updateMinuteButtons() {
    const value = minutesSelect.valueAsNumber;
    minus.disabled = Number.isFinite(value) && value <= 5;
    plus.disabled = Number.isFinite(value) && value >= 180;
  }
  function adjustMinutes(delta) {
    const value = minutesSelect.valueAsNumber;
    minutesSelect.value = Math.min(180, Math.max(5, (Number.isFinite(value) ? Math.round(value) : 25) + delta));
    updateMinuteButtons();
  }
  minus.addEventListener('click', () => adjustMinutes(-1));
  plus.addEventListener('click', () => adjustMinutes(1));
  minutesSelect.addEventListener('input', updateMinuteButtons);
  updateMinuteButtons();

  function showSettings() {
    const preference = plan?.preferences;
    for (const field of settings.querySelectorAll('input[type="checkbox"]')) {
      field.checked = (preference?.days || defaultDays).includes(Number(field.value));
    }
    minutesSelect.value = preference?.minutes || 25;
    updateMinuteButtons();
    get('planCancel').hidden = false;
    settings.hidden = false;
    get('planSettingsStatus').textContent = '';
    if (!settingsDialog.open) settingsDialog.showModal();
    settings.querySelector('input').focus();
  }

  function action(label, listener) {
    const button = node('button', label, 'btn btn-outline');
    button.type = 'button';
    button.addEventListener('click', listener);
    return button;
  }

  // [CHANGED] Render server statuses and provide lesson-specific action names.
  function lessonAction(label, item, listener) {
    const button = action(label, listener);
    button.setAttribute('aria-label', label + ' — ' + item.title);
    return button;
  }

  function portionLabel(item) {
    if (Number.isInteger(item.offsetMinutes) && item.lessonMinutes > item.minutes) {
      return ' · ' + item.offsetMinutes + '–' + (item.offsetMinutes + item.minutes) +
        ' of ' + item.lessonMinutes + ' min';
    }
    return item.parts > 1 ? ' · Part ' + item.part + ' of ' + item.parts : '';
  }

  function sessionActions(item, area = "week", sessionWeek = week) {
    const actions = node('div', '', 'plan-actions');
    const labels = {learn: 'Start lesson', practice: 'Open exercise', quiz: 'Open quiz', review: 'Open lesson'};
    const label = item.kind === 'learn' && item.status === 'completed' ? 'Open lesson' : labels[item.kind];
    const launch = node('a', label, 'btn btn-primary');
    launch.setAttribute('aria-label', label + ' — ' + item.title);
    launch.href = 'learning.html?course=' + encodeURIComponent(courseSelect.value) +
      '&lessonId=' + encodeURIComponent(item.lessonId);
    if (item.kind !== 'review' && item.status !== 'completed' && !item.carried) {
      const url = new URL(launch.href);
      url.searchParams.set('studyWeek', iso(sessionWeek));
      url.searchParams.set('studySession', item.id);
      launch.href = url.href;
    }
    if (area !== 'week' || item.status !== 'missed' && !(item.kind === 'review' && item.status === 'scheduled')) {
      if (area !== 'next') launch.classList.remove('btn-primary');
      actions.append(launch);
    }
    if (area !== 'review' && item.status !== 'completed' && item.status !== 'missed' &&
        !item.carried && iso(offsetDate(sessionWeek, 6)) >= plan.today) {
      actions.append(lessonAction('Reschedule', item, event => {
        moving = { item, opener: event.currentTarget };
        const field = get('planMoveDate');
        field.min = [iso(sessionWeek), plan.today, item.due || plan.today].sort().at(-1);
        field.max = iso(offsetDate(sessionWeek, 6));
        field.value = item.day < field.min ? field.min : item.day;
        get('planMoveStatus').textContent = '';
        move.showModal();
        field.focus();
      }));
    }
    if (item.status === 'missed' && !item.carried) {
      const carry = lessonAction('Move to next study day', item, event => {
        changeSession(item, { action: 'carry' }, 'Session moved.', event.currentTarget);
      });
      carry.classList.add('btn-primary');
      actions.append(carry);
    }
    return actions;
  }

  function render() {
    const sessions = plan.sessions;
    const currentPending = (currentPlan?.sessions || []).filter(item => item.status !== 'completed' && !item.carried);
    const next = currentPending.find(item => item.status === 'today') ||
      currentPending.find(item => item.status === 'scheduled') || currentPending.find(item => item.status === 'missed');
    const rangeStart = iso(week);
    const rangeEnd = iso(offsetDate(week, 6));
    get('planWeekDates').textContent = asDate(rangeStart).toLocaleDateString(undefined,
      {month: 'short', day: 'numeric'}) + ' – ' + asDate(rangeEnd).toLocaleDateString(undefined,
      {month: 'short', day: 'numeric', year: 'numeric'});
    get('planPrevious').disabled = rangeStart <= plan.firstWeek;
    get('planFollowing').disabled = rangeStart >= plan.lastWeek;
    const counted = sessions.filter(item => !item.carried);
    const completed = counted.filter(item => item.status === 'completed').length;
    get('planProgress').textContent = completed + ' of ' + counted.length + ' sessions complete';
    get('planProgressBar').max = counted.length || 1;
    get('planProgressBar').value = completed;
    const nextSlot = get('planNextDetails');
    const nextActions = get('planNextActions');
    get('planNextLabel').textContent = next?.status === 'today' ? 'Next up · Today' : 'Next up';
    get('planNextHeading').textContent = next ? next.title : 'Plan your next session';
    nextSlot.replaceChildren();
    nextActions.replaceChildren();
    if (next) {
      const chips = node('div', '', 'plan-chips');
      const part = portionLabel(next);
      for (const text of [dateLabel(next.day), next.minutes + ' min', kinds[next.kind] + part]) {
        chips.append(node('span', text, 'plan-chip'));
      }
      nextSlot.append(chips);
      nextActions.append(sessionActions(next, 'next', monday));
    }
    else {
      const messages = {
        course_complete: 'You’ve completed the lessons in this course.',
        no_study_days_left: 'There are no more sessions to schedule this week.',
        past_week: 'There were no saved sessions this week.',
        no_lessons: 'This course has no available lessons yet.'
      };
      nextSlot.append(node('p', messages[currentPlan?.reason] || 'You’ve finished your planned sessions for this week.'));
      if (currentPlan?.nextDate) nextSlot.append(node('p', 'Next available study day: ' + dateLabel(currentPlan.nextDate)));
    }
    const list = get('planSessions');
    list.replaceChildren();
    if (!sessions.length) {
      list.append(node('li', 'No sessions scheduled for this week. Use This week to return to your current plan.', 'plan-empty'));
    }
    let previousDay;
    for (const item of sessions) {
      if (item.day !== previousDay) {
        previousDay = item.day;
        const dayItems = sessions.filter(entry => entry.day === item.day && !entry.carried);
        const planned = dayItems.reduce((sum, entry) => sum + entry.minutes, 0);
        const studied = dayItems.reduce((sum, entry) => sum + (entry.status === 'completed'
          ? entry.minutes : Math.min(entry.minutes, Math.floor((entry.elapsedSeconds || 0) / 60))), 0);
        const heading = node('li', '', 'plan-day-heading');
        const target = plan.preferences?.minutes || planned;
        heading.append(node('strong', dateLabel(item.day)),
          node('span', studied >= target ? 'Daily target complete' :
            studied + ' of ' + target + ' min complete · ' + planned + ' min planned'));
        list.append(heading);
      }
      const row = node('li', '', 'plan-session');
      row.dataset.state = item.status;
      const copy = node('div', '', 'plan-session-copy');
      const detail = portionLabel(item);
      const date = asDate(item.day);
      const time = node('time');
      time.dateTime = item.day;
      time.append(node('strong', date.toLocaleDateString(undefined, {weekday: 'short'})),
        node('small', date.toLocaleDateString(undefined, {month: 'short', day: 'numeric'})),
        node('span', ' · ' + item.minutes + ' min', 'plan-mobile-minutes'));
      copy.append(node('h3', item.kind === 'review' ? 'Review: ' + item.title : item.title),
        node('p', kinds[item.kind] + detail));
      if (item.carried) copy.append(node('p', 'Moved to ' + dateLabel(item.movedTo)));
      const actions = sessionActions(item);
      row.append(time, copy, node('span', item.minutes + ' min', 'plan-time-label'),
        node('span', statusLabels[item.status], 'plan-chip plan-status-' + item.status));
      if (actions.childElementCount) row.append(actions);
      list.append(row);
    }

    const reviewSlot = get('planReview');
    reviewSlot.replaceChildren();
    const review = currentPending.filter(item => item.kind === 'review').sort((a,b) => a.day.localeCompare(b.day))[0];
    if (review) {
      reviewSlot.append(node('h3', review.title));
      if (review.stage) {
        const milestones = node('div', '', 'plan-chips');
        [1, 3, 7].forEach((days, index) => {
          const stage = index + 1;
          const tone = stage < review.stage ? 'completed' : stage === review.stage ? 'today' : 'scheduled';
          const suffix = stage < review.stage ? ' ✓' : stage === review.stage ? ' · due ' +
            asDate(review.day).toLocaleDateString(undefined, {weekday: 'short'}) : '';
          milestones.append(node('span', days + (days === 1 ? ' day' : ' days') + suffix, 'plan-chip plan-status-' + tone));
        });
        reviewSlot.append(milestones);
      }
      const actions = sessionActions(review, 'review', monday);
      reviewSlot.append(node('p', review.prompt, 'plan-prompt'), actions);
      if (review.day <= plan.today) {
        const complete = lessonAction('Mark review complete', review, event => {
          changeSession(review, { action: 'review' }, 'Review completed.', event.currentTarget);
        });
        complete.classList.add('btn-primary');
        actions.append(complete);
      }
      reviewSlot.append(node('p', 'You check your own answer. Marking a review complete is up to you.', 'plan-note'));
    } else {
      reviewSlot.append(node('p', 'Reviews appear here as completed lessons become due for review.', 'plan-empty'));
    }
  }

  // [CHANGED] Browsing weeks is read-only. Save only the current week or a student action.
  async function loadPlan({ announcement = '', focus = false, preserveView = false, direction = 0 } = {}) {
    const requestId = ++loading;
    if (!preserveView) {
      settings.hidden = content.hidden = true;
      status.textContent = 'Loading your study plan…';
    }
    get('planRetry').hidden = true;
    get('planSetup').hidden = true;
    delete status.dataset.state;
    if (preserveView) status.textContent = '';
    const path = endpoint() + '/' + iso(week) + dateQuery();
    try {
      const result = await courseApi.request(path, {
        signedIn: true, method: iso(week) === iso(monday) ? 'PUT' : 'GET'
      });
      if (requestId !== loading) return false;
      plan = result;
      if (iso(week) === iso(monday)) currentPlan = result;
      else {
        const current = await courseApi.request(endpoint() + '/' + iso(monday) + dateQuery(), {signedIn:true});
        if (requestId !== loading) return false;
        currentPlan = current;
      }
      if (announcement) status.dataset.state = 'success';
      status.textContent = [announcement, plan.skippedLessons ?
        plan.skippedLessons + ' lesson(s) could not be scheduled because they have no lesson ID.' : ''].filter(Boolean).join(' ');
      if (plan.preferences) {
        render();
        settings.hidden = true;
        if (settingsDialog.open) settingsDialog.close();
        content.hidden = false;
        if (direction) window.portalPolish?.slide(content, direction);
        if (focus) get('planWeekHeading').focus();
      } else showSettings();
      return true;
    } catch (error) {
      if (requestId !== loading || signIn(error)) return false;
      status.dataset.state = 'error';
      status.textContent = error.message || 'The study plan could not be loaded.';
      get('planRetry').hidden = false;
      if (focus) get('planRetry').focus();
      return false;
    }
  }

  async function changeSession(item, body, announcement, control, inDialog = false) {
    if (saving) return;
    saving = control.disabled = courseSelect.disabled = true; control.setAttribute('aria-busy', 'true');
    const target = inDialog ? get('planMoveStatus') : status;
    target.textContent = ''; delete target.dataset.state;
    const itemDate = asDate(item.day);
    const itemWeek = offsetDate(itemDate, -((itemDate.getDay() + 6) % 7));
    const path = endpoint() + '/' + iso(itemWeek) + '/' + encodeURIComponent(item.id) + dateQuery();
    try {
      const result = await courseApi.request(path, { method: 'PATCH', signedIn: true, body });
      if (inDialog) move.close();
      await loadPlan({ announcement: body.action === 'carry'
        ? 'Session moved to ' + dateLabel(result.day) + '.' : announcement, focus: true, preserveView: true });
    } catch (error) {
      if (!signIn(error)) {
        target.dataset.state = 'error';
        target.textContent = error.message;
      }
    } finally {
      saving = control.disabled = courseSelect.disabled = false; control.removeAttribute('aria-busy');
    }
  }

  settings.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    const days = [...settings.querySelectorAll('input:checked')].map(field => Number(field.value));
    if (!days.length) {
      get('planSettingsStatus').textContent = 'Choose at least one study day.';
      settings.querySelector('input[type="checkbox"]').focus();
      return;
    }
    const submit = settings.querySelector('button[type=submit]');
    saving = submit.disabled = courseSelect.disabled = true; submit.setAttribute('aria-busy', 'true');
    status.textContent = ''; delete status.dataset.state;
    get('planSettingsStatus').textContent = '';
    try {
      await courseApi.request(endpoint() + '/preferences' + dateQuery() + '&week=' + iso(week), {
        method: 'PUT', signedIn: true, body: { days, minutes: Number(get('planMinutes').value) }
      });
      const refreshed = await loadPlan({ announcement: 'Saved: your study schedule was updated.', focus: true, preserveView: true });
      if (!refreshed) get('planSettingsStatus').textContent = 'Settings saved. Refresh the page to reload your plan.';
    } catch (error) {
      if (!signIn(error)) {
        get('planSettingsStatus').textContent = error.message || 'Could not save settings.';
      }
    } finally {
      saving = submit.disabled = courseSelect.disabled = false; submit.removeAttribute('aria-busy');
    }
  });
  get('planMoveForm').addEventListener('submit', event => {
    event.preventDefault();
    changeSession(moving.item, { action: 'reschedule', day: get('planMoveDate').value }, 'Session rescheduled.',
      event.currentTarget.querySelector('button'), true);
  });
  move.addEventListener('close', () => {
    if (moving?.opener.isConnected) moving.opener.focus();
  });
  get('planEdit').addEventListener('click', showSettings);
  get('planCancel').addEventListener('click', () => {
    settings.hidden = true;
    settingsDialog.close();
    if (!plan?.preferences) {
      get('planSetup').hidden = false;
      status.textContent = 'Set your study days and daily minutes to create a plan.';
      get('planSetup').focus();
    } else get('planEdit').focus();
  });
  get('planSetup').addEventListener('click', showSettings);
  settingsDialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!saving) get('planCancel').click();
  });
  get('planMoveCancel').addEventListener('click', () => move.close());
  let pointerStartedOutside = false;
  function outsideMoveDialog(event) {
    const bounds = move.getBoundingClientRect();
    return event.target === move && (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom);
  }
  move.addEventListener('pointerdown', event => { pointerStartedOutside = outsideMoveDialog(event); });
  move.addEventListener('click', event => {
    if (pointerStartedOutside && outsideMoveDialog(event)) move.close();
    pointerStartedOutside = false;
  });
  get('planRetry').addEventListener('click', () => courseSelect.value ? loadPlan({focus: true}) : configure());
  function goTo(day) {
    if (saving) return;
    const direction = Math.sign(day - week);
    week = day;
    loadPlan({ focus: true, direction });
  }
  get('planPrevious').addEventListener('click', () => goTo(offsetDate(week, -7)));
  get('planFollowing').addEventListener('click', () => goTo(offsetDate(week, 7)));
  get('planCurrent').addEventListener('click', () => goTo(asDate(plan.currentWeek)));
  courseSelect.addEventListener('change', () => goTo(monday));
  window.addEventListener('pageshow', event => {
    if (event.persisted && courseSelect.value) loadPlan();
  });

  async function configure() {
    try {
      courseSelect.replaceChildren();
      const courses = (await courseApi.enrollments()).filter(course => course.active);
      if (!courses.length) {
        status.textContent = 'Enroll in a course to create a study plan.';
        get('planBrowse').hidden = false;
        return;
      }
      for (const course of courses) {
        const option = node('option', course.title);
        option.value = course.id;
        courseSelect.append(option);
      }
      get('planCourseField').hidden = false;
      await loadPlan();
    } catch (error) {
      if (signIn(error)) return;
      status.textContent = error.message || 'Your enrollments could not be loaded.';
      get('planRetry').hidden = false;
    }
  }
  configure();
})();
