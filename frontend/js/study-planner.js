(() => {
  const get = (id) => document.getElementById(id);
  const localDate = (date) => [
    date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')
  ].join('-');
  const fromDate = (date) => new Date(date + 'T00:00:00');
  const shiftDay = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const monday = (date) => shiftDay(date, -((date.getDay() + 6) % 7));
  const dateLabel = (date) => fromDate(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const timeLabel = (date, time) => new Date(date + 'T' + time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  let storageKey = 'aotmsStudyPlanner';
  let data = { tasks: [], sessions: [] };
  try {
    const student = sessionStorage.getItem('aotmsStudentName');
    if (student) storageKey += ':' + student;
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (Array.isArray(saved?.tasks) && Array.isArray(saved?.sessions)) data = saved;
  } catch {
    // Planning remains available if prior data cannot be read.
  }

  function upcomingTasks() {
    const priority = { High: 0, Normal: 1, Low: 2 };
    return data.tasks.filter((task) => !task.done).sort((first, second) =>
      first.due.localeCompare(second.due) || priority[first.priority] - priority[second.priority]);
  }

  const dashboardSummary = get('plannerSummary');
  if (dashboardSummary) {
    const next = upcomingTasks()[0];
    dashboardSummary.textContent = next ? `Next deadline: ${next.title} · ${dateLabel(next.due)}` : 'No open deadlines.';
    window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
    return;
  }
  const feedback = get('plannerFeedback');
  let week = monday(new Date());
  const monthPicker = get('plannerMonth');
  const weekPicker = get('plannerWeekSelect');
  let selectedMonth = localDate(new Date()).slice(0, 7);
  const monthNames = Array.from({ length: 12 }, (_, index) =>
    new Date(2020, index, 1).toLocaleDateString(undefined, { month: 'short' }));
  const monthDialog = document.createElement('dialog');
  monthDialog.className = 'planner-dialog planner-month-dialog';
  monthDialog.setAttribute('aria-labelledby', 'plannerMonthTitle');
  monthDialog.innerHTML = `
    <header class="planner-month-header">
      <div><h2 id="plannerMonthTitle">Choose a month</h2><p>Pick a month, then select a week.</p></div>
      <form method="dialog"><button class="btn btn-outline btn-sm" aria-label="Close month picker">×</button></form>
    </header>
    <div class="planner-month-year">
      <button class="btn btn-outline btn-sm" id="plannerPriorYear" type="button" aria-label="Previous year">←</button>
      <label>Year <input id="plannerYear" type="number" min="1001" max="9998" step="1" required></label>
      <button class="btn btn-outline btn-sm" id="plannerNextYear" type="button" aria-label="Next year">→</button>
    </div>
    <div class="planner-month-grid"></div>`;
  document.body.append(monthDialog);
  const yearInput = get('plannerYear');
  const monthButtons = monthNames.map((name, index) => {
    const button = element('button', name, 'planner-month-option');
    button.type = 'button';
    button.addEventListener('click', () => {
      if (!yearInput.reportValidity()) return;
      selectedMonth = `${yearInput.valueAsNumber}-${String(index + 1).padStart(2, '0')}`;
      week = monday(fromDate(selectedMonth + '-01'));
      render();
      monthDialog.close();
    });
    monthDialog.querySelector('.planner-month-grid').append(button);
    return button;
  });

  function highlightMonth() {
    const [year, month] = selectedMonth.split('-').map(Number);
    monthButtons.forEach((button, index) =>
      button.setAttribute('aria-pressed', String(yearInput.valueAsNumber === year && index + 1 === month)));
  }

  yearInput.addEventListener('input', highlightMonth);
  for (const [id, offset] of [['plannerPriorYear', -1], ['plannerNextYear', 1]]) {
    get(id).addEventListener('click', () => {
      const year = yearInput.checkValidity() ? yearInput.valueAsNumber : Number(selectedMonth.slice(0, 4));
      yearInput.value = Math.max(Number(yearInput.min), Math.min(Number(yearInput.max), year + offset));
      highlightMonth();
    });
  }
  monthPicker.addEventListener('click', () => {
    const [year, month] = selectedMonth.split('-').map(Number);
    yearInput.value = year;
    highlightMonth();
    monthDialog.showModal();
    monthButtons[month - 1].focus();
  });

  function renderWeekPicker(start, end) {
    if (!monthPicker) return;
    if (selectedMonth < start.slice(0, 7) || selectedMonth > end.slice(0, 7)) {
      selectedMonth = localDate(shiftDay(week, 3)).slice(0, 7);
    }
    monthPicker.querySelector('span').textContent = fromDate(selectedMonth + '-01')
      .toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    weekPicker.replaceChildren();
    for (let first = monday(fromDate(selectedMonth + '-01'));
      localDate(first).slice(0, 7) <= selectedMonth; first = shiftDay(first, 7)) {
      const value = localDate(first);
      weekPicker.add(new Option(`${dateLabel(value)} – ${dateLabel(localDate(shiftDay(first, 6)))}`, value));
    }
    weekPicker.value = start;
  }

  function save(next, message, status = feedback) {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      status.textContent = 'Could not save your planner. Check that browser storage is available and try again.';
      return false;
    }
    data = next;
    feedback.textContent = message;
    render();
    return true;
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function action(text, label, callback) {
    const button = element('button', text, 'planner-text-button');
    button.type = 'button';
    if (label) button.setAttribute('aria-label', label);
    button.addEventListener('click', callback);
    return button;
  }

  function toggle(collection, item, focusKey) {
    if (save({
      ...data, [collection]: data[collection].map((record) =>
        record.id === item.id ? { ...record, done: !record.done } : record)
    }, item.done ? 'Marked as incomplete.' : 'Marked as complete.')) get(focusKey)?.focus();
  }

  function remove(collection, item) {
    if (!window.confirm(`Delete “${item.title}”?`)) return;
    const next = { ...data, [collection]: data[collection].filter((record) => record.id !== item.id) };
    if (collection === 'tasks') {
      next.sessions = data.sessions.map((session) => session.taskId === item.id ? { ...session, taskId: '' } : session);
    }
    if (save(next, 'Removed from your planner.')) get(collection === 'tasks' ? 'addTask' : 'addSession').focus();
  }

  function render() {
    const today = localDate(new Date());
    const start = localDate(week);
    const end = localDate(shiftDay(week, 6));
    const sessions = data.sessions.filter((session) => session.date >= start && session.date <= end)
      .sort((first, second) => first.time.localeCompare(second.time));
    const currentStart = localDate(monday(new Date()));
    const currentEnd = localDate(shiftDay(fromDate(currentStart), 6));
    const study = data.sessions.filter((session) =>
      session.date >= currentStart && session.date <= currentEnd && ['Study', 'Revision'].includes(session.type));
    const minutes = (blocks) => blocks.reduce((total, block) => total + block.duration, 0);
    const open = upcomingTasks();
    get('openTasks').textContent = open.length;
    get('overdueTasks').textContent = open.filter((task) => task.due < today).length;
    get('weekProgress').textContent = `${minutes(study.filter((block) => block.done))} / ${minutes(study)} min`;
    renderWeekPicker(start, end);
    get('weekLabel').textContent = `${dateLabel(start)} – ${dateLabel(end)}, ${fromDate(end).getFullYear()}`;

    const weekGrid = get('plannerWeek');
    weekGrid.replaceChildren();
    for (let offset = 0; offset < 7; offset++) {
      const date = shiftDay(week, offset);
      const key = localDate(date);
      const heading = date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
      const day = element('section', null, 'planner-day');
      if (key === today) day.dataset.today = '';
      const header = element('div', null, 'planner-day-heading');
      header.append(element('h3', heading));
      header.append(action('+', `Add study block for ${heading}`, () => openSession(null, key)));
      day.append(header);
      const blocks = sessions.filter((session) => session.date === key);
      if (!blocks.length) day.append(element('p', 'No blocks', 'planner-empty-day'));
      for (const session of blocks) {
        const box = element('article', null, 'planner-block');
        if (session.done) box.dataset.done = '';
        const linked = data.tasks.find((task) => task.id === session.taskId);
        box.append(
          element('p', `${timeLabel(session.date, session.time)} · ${session.duration} min`),
          element('h4', session.title),
          element('p', [session.type, linked?.title, session.done ? 'Done' : ''].filter(Boolean).join(' · '))
        );
        const completion = action(session.done ? 'Undo' : 'Complete',
          `${session.done ? 'Mark incomplete' : 'Complete'}: ${session.title}`,
          () => toggle('sessions', session, `block-${session.id}`));
        completion.id = `block-${session.id}`;
        const edit = action('Edit', `Edit block: ${session.title}`, () => openSession(session));
        edit.id = `edit-block-${session.id}`;
        box.append(edit, completion, action('Delete', `Delete block: ${session.title}`, () => remove('sessions', session)));
        day.append(box);
      }
      weekGrid.append(day);
    }

    const tasks = get('plannerTasks');
    tasks.replaceChildren();
    const visibleTasks = [...open, ...data.tasks.filter((record) => record.done)];
    if (!visibleTasks.length) {
      tasks.append(element('p', 'No deadlines yet. Add a task to start planning.', 'planner-empty'));
      return;
    }
    for (const task of visibleTasks) {
      const row = element('article', null, 'planner-task');
      const copy = element('div');
      const trackedMinutes = minutes(data.sessions.filter((session) =>
        session.taskId === task.id && session.done && ['Study', 'Revision'].includes(session.type)));
      copy.append(element('h3', task.title),
        element('p', [task.course, task.type, `Due ${dateLabel(task.due)}`, `${task.priority} priority`].filter(Boolean).join(' · ')),
        element('p', `${trackedMinutes} / ${task.estimate} min studied`));
      const status = task.done ? 'Completed' : task.due < today ? 'Overdue' : task.due === today ? 'Due today' : 'Open';
      copy.append(element('span', status, 'planner-status'));
      row.append(copy);
      tasks.append(row);
      const buttons = element('div', null, 'planner-actions');
      const complete = action(task.done ? 'Undo' : 'Complete', `${task.done ? 'Mark incomplete' : 'Complete'}: ${task.title}`,
        () => toggle('tasks', task, `task-${task.id}`));
      complete.id = `task-${task.id}`;
      const edit = action('Edit', `Edit task: ${task.title}`, () => openTask(task));
      edit.id = `edit-task-${task.id}`;
      buttons.append(edit, complete, action('Delete', `Delete task: ${task.title}`, () => remove('tasks', task)));
      row.append(buttons);
    }
  }

  weekPicker.addEventListener('change', () => { week = fromDate(weekPicker.value); render(); });

  const taskForm = get('taskForm');
  const sessionForm = get('sessionForm');
  function openEditor(form, heading, item, defaults) {
    form.reset();
    form.dataset.record = item?.id || '';
    form.querySelector('h2').textContent = heading;
    form.querySelector('[role="status"]').textContent = '';
    for (const [name, value] of Object.entries(item || defaults)) {
      const field = form.elements.namedItem(name);
      if (field) field.value = value;
    }
    form.closest('dialog').showModal();
  }

  function openTask(task) {
    openEditor(taskForm, task ? 'Edit task' : 'Add task', task, { due: localDate(new Date()), estimate: 30 });
  }

  function openSession(session, date = localDate(week)) {
    const select = sessionForm.elements.namedItem('taskId');
    select.replaceChildren(new Option('No linked task', ''));
    for (const task of data.tasks) select.add(new Option(task.title, task.id));
    openEditor(sessionForm, session ? 'Edit study block' : 'Add study block', session,
      { date, time: '17:00', duration: 30 });
  }

  function submit(form, collection) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const record = Object.fromEntries(new FormData(form));
      const status = form.querySelector('[role="status"]');
      record.title = record.title.trim();
      if (!record.title) {
        status.textContent = 'Enter a name before saving.';
        form.elements.namedItem('title').focus();
        return;
      }
      const prior = data[collection].find((entry) => entry.id === form.dataset.record);
      const previousWeek = week;
      if (collection === 'tasks') {
        record.course = record.course.trim();
        record.estimate = Number(record.estimate);
      } else {
        record.duration = Number(record.duration);
        const [hours, minutes] = record.time.split(':').map(Number);
        if (hours * 60 + minutes + record.duration > 1440) {
          status.textContent = 'Choose a duration that ends by midnight, or split the block across two days.';
          return;
        }
        week = monday(fromDate(record.date));
      }
      record.id = prior?.id || crypto.randomUUID();
      record.done = prior?.done || false;
      const entries = prior ? data[collection].map((entry) => entry.id === prior.id ? record : entry) : [...data[collection], record];
      if (!save({ ...data, [collection]: entries }, collection === 'tasks' ? 'Task saved.' : 'Study block saved.', status)) {
        week = previousWeek;
        return;
      }
      form.closest('dialog').close();
      get(`edit-${collection === 'tasks' ? 'task' : 'block'}-${record.id}`)?.focus();
    });
  }

  submit(taskForm, 'tasks');
  submit(sessionForm, 'sessions');
  document.querySelectorAll('[data-cancel]').forEach((button) =>
    button.addEventListener('click', () => button.closest('dialog').close()));
  get('addTask').addEventListener('click', () => openTask());
  get('addSession').addEventListener('click', () => {
    const now = new Date();
    const date = localDate(monday(now)) === localDate(week) ? localDate(now) : localDate(week);
    openSession(null, date);
  });
  get('previousWeek').addEventListener('click', () => { week = shiftDay(week, -7); render(); });
  get('nextWeek').addEventListener('click', () => { week = shiftDay(week, 7); render(); });
  get('currentWeek').addEventListener('click', () => {
    const today = new Date();
    selectedMonth = localDate(today).slice(0, 7);
    week = monday(today);
    render();
  });
  render();
})();
