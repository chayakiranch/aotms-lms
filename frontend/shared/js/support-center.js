(() => {
  const root = document.querySelector('#supportWorkspace');
  if (!root) return;
  const admin = document.body.dataset.supportRole === 'admin';
  // A preview has no student-owned tickets and cannot submit support requests.
  if (!admin && (new URLSearchParams(location.search).get('portalPreview') === '1' ||
      new URLSearchParams(location.search).get('adminPreview') === '1')) {
    const raise = document.querySelector('#newTicket');
    if (raise) { raise.disabled = true; raise.hidden = true; }
    const refresh = document.querySelector('#refreshTickets');
    if (refresh) { refresh.disabled = true; refresh.hidden = true; }
    const notice = document.createElement('p');
    notice.className = 'support-feedback';
    notice.textContent = 'Support tickets are available when signed in as a student.';
    root.replaceChildren(notice);
    return;
  }
  const categories = {account:'Account', payments:'Payments', courses:'Courses', certificates:'Certificates', technical:'Technical issues', other:'Other'};
  const statuses = {open:'Open', in_progress:'In progress', waiting:'Waiting for student', resolved:'Resolved', closed:'Closed'};
  const priorities = {low:'Low', normal:'Normal', high:'High'};
  // FIX: SUPPORT-DASHBOARD — open the same queue used by the dashboard counts.
  const queues = {'new':'New tickets', 'needs-reply':'Needs admin reply', high:'High priority', unresolved:'Unresolved'};
  const query = new URLSearchParams(location.search);
  const node = (tag, text = '', cls = '') => {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const button = (text, action, cls = '') => {
    const el = node('button', text, cls);
    el.type = 'button'; el.addEventListener('click', action); return el;
  };
  const select = (values, all = '') => {
    const el = node('select');
    if (all) el.add(new Option(all, ''));
    for (const [key, label] of Object.entries(values)) el.add(new Option(label, key));
    return el;
  };
  const field = (label, control) => {
    const wrap = node('label', '', 'support-field');
    wrap.append(node('span', label), control); return wrap;
  };
  const date = value => value ? new Date(value).toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'}) : '';
  async function session() {
    const context = window.studentPortalContext ? await window.studentPortalContext : null;
    if (context?.preview || context?.redirecting) throw new Error('Support actions are unavailable in student preview.');
    const client = await window.studentAuthClient;
    const data = client && (await client.auth.getSession()).data;
    if (!data?.session) throw new Error('Please sign in to use support.');
    return data.session;
  }
  async function api(path, method = 'GET', body) {
    const auth = await session();
    const response = await fetch('/api/v1/support/' + path, {
      method, cache:'no-store', headers:{Authorization:'Bearer ' + auth.access_token,
        ...(body !== undefined ? {'Content-Type':'application/json'} : {})},
      body: body === undefined ? undefined : JSON.stringify(body), signal:AbortSignal.timeout(30000)
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(typeof result.detail === 'string' ? result.detail : 'The support request could not be completed.');
    }
    return response.status === 204 ? null : response.json();
  }
  const layout = node('div', '', 'support-layout');
  const inbox = node('section', '', 'support-inbox');
  inbox.id = 'supportInbox';
  const detail = node('section', '', 'support-detail');
  detail.setAttribute('aria-label', 'Ticket conversation');
  const filters = node('form', '', 'support-filters');
  const search = node('input'); search.type = 'search'; search.placeholder = 'Search tickets'; search.maxLength = 160;
  const status = select(statuses, 'All statuses');
  const category = select(categories, 'All categories');
  filters.append(field('Search', search), field('Status', status), field('Category', category));
  const priority = select(priorities, 'All priorities');
  const queue = select(queues, 'All tickets');
  if (admin && Object.hasOwn(queues, query.get('queue'))) queue.value = query.get('queue');
  function syncQueueUrl() {
    if (!admin) return;
    const url = new URL(location.href);
    if (queue.value) url.searchParams.set('queue', queue.value);
    else url.searchParams.delete('queue');
    history.replaceState(null, '', url);
  }
  const assigned = node('input'); assigned.type = 'checkbox';
  if (admin) filters.prepend(field('Queue', queue));
  if (admin) filters.append(field('Priority', priority), field('Assigned to me', assigned));
  const list = node('div', '', 'support-ticket-list');
  const feedback = node('p', '', 'support-feedback'); feedback.setAttribute('role','status');
  const resetFilters = button('Clear filters', () => {
    clearTimeout(timer);
    search.value = status.value = category.value = priority.value = queue.value = '';
    assigned.checked = false;
    syncQueueUrl();
    load();
  }, 'support-clear-filters');
  resetFilters.hidden = true;
  const more = button('Load more', () => load(true), 'btn btn-outline support-more');
  more.hidden = true;
  inbox.append(node('h2', admin ? 'Ticket inbox' : 'My tickets'), filters, resetFilters, feedback, list, more);
  layout.append(inbox, detail); root.append(layout);
  let offset = 0, generation = 0, selected = null, detailGeneration = 0, timer, conversation;
  const queryId = query.get('ticket');
  function emptyDetail() {
    detail.dataset.empty = 'true';
    const empty = node('div', '', 'support-empty-conversation');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M4 5h16v12H9l-5 4z M8 10h8 M8 13h5');
    icon.append(path);
    empty.append(icon, node('h2', 'Select a ticket'), node('p', 'Choose a ticket to see its conversation and updates.'));
    detail.replaceChildren(empty);
  }
  emptyDetail();
  function badge(value) {
    const tag = node('span', statuses[value] || value, 'support-badge');
    tag.dataset.status = value; return tag;
  }
  async function load(append = false, quiet = false) {
    const current = ++generation;
    const start = append ? offset : 0;
    const filtered = Boolean(search.value.trim() || status.value || category.value || (admin && (queue.value || priority.value || assigned.checked)));
    resetFilters.hidden = !filtered;
    if (!append && !quiet) { offset = 0; list.replaceChildren(); }
    if (!quiet) { feedback.textContent = 'Loading tickets…'; more.hidden = true; }
    const params = new URLSearchParams({offset:String(start), search:search.value.trim()});
    if (status.value) params.set('status', status.value);
    if (category.value) params.set('category', category.value);
    if (admin && priority.value) params.set('priority', priority.value);
    if (admin && queue.value) params.set('queue', queue.value);
    if (admin && assigned.checked) params.set('assigned','true');
    try {
      const data = await api('tickets?' + params);
      if (current !== generation) return;
      if (!append) list.replaceChildren();
      feedback.textContent = !append && !data.tickets.length
        ? (filtered ? 'No tickets match your filters.' : 'No tickets yet.') : '';
      for (const ticket of data.tickets) {
        const item = button('', () => choose(ticket.id), 'support-ticket');
        item.dataset.id = ticket.id;
        item.setAttribute('aria-pressed', String(selected === ticket.id));
        const top = node('span', '', 'support-ticket-top');
        top.append(node('small', '#' + ticket.id), badge(ticket.status));
        item.append(top, node('strong', ticket.subject),
          node('small', [categories[ticket.category], admin ? ticket.studentEmail : '', date(ticket.updatedAt)].filter(Boolean).join(' · ')));
        if (admin) item.append(node('small', 'Priority · ' + priorities[ticket.priority]));
        list.append(item);
      }
      offset = start + data.tickets.length; more.hidden = !data.hasMore;
    } catch (error) { if (current === generation) feedback.textContent = error.message; }
  }
  filters.addEventListener('submit', event => { event.preventDefault(); load(); });
  filters.addEventListener('change', event => {
    if (admin && event.target === queue) { status.value = ''; syncQueueUrl(); }
    if (admin && event.target === status && ['resolved','closed'].includes(status.value)) {
      queue.value = ''; syncQueueUrl();
    }
    if (event.target !== search) load();
  });
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => load(), 250); });
  async function download(ticketId, attachment) {
    const auth = await session();
    const response = await fetch('/api/v1/support/tickets/' + ticketId + '/attachments/' + attachment.id,
      {headers:{Authorization:'Bearer ' + auth.access_token}, cache:'no-store'});
    if (!response.ok) throw new Error('Screenshot could not be downloaded.');
    const url = URL.createObjectURL(await response.blob());
    const link = node('a'); link.href = url; link.download = attachment.filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function messageFields(form) {
    const body = node('textarea'); body.required = true; body.maxLength = 5000; body.rows = 5;
    body.placeholder = 'Describe the issue and what you have tried.';
    const files = node('input'); files.type = 'file'; files.multiple = true; files.accept = 'image/png,image/jpeg,image/webp';
    const upload = node('div', '', 'support-upload');
    const zone = node('div', '', 'support-upload-zone');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('class', 'support-upload-icon');
    const iconPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    iconPath.setAttribute('d', 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15.5 8.5h.01');
    icon.append(iconPath);
    const copy = node('div', '', 'support-upload-copy');
    copy.append(node('span', 'Screenshots (optional)', 'support-upload-label'),
      node('small', 'Drop images here or choose files', 'support-upload-hint'));
    const picker = node('label', '', 'support-upload-picker');
    picker.append(files, node('span', 'Choose images'));
    zone.append(icon, copy, picker);
    const selected = node('div', '', 'support-upload-files');
    selected.setAttribute('aria-live', 'polite');
    const hint = node('small', 'PNG, JPEG or WebP · Up to 3 images · 2 MB each. Avoid sharing passwords or payment details.', 'support-upload-hint');
    const error = node('small', '', 'support-upload-error');
    error.setAttribute('role', 'status');
    const validFiles = list => list.length <= 3 && list.every(f =>
      f.size <= 2*1024*1024 && ['image/png','image/jpeg','image/webp'].includes(f.type));
    function showFiles() {
      selected.replaceChildren();
      for (const [index, file] of [...files.files].entries()) {
        const row = node('div', '', 'support-upload-file');
        const remove = button('Remove', () => {
          const remaining = new DataTransfer();
          [...files.files].filter((_, i) => i !== index).forEach(f => remaining.items.add(f));
          files.files = remaining.files;
          showFiles();
        }, 'support-upload-remove');
        remove.setAttribute('aria-label', 'Remove ' + file.name);
        row.append(node('span', file.name), remove);
        selected.append(row);
      }
    }
    function validateSelection() {
      if (!validFiles([...files.files])) {
        files.value = '';
        error.textContent = 'Choose up to 3 PNG, JPEG or WebP images, 2 MB each.';
      } else error.textContent = '';
      showFiles();
    }
    files.addEventListener('change', validateSelection);
    zone.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      zone.classList.add('is-dragging');
    });
    zone.addEventListener('dragleave', event => {
      if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-dragging');
    });
    zone.addEventListener('drop', event => {
      zone.classList.remove('is-dragging');
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      files.files = event.dataTransfer.files;
      validateSelection();
    });
    form.addEventListener('reset', () => queueMicrotask(() => {
      error.textContent = '';
      showFiles();
    }));
    upload.append(zone, hint, error, selected);
    form.append(field('Message', body), upload);
    async function read() {
      const selectedFiles = [...files.files];
      if (!validFiles(selectedFiles))
        throw new Error('Choose up to 3 PNG, JPEG or WebP images, 2 MB each.');
      const attachments = await Promise.all(selectedFiles.map(f => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({filename:f.name, contentType:f.type, data:String(reader.result).split(',')[1]});
        reader.onerror = () => reject(new Error('Could not read the screenshot.'));
        reader.readAsDataURL(f);
      })));
      return {body:body.value.trim(), attachments};
    }
    return {body, read};
  }
  function renderMessages(messages, id, actionStatus) {
    const thread = node('div', '', 'support-thread');
    thread.append(node('h3', 'Conversation'));
    for (const message of messages) {
      const card = node('article', '', 'support-message');
      card.dataset.admin = String(message.fromAdmin);
      card.append(node('strong', message.fromAdmin ? 'Administrator' : 'Student'), node('small', date(message.createdAt)),
        node('p', message.body));
      for (const image of message.attachments) {
        const dl = button('Download ' + image.filename, async () => {
          try { await download(id, image); } catch (error) { actionStatus.textContent = error.message; }
        });
        card.append(dl);
      }
      thread.append(card);
    }
    return thread;
  }
  function conversationDirty() {
    const reply = detail.querySelector('.support-reply');
    const controls = detail.querySelector('.support-admin-controls');
    return Boolean(reply?.querySelector('textarea')?.value || reply?.querySelector('input[type=file]')?.files.length ||
      (controls && controls.dataset.initial !== JSON.stringify([...controls.querySelectorAll('select')].map(el => el.value))));
  }
  async function choose(id) {
    if (Number(id) === selected) return;
    if (conversationDirty() && !await window.UnsavedChanges.confirm({
      message:'Switching tickets will discard your unsaved reply or ticket updates.', confirmLabel:'Discard and switch'
    })) return;
    await open(id);
  }
  async function open(id, {scroll = true} = {}) {
    const current = ++detailGeneration;
    selected = Number(id);
    conversation = null;
    delete detail.dataset.empty;
    for (const item of list.querySelectorAll('[data-id]')) item.setAttribute('aria-pressed', String(Number(item.dataset.id) === selected));
    detail.replaceChildren(node('p', 'Loading conversation…', 'support-muted'));
    const url = new URL(location.href); url.searchParams.set('ticket', id); history.replaceState(null, '', url);
    try {
      const data = await api('tickets/' + id);
      if (current !== detailGeneration) return;
      const ticket = data.ticket;
      api('tickets/' + id + '/read', 'POST').catch(() => {});
      const heading = node('header', '', 'support-detail-head');
      const back = button('Back to tickets', () => {
        inbox.scrollIntoView({block:'start', behavior:'smooth'});
        search.focus({preventScroll:true});
      }, 'support-back');
      heading.append(back);
      const titleRow = node('div', '', 'support-detail-title');
      titleRow.append(node('h2', ticket.subject), badge(ticket.status));
      heading.append(titleRow);
      const metadata = node('dl', '', 'support-detail-meta');
      const addDetail = (label, value) => {
        if (!value) return;
        const row = node('div', '', 'support-meta-row');
        row.append(node('dt', label), node('dd', value));
        metadata.append(row);
      };
      addDetail('Category', categories[ticket.category]);
      if (admin) addDetail('Student', ticket.studentEmail);
      addDetail('Updated', date(ticket.updatedAt));
      heading.append(metadata);
      detail.replaceChildren(heading);
      const actionStatus = node('p', '', 'support-feedback'); actionStatus.setAttribute('role','status');
      if (admin) {
        const controls = node('form', '', 'support-admin-controls');
        const state = select(statuses); state.value = ticket.status;
        const prio = select(priorities); prio.value = ticket.priority;
        const assignment = select({keep:ticket.assignedTo ? 'Assigned' : 'Unassigned', me:'Assign to me', unassigned:'Unassign'});
        controls.append(field('Status', state), field('Priority', prio), field('Assignment', assignment));
        const save = node('button', 'Save updates', 'primary'); save.type = 'submit'; controls.append(save);
        controls.addEventListener('submit', async event => {
          event.preventDefault(); if (save.disabled) return; save.disabled = true;
          try {
            await api('tickets/' + id, 'PATCH', {status:state.value, priority:prio.value, ...(assignment.value !== 'keep' ? {assignment:assignment.value} : {})});
            await open(id); load();
          } catch (error) { actionStatus.textContent = error.message; } finally { save.disabled = false; }
        });
        detail.append(controls);
      }
      const thread = renderMessages(data.messages, id, actionStatus);
      detail.append(thread);
      if (!admin && ticket.status === 'resolved') {
        const panel = node('div', '', 'support-reopen-panel');
        const copy = node('div', '', 'support-reopen-copy');
        copy.append(node('strong', 'Need more help?'),
          node('p', 'Reopen this ticket if your issue is still unresolved.'));
        const notice = node('small', '', 'support-reopen-notice');
        notice.setAttribute('role', 'status');
        const reopen = button('Reopen ticket', async () => {
          if (conversationDirty() && !await window.UnsavedChanges.confirm({
            message:'Reopening will discard your unsent reply.', confirmLabel:'Reopen without reply'
          })) return;
          reopen.disabled = true;
          try { await api('tickets/' + id + '/reopen', 'POST'); await open(id); load(); }
          catch (error) { notice.textContent = error.message; }
          finally { reopen.disabled = false; }
        }, 'btn btn-outline support-reopen-button');
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M4 11a8 8 0 1 1 2 6 M4 5v6h6');
        icon.append(path);
        reopen.prepend(icon);
        panel.append(copy, reopen, notice);
        detail.append(panel);
      }
      if (ticket.status !== 'closed') {
        const form = node('form', '', 'support-reply');
        form.append(node('h3', 'Reply'));
        const fields = messageFields(form);
        fields.body.placeholder = 'Write your reply…';
        const send = node('button', 'Send reply', 'primary'); send.type = 'submit';
        form.append(send);
        form.addEventListener('submit', async event => {
          event.preventDefault(); if (send.disabled) return; send.disabled = true;
          try { await api('tickets/' + id + '/messages', 'POST', await fields.read()); await open(id); load(); }
          catch (error) { actionStatus.textContent = error.message; } finally { send.disabled = false; }
        });
        detail.append(form);
      } else detail.append(node('p', 'This ticket is closed. Raise a new ticket if you need further help.', 'support-muted'));
      detail.append(actionStatus);
      conversation = {id:Number(id), data, thread, actionStatus};
      const controls = detail.querySelector('.support-admin-controls');
      if (controls) controls.dataset.initial = JSON.stringify([...controls.querySelectorAll('select')].map(el => el.value));
      if (scroll && detail.getBoundingClientRect().top > inbox.getBoundingClientRect().top + 1) {
        detail.scrollIntoView({block:'start', behavior:'smooth'});
      }
    } catch (error) { if (current === detailGeneration) detail.replaceChildren(node('p', error.message, 'support-feedback')); }
  }

  let syncing = false;
  async function syncSelected() {
    const active = conversation;
    if (!active || syncing) return;
    syncing = true;
    try {
      const data = await api('tickets/' + active.id);
      if (conversation !== active || JSON.stringify(data) === JSON.stringify(active.data)) return;
      const reply = detail.querySelector('.support-reply');
      const controls = detail.querySelector('.support-admin-controls');
      const editing = conversationDirty() || detail.contains(document.activeElement);
      if (!editing) { await open(active.id, {scroll:false}); return; }
      const thread = renderMessages(data.messages, active.id, active.actionStatus);
      active.thread.replaceWith(thread); active.thread = thread;
      const currentBadge = detail.querySelector('.support-detail-head .support-badge');
      if (currentBadge && data.ticket.status !== active.data.ticket.status) currentBadge.replaceWith(badge(data.ticket.status));
      const send = reply?.querySelector('button[type=submit]');
      if (send) send.disabled = data.ticket.status === 'closed';
      active.actionStatus.textContent = data.ticket.status === 'closed'
        ? 'This ticket was closed. Copy your draft into a new ticket if you need further help.'
        : 'This conversation was updated. Your draft has been kept.';
      active.data = data;
      api('tickets/' + active.id + '/read', 'POST').catch(() => {});
    } catch { /* Keep the current conversation and any draft during a connection failure. */ }
    finally { syncing = false; }
  }
  const newButton = document.querySelector('#newTicket');
  let newDialog;
  if (newButton) {
    const dialog = node('dialog', '', 'support-dialog');
    newDialog = dialog;
    const form = node('form');
    const title = node('h2', 'Raise a support ticket'); title.id = 'newTicketTitle';
    dialog.setAttribute('aria-labelledby', title.id);
    const subject = node('input'); subject.required = true; subject.maxLength = 160;
    subject.placeholder = 'Briefly describe the issue';
    const cat = select(categories); const prio = select(priorities); prio.value = 'normal';
    const dialogHead = node('header', '', 'support-dialog-head');
    const dialogCopy = node('div');
    dialogCopy.append(title, node('p', 'Your ticket is private to you and administrators.', 'support-muted'));
    const close = button('×', discardDialog, 'support-dialog-close');
    close.setAttribute('aria-label', 'Close ticket form');
    dialogHead.append(dialogCopy, close);
    const options = node('div', '', 'support-dialog-row');
    options.append(field('Category', cat), field('Priority', prio));
    form.append(dialogHead, field('Subject', subject), options);
    const fields = messageFields(form);
    const notice = node('p', '', 'support-feedback'); notice.setAttribute('role','status');
    const actions = node('div', '', 'support-actions');
    const submit = node('button', 'Submit ticket', 'primary'); submit.type = 'submit';
    async function discardDialog() {
      const dirty = Boolean(subject.value || fields.body.value || form.querySelector('input[type=file]').files.length ||
        cat.selectedIndex !== 0 || prio.value !== 'normal');
      if (dirty && !await window.UnsavedChanges.confirm({message:'Your new ticket has not been submitted.', confirmLabel:'Discard ticket'})) return;
      dialog.close(); form.reset(); prio.value = 'normal';
    }
    actions.append(button('Cancel', discardDialog), submit);
    form.append(notice, actions); dialog.append(form); document.body.append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); discardDialog(); });
    newButton.addEventListener('click', () => { notice.textContent = ''; dialog.showModal(); subject.focus(); });
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (submit.disabled) return; submit.disabled = true; notice.textContent = 'Submitting…';
      try {
        const result = await api('tickets', 'POST', {subject:subject.value.trim(), category:cat.value, priority:prio.value, ...await fields.read()});
        dialog.close(); form.reset(); prio.value = 'normal';
        status.value = category.value = search.value = ''; load(); open(result.id);
      } catch (error) { notice.textContent = error.message; } finally { submit.disabled = false; }
    });
  }
  window.UnsavedChanges?.register(() => conversationDirty() || Boolean(newDialog?.open && (
    newDialog.querySelector('input:not([type=file])')?.value || newDialog.querySelector('textarea')?.value ||
    newDialog.querySelector('input[type=file]')?.files.length || newDialog.querySelector('select')?.selectedIndex !== 0 ||
    newDialog.querySelectorAll('select')[1]?.value !== 'normal'
  )));
  document.querySelector('#refreshTickets')?.addEventListener('click', () => { load(); syncSelected(); });
  setInterval(() => {
    if (document.hidden) return;
    if (offset <= 30 && !filters.contains(document.activeElement) && !list.contains(document.activeElement)) load(false, true);
    syncSelected();
  }, 30000);
  load();
  if (queryId && /^\d+$/.test(queryId)) open(queryId);
})();
