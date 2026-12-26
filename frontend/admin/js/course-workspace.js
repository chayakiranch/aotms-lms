(() => {
  const el = (tag, text = '', className = '') => {
    const item = document.createElement(tag);
    if (text) item.textContent = text;
    if (className) item.className = className;
    return item;
  };
  const button = (text, fn, className = '') => {
    const item = el('button', text, className);
    item.type = 'button';
    item.addEventListener('click', async event => { if (item.getAttribute('aria-busy') === 'true') return; const result = fn(event); if (!result || typeof result.then !== 'function') return; item.setAttribute('aria-busy', 'true'); try { await result; } finally { item.removeAttribute('aria-busy'); } });
    return item;
  };
  const iconButton = (symbol, label, fn, disabled = false) => {
    const icons = { '×':'x', '↑':'arrow-up', '↓':'arrow-down', '✎':'pencil', '▷':'play' };
    const item = button('', fn, 'workspace-icon');
    if (window.PortalNavigation?.icon && icons[symbol]) item.append(window.PortalNavigation.icon(icons[symbol]));
    else item.textContent = symbol;
    item.title = label;
    item.setAttribute('aria-label', label);
    item.disabled = disabled;
    return item;
  };
  const field = (label, value = '', options = {}) => {
    const wrap = el('label', label, 'workspace-field');
    const input = el(options.multiline ? 'textarea' : options.options ? 'select' : 'input');
    if (options.options) {
      options.options.forEach(([key, title]) => {
        const option = el('option', title);
        option.value = key;
        input.append(option);
      });
    } else if (!options.multiline) {
      input.type = options.type || 'text';
    }
    if (options.max) input.maxLength = options.max;
    if (options.min !== undefined) input.min = options.min;
    if (options.maxNumber !== undefined) input.max = options.maxNumber;
    if (options.required) input.required = true;
    if (options.placeholder) input.placeholder = options.placeholder;
    input.value = value ?? '';
    wrap.append(input);
    if (options.help) wrap.append(el('small', options.help));
    return { wrap, input };
  };
  const check = (label, value) => {
    const wrap = el('label', '', 'workspace-check');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = Boolean(value);
    wrap.append(input, el('span', label));
    return { wrap, input };
  };
  const uid = () => crypto.randomUUID();
  const safeUrl = (value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  };
  const types = [
    ['video', 'Video lecture'], ['article', 'Reading'], ['pdf', 'Document'],
    ['code', 'Coding exercise'], ['quiz', 'Practice quiz'], ['exam', 'Final exam']
  ];
  const typeName = (type) => types.find(([key]) => key === type)?.[1] || 'Lesson';
  function dialog(title, build, submit, submitText = 'Save') {
    const modal = el('dialog', '', 'workspace-dialog');
    const form = el('form');
    const header = el('div', '', 'workspace-dialog-heading');
    header.append(el('h2', title), button('×', () => modal.close(), 'workspace-icon'));
    const content = el('div', '', 'workspace-dialog-body');
    const feedback = el('p', '', 'workspace-feedback');
    feedback.setAttribute('role', 'status');
    const actions = el('div', '', 'workspace-actions');
    const save = el('button', submitText, 'primary');
    save.type = 'submit';
    actions.append(button('Cancel', () => modal.close()), save);
    form.append(header, content, feedback, actions);
    modal.append(form);
    document.getElementById('main').append(modal);
    const state = build(content, feedback);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      save.disabled = true;
      save.setAttribute('aria-busy', 'true');
      try {
        await submit(state);
        modal.close();
      } catch (error) {
        feedback.textContent = error.message;
        feedback.dataset.state = 'error';
      } finally { save.disabled = false; save.removeAttribute('aria-busy'); }
    });
    modal.addEventListener('close', () => modal.remove(), { once: true });
    modal.showModal();
    return modal;
  }
  async function mount({ panel, tab, id, course, draft, request, save, markDirty, readOnly }) {
    const working = structuredClone(draft);
    const mediaUploadPath = (path, name) => path + '?' + new URLSearchParams({ course: id, name });
    working.curriculum = Array.isArray(working.curriculum) ? working.curriculum : [];
    let changed = false;
    let cleanWorking;
    const feedback = el('p', '', 'workspace-feedback');
    feedback.setAttribute('role', 'status');
    const actions = el('div', '', 'workspace-actions workspace-save');
    const changedLabel = el('span', 'All changes saved', 'workspace-change-label');
    const discard = button('Discard', async () => {
      if (changed && await window.UnsavedChanges.confirm({
        title: 'Discard changes?', message: 'Your unsaved changes to this tab will be lost.', confirmLabel: 'Discard changes'
      })) {
        changed = false;
        window.UnsavedChanges.allowNavigation();
        location.reload();
      }
    });
    const saveButton = button(tab === 'pricing' ? 'Save prices' : 'Save changes', async () => {
      if (!changed || readOnly) return;
      saveButton.disabled = true;
      feedback.textContent = '';
      saveButton.setAttribute('aria-busy', 'true');
      try {
        const patch = tab === 'pricing'
          ? {
              access: working.access,
              price: working.price,
              compareAtPrice: working.compareAtPrice || null,
              enrollment: working.enrollment || 'open',
              accessPeriod: working.accessPeriod || 'lifetime',
              accessDays: working.accessPeriod === 'limited' ? Number(working.accessDays) : null
            }
          : tab === 'curriculum'
            ? {
                curriculum: working.curriculum,
                questionBank: working.questionBank,
                completion: working.completion || { quizzes: true, exam: true, certificate: false },
                primaryPreviewId: working.primaryPreviewId || null,
                previewOrder: Array.isArray(working.previewOrder) ? working.previewOrder : []
              }
            : tab === 'questions' ? { curriculum: working.curriculum, questionBank: working.questionBank }
            : {};
        await save(patch);
        cleanWorking = JSON.stringify(working);
        changed = false;
        saveButton.disabled = true;
        discard.disabled = true;
        changedLabel.textContent = 'All changes saved';
        feedback.textContent = tab === 'pricing' ? 'Prices saved.' : 'Changes saved.';
        feedback.dataset.state = 'ready';
      } catch (error) {
        feedback.textContent = error.message;
        feedback.dataset.state = 'error';
        saveButton.disabled = false;
      } finally { saveButton.removeAttribute('aria-busy'); }
    }, 'primary');
    function dirty() {
      if (readOnly) return;
      changed = cleanWorking !== undefined && JSON.stringify(working) !== cleanWorking;
      markDirty(changed);
      changedLabel.textContent = changed ? 'Unsaved changes' : 'All changes saved';
      discard.disabled = !changed;
      saveButton.disabled = !changed;
    }
    discard.disabled = saveButton.disabled = true;
    actions.append(changedLabel, discard, saveButton);
    const mutate = (fn) => (...args) => { if (!readOnly) { fn(...args); dirty(); } };
    const heading = (title, help) => {
      const section = el('div', '', 'workspace-heading');
      section.append(el('h2', title), el('p', help, 'section-help'));
      return section;
    };
    const empty = (text) => el('p', text, 'workspace-empty');
    const toolbar = (...items) => {
      const line = el('div', '', 'workspace-toolbar');
      line.append(...items);
      return line;
    };
    const move = (list, index, delta) => {
      const next = index + delta;
      if (next < 0 || next >= list.length) return;
      [list[index], list[next]] = [list[next], list[index]];
    };
    const moveControls = (list, index, redraw, label) => {
      const controls = el('div', '', 'workspace-controls');
      controls.append(
        iconButton('↑', 'Move ' + label + ' up', mutate(() => { move(list, index, -1); redraw(); }), readOnly || index === 0),
        iconButton('↓', 'Move ' + label + ' down', mutate(() => { move(list, index, 1); redraw(); }), readOnly || index === list.length - 1)
      );
      return controls;
    };
    function ensureBank() {
      working.questionBank = Array.isArray(working.questionBank) ? working.questionBank : [];
      for (const section of working.curriculum) {
        for (const lesson of section.lessons || []) {
          if (lesson.type === 'exam' && lesson.assessment?.bankMode === 'course') continue;
          for (const question of lesson.assessment?.questions || []) {
            let match = working.questionBank.find((item) => item.id === question.id) ||
              working.questionBank.find((item) => item.text === question.text &&
                JSON.stringify(item.choices) === JSON.stringify(question.choices) && item.correct === question.correct);
            if (!match) {
              match = { ...question, id: question.id || uid(), kind: question.choices?.length === 2 &&
                question.choices.join('/').toLowerCase() === 'true/false' ? 'true-false' : 'single' };
              working.questionBank.push(match);
            }
            question.id = match.id;
          }
        }
      }
    }
    function syncBank() {
      for (const section of working.curriculum) {
        for (const lesson of section.lessons || []) {
          if (lesson.type === 'exam' && lesson.assessment?.bankMode === 'course') {
            lesson.assessment.questions = working.questionBank.map(({ id, text, choices, correct, explanation }) =>
              ({ id, text, choices, correct, explanation: explanation || '' }));
            continue;
          }
          if (!lesson.assessment?.questions) continue;
          lesson.assessment.questions = lesson.assessment.questions.map((question) => {
            const source = working.questionBank.find((item) => item.id === question.id);
            if (!source) return question;
            const { id: key, text, choices, correct, explanation } = source;
            return { id: key, text, choices, correct, explanation: explanation || '' };
          });
        }
      }
    }
    const usage = (questionId) => working.curriculum.reduce((count, section) => count +
      (section.lessons || []).filter((lesson) => lesson.assessment?.bankMode !== 'course' &&
        (lesson.assessment?.questions || []).some((q) => q.id === questionId)).length, 0);
    ensureBank();
    function pricing() {
      panel.append(heading(
        'Pricing & Access',
        'Set Free or Paid access, INR selling price, compare-at price, enrollment availability, and access duration.'
      ));
      const inrFormat = new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0
      });

      const accessRow = el('div', '', 'form-grid');
      const accessSel = field('Course access', working.access === 'paid' ? 'paid' : 'free', {
        options: [['free', 'Free course'], ['paid', 'Paid course (INR)']]
      });
      const enrollSel = field('Enrollment availability', ['closed', 'coming-soon'].includes(working.enrollment) ? working.enrollment : 'open', {
        options: [['open', 'Open for enrollment'], ['closed', 'Closed'], ['coming-soon', 'Coming soon']]
      });
      const periodSel = field('Access duration', working.accessPeriod === 'limited' ? 'limited' : 'lifetime', {
        options: [['lifetime', 'Lifetime access'], ['limited', 'Limited days']]
      });
      const daysInput = field('Days of access', working.accessDays ? String(working.accessDays) : '', {
        type: 'number', min: 1, maxNumber: 3650, placeholder: 'e.g. 180'
      });
      daysInput.wrap.hidden = periodSel.input.value !== 'limited';
      [accessSel.input, enrollSel.input, periodSel.input, daysInput.input].forEach((inp) => { inp.disabled = readOnly; });
      accessRow.append(accessSel.wrap, enrollSel.wrap, periodSel.wrap, daysInput.wrap);
      panel.append(accessRow);

      const tableWrap = el('div', '', 'pricing-table-wrap');
      const table = el('table', '', 'pricing-table');
      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      for (const label of ['Currency', 'Selling price', 'Compare at', 'Shows as']) {
        const th = el('th', label);
        th.scope = 'col';
        if (label === 'Shows as') th.className = 'pricing-shows-col';
        headRow.append(th);
      }
      thead.append(headRow);

      const tbody = document.createElement('tbody');
      const row = document.createElement('tr');

      const currencyCell = document.createElement('td');
      const currencyWrap = el('div', '', 'pricing-currency');
      currencyWrap.append(el('strong', 'INR'), el('span', 'default', 'pricing-default-badge'));
      currencyCell.append(currencyWrap);

      const priceCell = document.createElement('td');
      const priceInput = document.createElement('input');
      priceInput.type = 'number';
      priceInput.min = '0';
      priceInput.max = '10000000';
      priceInput.step = '1';
      priceInput.placeholder = 'Not sold';
      priceInput.className = 'pricing-input';
      priceInput.setAttribute('aria-label', 'Price in INR');
      priceInput.value = working.access === 'paid' && Number(working.price) > 0 ? String(working.price) : '';
      priceInput.disabled = readOnly;
      priceCell.append(priceInput);

      const compareCell = document.createElement('td');
      const compareInput = document.createElement('input');
      compareInput.type = 'number';
      compareInput.min = '1';
      compareInput.max = '10000000';
      compareInput.step = '1';
      compareInput.placeholder = 'Optional';
      compareInput.className = 'pricing-input';
      compareInput.setAttribute('aria-label', 'Compare-at price in INR');
      compareInput.value = Number(working.compareAtPrice) > 0 ? String(working.compareAtPrice) : '';
      compareInput.disabled = readOnly;
      compareCell.append(compareInput);

      const showsCell = document.createElement('td');
      showsCell.className = 'pricing-shows-col';
      const showsPreview = el('div', '', 'pricing-preview');
      showsCell.append(showsPreview);

      function renderPreview() {
        showsPreview.replaceChildren();
        const isFree = accessSel.input.value === 'free';
        const rawPrice = priceInput.value.trim();
        const priceVal = rawPrice === '' ? 0 : Number(rawPrice);
        const rawCompare = compareInput.value.trim();
        const compareVal = rawCompare === '' ? 0 : Number(rawCompare);
        tableWrap.hidden = isFree;

        if (isFree) {
          showsPreview.append(el('span', 'Free', 'pricing-live-value'));
          return;
        }
        if (!Number.isFinite(priceVal) || priceVal <= 0) {
          showsPreview.append(el('span', 'Not sold', 'pricing-not-sold'));
          return;
        }
        if (Number.isFinite(compareVal) && compareVal > priceVal) {
          showsPreview.append(el('s', inrFormat.format(compareVal), 'pricing-compare-strike'));
          const pct = Math.round(((compareVal - priceVal) / compareVal) * 100);
          if (pct > 0) showsPreview.append(el('span', pct + '% off', 'ce-discount-badge'));
        }
        showsPreview.append(el('span', inrFormat.format(priceVal), 'pricing-live-value'));
      }

      function syncWorking() {
        const isFree = accessSel.input.value === 'free';
        working.enrollment = enrollSel.input.value;
        working.accessPeriod = periodSel.input.value;
        daysInput.wrap.hidden = working.accessPeriod !== 'limited';
        working.accessDays = working.accessPeriod === 'limited' && daysInput.input.value ? Number(daysInput.input.value) : null;

        if (isFree) {
          working.access = 'free';
          working.price = 0;
          working.compareAtPrice = null;
        } else {
          const rawPrice = priceInput.value.trim();
          const priceVal = rawPrice === '' ? 0 : Number(rawPrice);
          const rawCompare = compareInput.value.trim();
          const compareVal = rawCompare === '' ? 0 : Number(rawCompare);
          working.access = 'paid';
          working.price = Number.isFinite(priceVal) ? priceVal : 0;
          working.compareAtPrice = Number.isFinite(compareVal) && compareVal > 0 ? compareVal : null;
        }
        renderPreview();
        if (cleanWorking !== undefined) dirty();
      }

      accessSel.input.addEventListener('change', syncWorking);
      enrollSel.input.addEventListener('change', syncWorking);
      periodSel.input.addEventListener('change', syncWorking);
      daysInput.input.addEventListener('input', syncWorking);
      priceInput.addEventListener('input', syncWorking);
      compareInput.addEventListener('input', syncWorking);

      saveButton.addEventListener('click', (event) => {
        if (accessSel.input.value === 'paid') {
          const rawPrice = priceInput.value.trim();
          const priceVal = rawPrice === '' ? 0 : Number(rawPrice);
          const rawCompare = compareInput.value.trim();
          const compareVal = rawCompare === '' ? 0 : Number(rawCompare);
          if (!rawPrice || !Number.isFinite(priceVal) || priceVal <= 0 || priceVal > 10000000) {
            event.stopImmediatePropagation();
            feedback.textContent = 'Enter a valid positive INR selling price up to 10,000,000.';
            feedback.dataset.state = 'error';
            return;
          }
          if (rawCompare !== '' && (!Number.isFinite(compareVal) || compareVal <= priceVal || compareVal > 10000000)) {
            event.stopImmediatePropagation();
            feedback.textContent = 'Compare-at price must be higher than the INR selling price.';
            feedback.dataset.state = 'error';
            return;
          }
        }
        if (periodSel.input.value === 'limited') {
          const d = Number(daysInput.input.value);
          if (!Number.isInteger(d) || d < 1 || d > 3650) {
            event.stopImmediatePropagation();
            feedback.textContent = 'Enter access duration between 1 and 3,650 days.';
            feedback.dataset.state = 'error';
          }
        }
      }, true);

      row.append(currencyCell, priceCell, compareCell, showsCell);
      tbody.append(row);
      table.append(thead, tbody);
      tableWrap.append(table);
      syncWorking();
      const checkoutNote = el('p', 'Paid courses integrate with INR checkout, platform tax settings, and active discount coupons.', 'section-help');
      panel.append(tableWrap, checkoutNote);
    }
    function editQuestion(question, done) {
      dialog(question ? 'Edit question' : 'New question', (body) => {
        const text = field('Question', question?.text || '', { multiline: true, required: true, max: 2000 });
        const kind = field('Kind', question?.kind || 'single', { options: [['single', 'Single choice'], ['true-false', 'True or false']] });
        const choices = field('Answer choices', (question?.choices || ['', '']).join('\n'), {
          multiline: true, required: true, max: 4000, help: 'Enter one answer per line, from two to four answers.'
        });
        const correct = field('Correct answer number', String((question?.correct ?? 0) + 1), {
          type: 'number', min: 1, maxNumber: 4, required: true
        });
        const explanation = field('Explanation', question?.explanation || '', { multiline: true, max: 2000 });
        function update() {
          if (kind.input.value === 'true-false') {
            choices.input.value = 'True\nFalse';
            choices.input.readOnly = true;
          } else choices.input.readOnly = false;
        }
        kind.input.addEventListener('change', update);
        update();
        body.append(text.wrap, kind.wrap, choices.wrap, correct.wrap, explanation.wrap);
        return { text, kind, choices, correct, explanation };
      }, ({ text, kind, choices, correct, explanation }) => {
        const answers = choices.input.value.split('\n').map((item) => item.trim()).filter(Boolean);
        const index = Number(correct.input.value) - 1;
        if (!text.input.value.trim() || answers.length < 2 || answers.length > 4 ||
            !Number.isInteger(index) || index < 0 || index >= answers.length) {
          throw new Error('Enter a question, two to four answers and a valid correct answer number.');
        }
        done({ id: question?.id || uid(), text: text.input.value.trim(), kind: kind.input.value,
          choices: answers, correct: index, explanation: explanation.input.value.trim() });
      });
    }
    function questions() {
      const search = field('Search questions', '', { type: 'search', placeholder: 'Search questions' });
      const list = el('div', '', 'workspace-list');
      const add = button('+ New question', () => editQuestion(null, (item) => {
        working.questionBank.push(item); syncBank(); dirty(); draw();
      }), 'primary');
      add.disabled = readOnly;
      function draw() {
        const query = search.input.value.toLowerCase();
        const matches = working.questionBank.filter((item) => item.text?.toLowerCase().includes(query));
        list.replaceChildren();
        if (!matches.length) { list.append(empty('No questions found. Add a question to build the course bank.')); return; }
        const header = el('div', '', 'workspace-question-row workspace-list-header');
        header.append(el('span', 'Question'), el('span', 'Kind'), el('span', 'In quizzes'), el('span', 'Actions'));
        list.append(header);
        matches.forEach((item) => {
          const row = el('div', '', 'workspace-question-row');
          const title = button(item.text, () => editQuestion(item, (updated) => {
            Object.assign(item, updated); syncBank(); dirty(); draw();
          }), 'workspace-text-button');
          title.disabled = readOnly;
          const remove = iconButton('×', 'Remove question', () => {
            if (usage(item.id)) { feedback.textContent = 'Remove this question from its quizzes first.'; return; }
            if (window.confirm('Remove this question from the bank?')) {
              working.questionBank = working.questionBank.filter((q) => q.id !== item.id); syncBank(); dirty(); draw();
            }
          }, readOnly);
          row.append(title, el('span', item.kind === 'true-false' ? 'True or false' : 'Single choice'),
            el('span', String(usage(item.id))), remove);
          list.append(row);
        });
      }
      search.input.addEventListener('input', draw);
      panel.append(heading('Question bank', 'Create questions here and select them in quiz or exam lessons.'),
        toolbar(search.wrap, add), list);
      draw();
    }
    async function previewLesson(lesson) {
      const modal = el('dialog', '', 'workspace-dialog');
      const header = el('div', '', 'workspace-dialog-heading');
      header.append(el('h2', lesson.title || 'Lesson preview'), button('Close', () => modal.close()));
      const body = el('div', '', 'workspace-dialog-body');
      body.append(el('p', typeName(lesson.type) + ' · ' + (lesson.minutes || 0) + ' min'));
      if (lesson.type === 'video') {
        try {
          let source = safeUrl(lesson.video || '');
          if (lesson.streamVideoId) {
            const ticket = await request('/api/v1/private-video/stream/preview/' + encodeURIComponent(lesson.streamVideoId), { method: 'POST' });
            const frame = el('iframe'); frame.src = ticket.url; frame.title = lesson.title || 'Video preview'; frame.allowFullscreen = true; body.append(frame);
          } else if (lesson.privateVideoId) {
            const ticket = await request('/api/v1/private-video/preview/' + encodeURIComponent(lesson.privateVideoId), { method: 'POST' });
            source = ticket.url;
          }
          if (lesson.streamVideoId) { /* The Stream player is already attached. */ }
          else if (source && (source.startsWith('/api/') || /\.(mp4|webm)(\?|$)/i.test(source))) {
            const video = el('video'); video.controls = true; video.src = source; body.append(video);
          } else if (source) {
            const link = el('a', 'Open hosted video'); link.href = source; link.target = '_blank'; link.rel = 'noopener noreferrer'; body.append(link);
          } else body.append(empty('No video attached.'));
        } catch (error) { body.append(empty(error.message)); }
      }
      if (lesson.text) body.append(el('p', lesson.text, 'workspace-preview-text'));
      for (const resource of lesson.resources || []) {
          let url = safeUrl(resource.url);
          if (resource.privateDocumentId) {
            try {
              const ticket = await request('/api/v1/private-video/documents/preview/' +
                encodeURIComponent(resource.privateDocumentId), {method:'POST'});
              url = ticket.url;
            } catch (error) { body.append(empty(error.message)); }
          }
        if (url) { const link = el('a', resource.label || 'Resource'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; body.append(link); }
      }
      if (lesson.code?.instructions) body.append(el('p', lesson.code.instructions));
      for (const q of lesson.assessment?.questions || []) body.append(el('p', q.text));
      modal.append(header, body);
      document.getElementById('main').append(modal);
      modal.addEventListener('close', () => modal.remove(), { once: true });
      modal.showModal();
    }
    function editLesson(section, index, redraw) {
      const original = index < 0 ? null : section.lessons[index];
      dialog(original ? 'Edit lesson' : 'Add lesson', (body, feedback) => {
        const title = field('Lesson title', original?.title || '', { required: true, max: 180 });
        const description = field('Public lesson description', original?.description || '', { multiline: true, max: 1000 });
        const type = field('Lesson type', original?.type || 'video', { options: types });
        const minutes = field('Duration in minutes', original?.minutes ?? 0, { type: 'number', min: 0, maxNumber: 1440, required: true });
        const sample = check('Free preview', original?.sample);
        const required = check('Required for certificate', original?.requiredForCertificate !== false);
        const content = el('div', '', 'workspace-dialog-body');
        const video = el('div', '', 'workspace-type-fields');
        const videoUrl = field('Hosted video URL', original?.video || '', { type: 'url', placeholder: 'https://…' });
        const uploadLabel = el('label', 'Upload private video', 'workspace-field');
        const upload = el('input'); upload.type = 'file'; upload.accept = 'video/mp4,video/webm';
        uploadLabel.append(upload);
        const videoInfo = el('p', original?.privateVideoId || original?.streamVideoId ? 'Private video attached.' : '', 'section-help');
        let privateVideoId = original?.privateVideoId || '';
        let streamVideoId = original?.streamVideoId || '';
        let uploading = false;
        upload.addEventListener('change', async () => {
          const file = upload.files[0]; if (!file) return;
          if (!['video/mp4', 'video/webm'].includes(file.type) || file.size > 100 * 1024 * 1024) {
            feedback.textContent = 'Choose an MP4 or WebM video up to 100 MB.'; upload.value = ''; return;
          }
          uploading = true; feedback.textContent = 'Uploading video…';
          try {
            const config = await request('/api/v1/private-video/stream/config');
            if (config.enabled) {
              const result = await request('/api/v1/private-video/stream/uploads', { method: 'POST' });
              const form = new FormData(); form.append('file', file);
              const uploaded = await fetch(result.uploadURL, { method: 'POST', body: form });
              if (!uploaded.ok) throw new Error('Stream upload failed. Please try again.');
              streamVideoId = result.id; privateVideoId = '';
              videoInfo.textContent = 'Stream video attached. Processing may take a few minutes before publishing.';
            } else {
              const result = await request(mediaUploadPath('/api/v1/private-video/uploads', title.input.value || file.name), { method: 'POST', body: file });
              privateVideoId = result.id; streamVideoId = '';
              videoInfo.textContent = 'Private video attached.';
            }
            videoUrl.input.value = ''; feedback.textContent = '';
          } catch (error) { feedback.textContent = error.message; feedback.dataset.state = 'error'; }
          finally { uploading = false; upload.value = ''; }
        });
        videoUrl.input.addEventListener('input', () => { if (videoUrl.input.value) { privateVideoId = ''; streamVideoId = ''; videoInfo.textContent = ''; } });
        video.append(videoUrl.wrap, uploadLabel, videoInfo, button('Remove private video', () => {
          privateVideoId = ''; streamVideoId = ''; videoInfo.textContent = 'Private video removed from this lesson.';
        }));
        const article = field('Reading content', original?.text || '', { multiline: true, max: 15000 });
        const pdf = { wrap: el('div', '', 'workspace-type-fields') };
        const documents = (original?.resources || []).map(r => ({ ...r }));
        const documentLabel = el('label', 'Upload documents', 'workspace-field');
        const documentUpload = el('input');
        documentUpload.type = 'file';
        documentUpload.accept = '.pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation';
        documentUpload.multiple = true;
        documentLabel.append(documentUpload, el('small', 'PDF or PowerPoint PPTX, up to 25 MB each. Slides are converted to PDF for viewing.'));
        const documentList = el('div', '', 'workspace-list');
        let documentsUploading = false;
        function drawDocuments() {
          documentList.replaceChildren();
          documents.forEach((resource, index) => {
            const row = el('div', '', 'workspace-controls');
            row.append(el('span', resource.label || 'Document'));
            if (!resource.privateDocumentId) row.append(el('small', 'Legacy link — replace with an upload.'));
            row.append(button('Remove', () => { documents.splice(index, 1); drawDocuments(); }));
            documentList.append(row);
          });
        }
        documentUpload.addEventListener('change', async () => {
          const files = [...documentUpload.files];
          if (!files.length) return;
          documentsUploading = true; documentUpload.disabled = true;
          const mime = { pdf: 'application/pdf', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
          try {
            for (const file of files) {
              const kind = file.name.split('.').pop().toLowerCase();
              if (!mime[kind] || file.size > 25 * 1024 * 1024) {
                feedback.textContent = 'Choose PDF or PPTX files up to 25 MB each.'; continue;
              }
              feedback.textContent = 'Uploading ' + file.name + '…';
              const result = await request(mediaUploadPath('/api/v1/private-video/documents/uploads', file.name.replace(/\.(pdf|pptx)$/i, '')), {
                method: 'POST', body: new Blob([file], { type: mime[kind] })
              });
              documents.push({ label: file.name.replace(/\.(pdf|pptx)$/i, ''), privateDocumentId: result.id, mode: 'read' });
              drawDocuments(); feedback.textContent = 'Document uploaded.';
            }
          } catch (error) { feedback.textContent = error.message; feedback.dataset.state = 'error'; }
          finally { documentsUploading = false; documentUpload.disabled = false; documentUpload.value = ''; }
        });
        drawDocuments();
        pdf.wrap.append(documentLabel, documentList);
        const codeLanguage = field('Language', original?.code?.language || 'python', { options: [['python', 'Python'], ['javascript', 'JavaScript']] });
        const instructions = field('Instructions', original?.code?.instructions || '', { multiline: true, max: 8000 });
        const starter = field('Starter code', original?.code?.starter || '', { multiline: true, max: 8000 });
        const tests = field('Sample tests as JSON', JSON.stringify(original?.code?.sampleTests || [], null, 2), { multiline: true });
        const hiddenTests = field('Hidden tests as JSON', JSON.stringify(original?.code?.hiddenTests || [], null, 2), { multiline: true });
        const code = el('div', '', 'workspace-type-fields');
        code.append(codeLanguage.wrap, instructions.wrap, starter.wrap, tests.wrap, hiddenTests.wrap);
        const assessment = el('div', '', 'workspace-type-fields');
        const settings = original?.assessment || {};
        const count = field('Questions per attempt', settings.count || 0, { type: 'number', min: 0, maxNumber: 500, help: 'Zero uses all selected questions.' });
        const examCount = field('Random questions per exam', settings.count || Math.min(3, working.questionBank.length || 3), {
          type: 'number', min: 1, maxNumber: 500,
          help: 'Each attempt draws this many questions at random from the course question bank. ' + working.questionBank.length + ' available.'
        });
        const pass = field('Pass mark (%)', settings.pass ?? 70, { type: 'number', min: 0, maxNumber: 100 });
        const duration = field('Time limit in minutes', settings.minutes || 0, { type: 'number', min: 0, maxNumber: 300 });
        const attempts = field('Attempt limit', settings.attempts || 0, { type: 'number', min: 0, maxNumber: 100, help: 'Zero allows unlimited attempts.' });
        const examInstructions = field('Assessment instructions', settings.instructions || '', { multiline: true, max: 4000 });
        const selected = new Set((settings.questions || []).map((q) => q.id));
        const choices = el('div', '', 'workspace-question-choices');
        if (!working.questionBank.length) choices.append(empty('Create questions in the Questions tab first.'));
        working.questionBank.forEach((q) => {
          const option = check(q.text, selected.has(q.id));
          option.input.addEventListener('change', () => option.input.checked ? selected.add(q.id) : selected.delete(q.id));
          choices.append(option.wrap);
        });
        const quizSelection = el('div');
        quizSelection.append(el('h3', 'Select questions'), choices, count.wrap);
        const examSelection = el('div');
        examSelection.append(el('p', 'Questions are drawn from the entire course question bank.', 'section-help'), examCount.wrap);
        assessment.append(quizSelection, examSelection, pass.wrap, duration.wrap, attempts.wrap, examInstructions.wrap);
        function show() {
          video.hidden = type.input.value !== 'video';
          sample.wrap.hidden = type.input.value !== 'video';
          article.wrap.hidden = type.input.value !== 'article';
          pdf.wrap.hidden = type.input.value !== 'pdf';
          code.hidden = type.input.value !== 'code';
          assessment.hidden = !['quiz', 'exam'].includes(type.input.value);
          quizSelection.hidden = type.input.value !== 'quiz';
          examSelection.hidden = type.input.value !== 'exam';
        }
        type.input.addEventListener('change', show); show();
        content.append(video, article.wrap, pdf.wrap, code, assessment);
        body.append(title.wrap, description.wrap, type.wrap, minutes.wrap, sample.wrap, required.wrap, content);
        return { title, description, type, minutes, sample, required, videoUrl, article, pdf, codeLanguage, instructions, starter,
          tests, hiddenTests, selected, count, examCount, pass, duration, attempts, examInstructions,
          getDocuments: () => ({ documents, uploading: documentsUploading }),
          getVideo: () => ({ privateVideoId, streamVideoId, uploading }) };
      }, (state) => {
        const video = state.getVideo();
        if (video.uploading) throw new Error('Wait for the video upload to finish.');
        const type = state.type.input.value;
        const title = state.title.input.value.trim();
        if (!title) throw new Error('Enter a lesson title.');
        const lesson = { ...(original?.type === type ? original : {}), id: original?.id || uid(),
          title, description: state.description.input.value.trim(), type, minutes: Number(state.minutes.input.value), sample: type === 'video' && state.sample.input.checked,
          requiredForCertificate: state.required.input.checked };
        if (type === 'video') {
          const url = state.videoUrl.input.value.trim();
          if (url && !safeUrl(url)) throw new Error('Use a valid HTTPS video URL.');
          lesson.video = url; lesson.privateVideoId = video.privateVideoId; lesson.streamVideoId = video.streamVideoId;
        } else if (type === 'article') lesson.text = state.article.input.value.trim();
        else if (type === 'pdf') {
          const stateDocuments = state.getDocuments();
          if (stateDocuments.uploading) throw new Error('Wait for document uploads to finish.');
          if (!stateDocuments.documents.length || stateDocuments.documents.some(r => !r.privateDocumentId))
            throw new Error('Upload a PDF or PPTX and remove any legacy document links.');
          lesson.resources = stateDocuments.documents.map(r => ({
            label: r.label || 'Document', privateDocumentId: r.privateDocumentId, mode: 'read'
          }));
        } else if (type === 'code') {
          let sampleTests, hiddenTests;
          try { sampleTests = JSON.parse(state.tests.input.value || '[]'); hiddenTests = JSON.parse(state.hiddenTests.input.value || '[]'); }
          catch { throw new Error('Enter valid JSON for coding tests.'); }
          if (!Array.isArray(sampleTests) || !Array.isArray(hiddenTests)) throw new Error('Coding tests must be JSON arrays.');
          lesson.code = { language: state.codeLanguage.input.value, instructions: state.instructions.input.value,
            starter: state.starter.input.value, sampleTests, hiddenTests };
        } else if (type === 'exam') {
          const count = Number(state.examCount.input.value);
          if (!Number.isInteger(count) || count < 1 || count > working.questionBank.length)
            throw new Error('Choose between 1 and ' + working.questionBank.length + ' random questions. Add questions in the Questions tab if needed.');
          lesson.assessment = { ...(original?.type === 'exam' ? original.assessment : {}), bankMode: 'course',
            questions: working.questionBank.map(({ id, text, choices, correct, explanation }) =>
              ({ id, text, choices, correct, explanation: explanation || '' })), count,
            pass: Number(state.pass.input.value), minutes: Number(state.duration.input.value),
            attempts: Number(state.attempts.input.value), instructions: state.examInstructions.input.value };
        } else {
          const selected = working.questionBank.filter((q) => state.selected.has(q.id)).map((q) => ({
            id: q.id, text: q.text, choices: q.choices, correct: q.correct, explanation: q.explanation || ''
          }));
          const count = Number(state.count.input.value);
          if (!selected.length || count > selected.length) throw new Error('Select enough questions for this assessment.');
          lesson.assessment = { ...(original?.type === 'quiz' ? original.assessment : {}), questions: selected, count,
            pass: Number(state.pass.input.value), minutes: Number(state.duration.input.value),
            attempts: Number(state.attempts.input.value), instructions: state.examInstructions.input.value };
        }
        if (index < 0) section.lessons.push(lesson); else section.lessons[index] = lesson;
        dirty(); redraw();
      });
    }
    function curriculum() {
      const list = el('div', '', 'workspace-curriculum');
      const previewsBox = el('section', '', 'ce-previews-box');
      const certBox = el('section', '', 'ce-cert-box');
      working.completion = {
        quizzes: working.completion?.quizzes !== false,
        exam: working.completion?.exam !== false,
        certificate: Boolean(working.completion?.certificate)
      };
      working.previewOrder = Array.isArray(working.previewOrder) ? working.previewOrder : [];

      const addSection = button('+ Add section', () => dialog('Add section', (body) => {
        const title = field('Section title', '', { required: true, max: 180 }); body.append(title.wrap); return title;
      }, (title) => { working.curriculum.push({ id: uid(), title: title.input.value.trim(), lessons: [] }); dirty(); draw(); }), 'primary');
      addSection.disabled = readOnly;

      function getAllLessons() {
        return working.curriculum.flatMap((sec) => (sec.lessons || []).map((les) => ({ section: sec, lesson: les })));
      }

      function drawPreviews() {
        previewsBox.replaceChildren();
        const head = el('div', '', 'ce-section-head');
        head.append(heading('Manage Free Previews', 'Choose video lessons for free preview, select the primary introduction, and set preview order.'));
        const testBtn = button('Test student preview popup', () => {
          const ordered = getOrderedSamples();
          if (!ordered.length) {
            feedback.textContent = 'Mark at least one video lesson as a free preview first.';
            feedback.dataset.state = 'error';
            return;
          }
          previewLesson(ordered[0]);
        });
        head.append(testBtn);
        previewsBox.append(head);

        const allLessons = getAllLessons();
        const legacy = allLessons.filter(({ lesson }) => lesson.type !== 'video' && lesson.sample);
        if (legacy.length) {
          const warning = el('div', '', 'section-help');
          warning.append(el('p', 'Some older previews use non-video lessons. Remove those selections before publishing.'));
          const clear = button('Remove non-video previews', () => {
            legacy.forEach(({ lesson }) => { lesson.sample = false; });
            dirty(); draw();
          });
          clear.disabled = readOnly;
          warning.append(clear); previewsBox.append(warning);
        }
        const nonExams = allLessons.filter(({ lesson }) => lesson.type === 'video');
        if (!nonExams.length) {
          previewsBox.append(empty('Add a video lesson to configure free previews.'));
          return;
        }
        const selectedIds = new Set(nonExams.filter(({ lesson }) => lesson.sample).map(({ lesson }) => lesson.id));
        working.previewOrder = [
          ...working.previewOrder.filter((lid) => selectedIds.has(lid)),
          ...[...selectedIds].filter((lid) => !working.previewOrder.includes(lid))
        ];
        if (working.primaryPreviewId && !selectedIds.has(working.primaryPreviewId)) {
          working.primaryPreviewId = working.previewOrder[0] || null;
        }

        function getOrderedSamples() {
          const byId = new Map(nonExams.map(({ lesson }) => [lesson.id, lesson]));
          const listOrdered = working.previewOrder.map((lid) => byId.get(lid)).filter((l) => l && l.sample);
          if (working.primaryPreviewId) {
            const idx = listOrdered.findIndex((l) => l.id === working.primaryPreviewId);
            if (idx > 0) {
              const [prim] = listOrdered.splice(idx, 1);
              listOrdered.unshift(prim);
            }
          }
          return listOrdered;
        }

        const pickList = el('div', '', 'ce-preview-pick-list');
        nonExams.forEach(({ section, lesson }) => {
          const row = el('div', '', 'ce-preview-pick-row');
          const toggle = check(`${lesson.title} (${typeName(lesson.type)} · ${lesson.minutes || 0}m)`, lesson.sample);
          toggle.input.disabled = readOnly;
          toggle.input.addEventListener('change', () => {
            lesson.sample = toggle.input.checked;
            if (lesson.sample && !working.previewOrder.includes(lesson.id)) working.previewOrder.push(lesson.id);
            if (!lesson.sample && working.primaryPreviewId === lesson.id) working.primaryPreviewId = null;
            dirty();
            draw();
          });
          const secMeta = el('small', section.title, 'muted');
          const right = el('div', '', 'workspace-controls');
          if (lesson.sample) {
            const primLabel = el('label', '', 'ce-primary-radio');
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'primaryPreviewId';
            radio.checked = working.primaryPreviewId === lesson.id;
            radio.disabled = readOnly;
            radio.addEventListener('change', () => {
              working.primaryPreviewId = lesson.id;
              dirty();
              drawPreviews();
            });
            primLabel.append(radio, el('span', 'Primary intro'));
            const pIdx = working.previewOrder.indexOf(lesson.id);
            const up = iconButton('↑', 'Move preview up', mutate(() => { move(working.previewOrder, pIdx, -1); drawPreviews(); }), readOnly || pIdx <= 0);
            const down = iconButton('↓', 'Move preview down', mutate(() => { move(working.previewOrder, pIdx, 1); drawPreviews(); }), readOnly || pIdx >= working.previewOrder.length - 1);
            right.append(primLabel, up, down);
          }
          row.append(toggle.wrap, secMeta, right);
          pickList.append(row);
        });
        previewsBox.append(pickList);
      }

      function drawCertSettings() {
        certBox.replaceChildren(heading('Certificate & completion requirements', 'Control whether learners receive a verifiable certificate and which assessments are required.'));
        const certToggle = check('Issue verifiable certificate on completion', working.completion.certificate);
        const quizToggle = check('Require passing quizzes to complete', working.completion.quizzes);
        const examToggle = check('Require passing final exam to complete', working.completion.exam);
        [certToggle.input, quizToggle.input, examToggle.input].forEach((inp) => { inp.disabled = readOnly; });
        certToggle.input.addEventListener('change', () => { working.completion.certificate = certToggle.input.checked; dirty(); });
        quizToggle.input.addEventListener('change', () => { working.completion.quizzes = quizToggle.input.checked; dirty(); });
        examToggle.input.addEventListener('change', () => { working.completion.exam = examToggle.input.checked; dirty(); });
        certBox.append(certToggle.wrap, quizToggle.wrap, examToggle.wrap);
      }

      const collapsedSections = new Set();
      function removeDraftItem(items, index, label, section = null) {
        const restore = window.adminPhaseThree.takeDraftItem(items,index);
        dirty(); draw();
        window.adminPhaseThree?.offerUndo(label + ' removed from the draft.', () => {
          if (!list.isConnected || (section && !working.curriculum.includes(section)))
            throw new Error('Return to the curriculum to restore this item.');
          restore();
          dirty(); draw();
        });
      }
      function draw() {
        list.replaceChildren();
        const total = working.curriculum.reduce((sum, section) => sum + (section.lessons || []).length, 0);
        list.append(el('p', `${working.curriculum.length} ${working.curriculum.length === 1 ? 'section' : 'sections'} · ${total} ${total === 1 ? 'lesson' : 'lessons'}`, 'section-help'));
        if (!working.curriculum.length) list.append(empty('Add a section to start building your curriculum.'));
        working.curriculum.forEach((section, index) => {
          section.lessons ||= [];
          const group = el('section', '', 'workspace-section');
          const line = el('div', '', 'workspace-section-heading');
          const name = el('div'); name.append(el('h3', (index + 1) + '. ' + section.title), el('small', `${section.lessons.length} ${section.lessons.length === 1 ? 'lesson' : 'lessons'}`));
          const body = el('div', '', 'workspace-section-body');
          body.id = 'workspace-section-body-' + section.id;
          const inner = el('div', '', 'workspace-section-inner');
          body.append(inner);
          const toggle = button('', () => {
            if (collapsedSections.has(section.id)) collapsedSections.delete(section.id);
            else collapsedSections.add(section.id);
            syncExpanded();
          }, 'workspace-section-toggle');
          function syncExpanded() {
            const open = !collapsedSections.has(section.id);
            toggle.textContent = open ? 'Collapse' : 'Expand';
            toggle.setAttribute('aria-expanded',String(open));
            body.classList.toggle('is-collapsed',!open);
            body.inert = !open;
          }
          toggle.setAttribute('aria-controls',body.id);
          syncExpanded();
          const controls = moveControls(working.curriculum, index, draw, 'section');
          const add = button('+ Add lesson', () => editLesson(section, -1, draw)); add.disabled = readOnly;
          const edit = iconButton('✎', 'Rename section', () => dialog('Rename section', (body) => {
            const title = field('Section title', section.title, { required: true, max: 180 }); body.append(title.wrap); return title;
          }, (title) => { section.title = title.input.value.trim(); dirty(); draw(); }), readOnly);
          const remove = iconButton('×', 'Remove section', () => {
            if (window.confirm('Remove this section and its lessons from the draft?')) {
              removeDraftItem(working.curriculum,index,'Section');
            }
          }, readOnly);
          add.setAttribute('aria-label', 'Add lesson to ' + (section.title || 'section'));
          line.append(name, toolbar(toggle, controls, edit, remove)); group.append(line,body);
          section.lessons.forEach((lesson, lessonIndex) => {
            const row = el('div', '', 'workspace-lesson-row');
            const info = el('div', '', 'workspace-lesson-info');
            info.append(el('strong', lesson.title || 'Untitled lesson'), el('small',
              typeName(lesson.type) + ' · ' + (lesson.minutes || 0) + ' min' + (lesson.sample ? ' · Free preview' : '')));
            const tools = moveControls(section.lessons, lessonIndex, draw, 'lesson');
            tools.append(iconButton('▷', 'Preview lesson', () => previewLesson(lesson)),
              iconButton('✎', 'Edit lesson', () => editLesson(section, lessonIndex, draw), readOnly),
              iconButton('×', 'Remove lesson', () => {
                if (window.confirm('Remove this lesson from the draft?')) removeDraftItem(section.lessons,lessonIndex,'Lesson',section);
              }, readOnly));
            row.append(info, tools); inner.append(row);
          });
          inner.append(toolbar(add));
          list.append(group);
        });
        drawPreviews();
        drawCertSettings();
      }
      panel.append(toolbar(addSection), list, previewsBox, certBox); draw();
    }

    async function reviews() {
      panel.append(heading('Course reviews', 'Monitor student ratings, helpful votes, reported reviews, and hide or restore reviews via Moderation.'));
      const summaryRow = el('div', '', 'ce-review-summary');
      const barsBox = el('div', '', 'ce-review-bars');
      const controls = el('div', '', 'ce-review-controls');
      const searchInp = field('Search reviews', '', { type: 'search', placeholder: 'Search learner or review text' });
      const ratingSel = field('Rating', '0', {
        options: [['0', 'All ratings'], ['5', '5 stars'], ['4', '4 stars'], ['3', '3 stars'], ['2', '2 stars'], ['1', '1 star']]
      });
      const statusSel = field('Status', 'all', {
        options: [['all', 'All reviews'], ['published', 'Published'], ['hidden', 'Hidden'], ['reported', 'Reported']]
      });
      const sortSel = field('Sort by', 'recent', {
        options: [['recent', 'Most recent'], ['high', 'Highest rated'], ['low', 'Lowest rated'], ['helpful', 'Most helpful']]
      });
      controls.append(searchInp.wrap, ratingSel.wrap, statusSel.wrap, sortSel.wrap);

      const list = el('div', '', 'ce-reviews-list');
      const moreBtn = button('Load more reviews', () => loadReviews(true));
      moreBtn.hidden = true;
      panel.append(summaryRow, barsBox, controls, list, moreBtn, feedback);

      let offset = 0;
      let timer = null;

      async function loadReviews(append = false) {
        if (!append) offset = 0;
        const q = new URLSearchParams({
          search: searchInp.input.value.trim(),
          rating: ratingSel.input.value,
          status: statusSel.input.value,
          sort: sortSel.input.value,
          limit: '20',
          offset: String(offset),
        });
        try {
          const data = await request('courses/' + encodeURIComponent(id) + '/reviews?' + q.toString());
          const s = data.summary || {};
          summaryRow.replaceChildren(
            el('div', '', 'ce-rev-stat'),
            el('div', '', 'ce-rev-stat'),
            el('div', '', 'ce-rev-stat'),
            el('div', '', 'ce-rev-stat')
          );
          const labels = [
            ['Average rating', s.total ? `${s.average} ★` : '—'],
            ['Total reviews', String(s.total || 0)],
            ['Reported', String(s.reportedCount || 0)],
            ['Hidden', String(s.hiddenCount || 0)],
          ];
          summaryRow.childNodes.forEach((card, i) => {
            card.append(el('small', labels[i][0]), el('strong', labels[i][1]));
          });

          barsBox.replaceChildren();
          for (let star = 5; star >= 1; star--) {
            const cnt = Number((s.breakdown || {})[String(star)] || 0);
            const pct = s.total ? Math.round((cnt / s.total) * 100) : 0;
            const barRow = el('div', '', 'ce-bar-row');
            const track = el('span', '', 'ce-bar-track');
            const fill = el('span', '', 'ce-bar-fill');
            fill.style.width = pct + '%';
            track.append(fill);
            barRow.append(el('span', `${star} ★`), track, el('small', `${cnt} (${pct}%)`));
            barsBox.append(barRow);
          }

          if (!append) list.replaceChildren();
          if (!data.reviews.length && !append) {
            list.append(empty('No reviews match these filters.'));
          }
          for (const rev of data.reviews) {
            const card = el('article', '', 'ce-review-card');
            const top = el('div', '', 'ce-review-top');
            const who = el('div');
            who.append(el('strong', rev.name || 'Student'), el('small', ` · ${rev.email || ''} · ${'★'.repeat(rev.rating)}${'☆'.repeat(5 - rev.rating)}`));
            const badges = el('div', '', 'workspace-controls');
            if (rev.hidden) badges.append(el('span', 'Hidden', 'status-badge'));
            if (rev.reportCount > 0) badges.append(el('span', `${rev.reportCount} report(s)`, 'status-badge'));
            const modBtn = button(rev.hidden ? 'Restore' : 'Hide', async () => {
              modBtn.disabled = true; modBtn.setAttribute('aria-busy', 'true');
              try {
                await request('courses/' + encodeURIComponent(id) + '/reviews/' + encodeURIComponent(rev.id) + '/visibility', {
                  method: 'POST',
                  body: JSON.stringify({ action: rev.hidden ? 'restore' : 'hide' }),
                });
                feedback.textContent = rev.hidden ? 'Review restored.' : 'Review hidden from public course page.';
                await loadReviews(false);
              } catch (err) {
                feedback.textContent = err.message;
                feedback.dataset.state = 'error';
                modBtn.disabled = false; modBtn.removeAttribute('aria-busy');
              }
            });
            badges.append(modBtn);
            top.append(who, badges);
            const body = el('p', rev.body || 'No written comment.');
            const foot = el('small', `Helpful: ${rev.helpful} · Not helpful: ${rev.unhelpful} · Updated ${new Date(rev.updatedAt).toLocaleDateString()}`, 'muted');
            card.append(top, body, foot);
            if (rev.reportReasons?.length) {
              card.append(el('small', 'Report reason: ' + rev.reportReasons[0], 'ce-report-note'));
            }
            list.append(card);
          }
          offset += data.reviews.length;
          moreBtn.hidden = !data.hasMore;
        } catch (err) {
          feedback.textContent = err.message;
          feedback.dataset.state = 'error';
        }
      }

      searchInp.input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => loadReviews(false), 250); });
      [ratingSel.input, statusSel.input, sortSel.input].forEach((s) => s.addEventListener('change', () => loadReviews(false)));
      await loadReviews(false);
    }
    async function learners() {
      const list = el('div', '', 'workspace-list');
      const search = field('Find a learner', '', { type: 'search', placeholder: 'Search name or email' });
      const results = el('div', '', 'workspace-list');
      let generation = 0;
      async function load() {
        const data = await request('courses/' + encodeURIComponent(id) + '/learners');
        list.replaceChildren();
        if (!data.learners.length) { list.append(empty('No learners have access to this course yet.')); return data; }
        const header = el('div', '', 'workspace-learner-row workspace-list-header');
        header.append(el('span', 'Learner'), el('span', 'Progress'), el('span', 'Access'), el('span', 'Actions'));
        list.append(header);
        data.learners.forEach((learner) => {
          const row = el('div', '', 'workspace-learner-row');
          const name = el('div', '', 'workspace-lesson-info');
          name.append(el('strong', learner.name), el('small', learner.email));
          const progress = data.lessonCount ? Math.min(100, Math.round(learner.done / data.lessonCount * 100)) : 0;
          const meter = el('div', '', 'workspace-progress');
          const bar = el('progress'); bar.max = 100; bar.value = progress; bar.setAttribute('aria-label', 'Course progress');
          meter.append(bar, el('small', progress + '% complete'));
          const revoke = button('Revoke access', async () => {
            if (!window.confirm('Revoke access for ' + learner.name + '? Their progress will be retained.')) return;
            try {
              await request('courses/' + encodeURIComponent(id) + '/learners/' + encodeURIComponent(learner.id), { method: 'DELETE' });
              feedback.textContent = 'Access revoked.'; await load();
            } catch (error) { feedback.textContent = error.message; feedback.dataset.state = 'error'; }
          });
          revoke.disabled = !learner.active;
          row.append(name, meter, el('span', learner.active ? 'Active' : 'Expired'), revoke); list.append(row);
        });
        return data;
      }
      const searchButton = button('Search', async () => {
        const query = search.input.value.trim();
        const current = ++generation;
        results.replaceChildren();
        if (query.length < 2) { feedback.textContent = 'Enter at least two characters.'; return; }
        try {
          const matches = await request('courses/' + encodeURIComponent(id) + '/learner-search?q=' + encodeURIComponent(query));
          if (current !== generation) return;
          if (!matches.length) results.append(empty('No matching learners.'));
          matches.forEach((person) => {
            const row = el('div', '', 'workspace-team-row');
            const info = el('div', '', 'workspace-lesson-info');
            info.append(el('strong', person.name), el('small', person.email));
            const grant = button('Grant access', async () => {
              if (!window.confirm('Grant course access to ' + person.name + '?')) return;
              try {
                await request('courses/' + encodeURIComponent(id) + '/learners', {
                  method: 'POST', body: JSON.stringify({ userId: person.id })
                });
                results.replaceChildren(); search.input.value = ''; feedback.textContent = 'Access granted.'; await load();
              } catch (error) { feedback.textContent = error.message; feedback.dataset.state = 'error'; }
            }, 'primary');
            grant.disabled = readOnly;
            row.append(info, grant); results.append(row);
          });
        } catch (error) { feedback.textContent = error.message; feedback.dataset.state = 'error'; }
      });
      search.input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); searchButton.click(); }
      });
      panel.append(heading('Learners', 'View course access and progress.'), list, feedback);
      const data = await load();
      if (data.canGrant && !readOnly) panel.append(heading('Grant access', 'Find a confirmed student to grant course access.'),
        toolbar(search.wrap, searchButton), results);
      else panel.append(empty('Publish the course before granting learner access.'));
    }
    async function studentQA() {
      const base = '/api/v1/courses/' + encodeURIComponent(id) + '/community/questions';
      const resolution = '/api/v1/admin/courses/' + encodeURIComponent(id) + '/community/questions/';
      const category = field('Question type', '', { options: [['', 'All questions'], ['content', 'Course content'], ['support', 'Private support']] });
      const state = field('Status', 'all', { options: [['all', 'All statuses'], ['unanswered', 'Unanswered'], ['answered', 'Answered'], ['resolved', 'Resolved']] });
      const search = field('Search questions', '', { type: 'search', placeholder: 'Search title or question' });
      const list = el('div', '', 'student-qa-list');
      const detail = el('section', '', 'student-qa-detail'); detail.hidden = true;
      const notice = el('p', '', 'workspace-feedback'); notice.setAttribute('role', 'status');
      let offset = 0, generation = 0, timer;
      const more = button('Load more', () => load(true));
      const filters = el('div', '', 'workspace-toolbar student-qa-filters');
      filters.append(category.wrap, state.wrap, search.wrap);
      panel.append(heading('Student Q&A', 'Answer course discussions and private student support requests.'), filters, notice, list, more, detail);
      async function openQuestion(item) {
        detail.hidden = false; detail.replaceChildren(el('p', 'Loading discussion…'));
        detail.scrollIntoView({ block: 'nearest' });
        try {
          const data = await request(base + '/' + item.id);
          const back = button('Back to inbox', () => { detail.hidden = true; list.hidden = false; filters.hidden = false; notice.hidden = false; more.hidden = offset >= Number(notice.dataset.total); });
          const title = el('h3', data.title || 'Question discussion');
          const question = el('p', data.question, 'student-qa-text');
          const tag = el('span', data.category === 'support' ? 'Private support' : 'Course content', 'admin-qa-badge');
          const intro = el('div', '', 'admin-qa-discussion-intro');
          const nav = el('div', '', 'admin-qa-discussion-nav'); nav.append(back, tag);
          const questionPanel = el('div', '', 'admin-qa-question-panel');
          const author = item.author || 'Learner';
          const byline = el('div', '', 'admin-qa-question-byline');
          const avatar = el('span', author.trim().charAt(0).toUpperCase(), 'admin-announcement-avatar');
          avatar.setAttribute('aria-hidden', 'true');
          const authorInfo = el('div'); authorInfo.append(el('strong', author), el('small', 'Asked ' + new Date(data.createdAt).toLocaleDateString()));
          byline.append(avatar, authorInfo);
          questionPanel.append(byline, title, question);
          intro.append(nav, questionPanel);
          const replies = el('div', '', 'student-qa-replies');
          const addReply = (body, admin) => {
            const row = el('article', '', 'student-qa-reply');
            row.append(el('strong', admin ? 'Administrator' : 'Student'), el('p', body, 'student-qa-text')); replies.append(row);
          };
          if (data.previousAnswer) addReply(data.previousAnswer, true);
          for (const reply of data.replies) addReply(reply.body, reply.fromAdmin);
          const form = el('form', '', 'student-qa-reply-form');
          const answer = field('Reply to student', '', { multiline: true, max: 2000, required: true });
          answer.input.placeholder = 'Write a helpful response…';
          const send = el('button', 'Post reply', 'primary'); send.type = 'submit';
          const message = el('p'); message.setAttribute('role', 'status');
          const formActions = el('div', '', 'admin-qa-reply-actions'); formActions.append(send);
          form.append(answer.wrap, formActions, message);
          form.onsubmit = async event => {
            event.preventDefault(); if (!answer.input.value.trim() || send.disabled) return;
            send.disabled = true;
            try {
              await request(base + '/' + item.id + '/replies', { method: 'POST', body: JSON.stringify({ answer: answer.input.value.trim() }) });
              await openQuestion(item); await load();
            } catch (error) { message.textContent = error.message; }
            finally { send.disabled = false; }
          };
          const resolve = button(item.resolvedAt ? 'Reopen question' : 'Mark resolved', async () => {
            try {
              await request(resolution + item.id + '/resolution', { method: 'PUT', body: JSON.stringify({ helpful: !item.resolvedAt }) });
              item.resolvedAt = item.resolvedAt ? null : new Date().toISOString();
              resolve.textContent = item.resolvedAt ? 'Reopen question' : 'Mark resolved'; await load();
            } catch (error) { message.textContent = error.message; }
          });
          list.hidden = true; more.hidden = true; filters.hidden = true; notice.hidden = true;
          const actions = el('div', '', 'admin-qa-discussion-actions');
          actions.append(el('small', 'Manage discussion status'), resolve);
          detail.replaceChildren(intro, replies, form, actions);
        } catch (error) { detail.replaceChildren(el('p', error.message), button('Back to inbox', () => { detail.hidden = true; })); }
      }
      async function load(append = false) {
        const current = ++generation;
        if (!append) { offset = 0; list.replaceChildren(); }
        notice.textContent = 'Loading questions…'; more.disabled = true;
        const query = new URLSearchParams({ offset: String(offset), sort: 'recent', status: state.input.value, search: search.input.value.trim() });
        if (category.input.value) query.set('category', category.input.value);
        try {
          const data = await request(base + '?' + query);
          if (current !== generation) return;
          for (const item of data.questions) {
            const row = el('article', '', 'admin-qa-card');
            const title = button(item.title || item.question.slice(0, 100), () => openQuestion(item), 'workspace-text-button');
            const meta = el('div', '', 'admin-qa-card-meta');
            const status = item.resolvedAt ? 'Resolved' : item.replies ? 'Answered' : 'Unanswered';
            meta.append(el('span', item.category === 'support' ? 'Private support' : 'Course content', 'admin-qa-badge'),
              el('small', item.author || 'Learner'), el('span', status, 'admin-qa-status ' + status.toLowerCase()));
            const arrow = el('span', '›', 'admin-qa-open-icon'); arrow.setAttribute('aria-hidden', 'true');
            row.append(meta, title, arrow);
            list.append(row);
          }
          offset += data.questions.length; notice.dataset.total = data.total;
          more.hidden = offset >= data.total || !detail.hidden;
          notice.textContent = data.total ? data.total + (data.total === 1 ? ' question' : ' questions') : 'No matching questions.';
        } catch (error) { if (current === generation) notice.textContent = error.message; }
        finally { if (current === generation) more.disabled = false; }
      }
      category.input.onchange = state.input.onchange = () => load();
      search.input.oninput = () => { clearTimeout(timer); timer = setTimeout(() => load(), 300); };
      await load();
    }
    async function announcements() {
      const base = '/api/v1/admin/courses/' + encodeURIComponent(id) + '/community/announcements';
      const studentBase = '/api/v1/courses/' + encodeURIComponent(id) + '/community/announcements';
      const list = el('div', '', 'admin-announcement-list');
      const notice = el('p', '', 'workspace-feedback'); notice.setAttribute('role', 'status');
      function compose(item) {
        dialog(item ? 'Edit announcement' : 'Publish announcement', content => {
          const title = field('Title', item?.title || '', { required: true, max: 160 });
          const body = field('Message', item?.body || '', { multiline: true, required: true, max: 4000 });
          content.append(title.wrap, body.wrap); return { title, body };
        }, async ({ title, body }) => {
          const payload = { title: title.input.value.trim(), body: body.input.value.trim() };
          if (!payload.title || !payload.body) throw new Error('Enter a title and message.');
          await request(base + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body: JSON.stringify(payload) });
          await load(); notice.textContent = item ? 'Announcement updated.' : 'Announcement published.';
        }, item ? 'Save changes' : 'Publish');
      }
      const publish = button('Publish announcement', () => compose(), 'primary'); publish.disabled = readOnly;
      const header = el('div', '', 'admin-announcement-header');
      header.append(heading('Announcements', 'Publish updates to the classroom and manage learner comments.'), publish);
      panel.append(header, notice, list);
      async function showComments(item, target, offset = 0) {
        target.replaceChildren(el('p', 'Loading comments…'));
        try {
          const data = await request(studentBase + '/' + item.id + '/comments?offset=' + offset);
          target.replaceChildren();
          if (!data.comments.length) target.append(el('p', 'No comments yet.'));
          for (const comment of data.comments) {
            const row = el('article', '', 'admin-announcement-comment');
            const avatar = el('span', (comment.author || 'Learner').trim().charAt(0).toUpperCase(), 'admin-announcement-avatar');
            avatar.setAttribute('aria-hidden', 'true');
            const content = el('div', '', 'admin-announcement-comment-content');
            content.append(el('strong', comment.author), el('small', new Date(comment.createdAt).toLocaleDateString()), el('p', comment.body, 'student-qa-text'));
            if (comment.reportCount) content.append(el('small', comment.reportCount + ' report(s)', 'admin-announcement-report-count'));
            const remove = button('Delete comment', async () => {
              if (!window.confirm('Delete this comment permanently?')) return;
              try { await request(base + '/' + item.id + '/comments/' + comment.id, { method: 'DELETE' }); await showComments(item, target); }
              catch (error) { notice.textContent = error.message; }
            });
            remove.disabled = readOnly; remove.className = 'admin-announcement-quiet danger';
            row.append(avatar, content, remove); target.append(row);
          }
          if (offset) target.append(button('Previous comments', () => showComments(item, target, Math.max(0, offset - 50))));
          if (data.hasMore) target.append(button('Next comments', () => showComments(item, target, offset + 50)));
        } catch (error) { target.replaceChildren(el('p', error.message), button('Try again', () => showComments(item, target, offset))); }
      }
      async function load() {
        notice.textContent = 'Loading announcements…'; list.replaceChildren();
        try {
          const data = await request(base);
          notice.textContent = '';
          if (!data.announcements.length) list.append(empty('No announcements published yet.'));
          for (const item of data.announcements) {
            const row = el('article', '', 'admin-announcement-card');
            const meta = el('div', '', 'admin-announcement-meta');
            meta.append(el('span', 'Announcement', 'admin-announcement-badge'),
              el('small', item.author + ' · ' + new Date(item.createdAt).toLocaleDateString()));
            row.append(meta, el('h3', item.title), el('p', item.body, 'student-qa-text'));
            const controls = el('div', '', 'admin-announcement-controls');
            const comments = el('div', '', 'admin-announcement-comments'); comments.hidden = true;
            const show = button('Comments (' + item.commentCount + ')', async () => {
              comments.hidden = !comments.hidden;
              show.setAttribute('aria-expanded', String(!comments.hidden));
              if (!comments.hidden) await showComments(item, comments);
            });
            show.setAttribute('aria-expanded', 'false');
            const edit = button('Edit', () => compose(item)); edit.disabled = readOnly; edit.className = 'admin-announcement-quiet';
            const remove = button('Delete', async () => {
              if (!window.confirm('Delete this announcement and all its comments permanently?')) return;
              try { await request(base + '/' + item.id, { method: 'DELETE' }); await load(); notice.textContent = 'Announcement deleted.'; }
              catch (error) { notice.textContent = error.message; }
            }); remove.disabled = readOnly; remove.className = 'admin-announcement-quiet danger';
            controls.append(show, edit, remove);
            if (item.reportCount) {
              const clear = button('Clear reports (' + item.reportCount + ')', async () => {
                try { await request(base + '/' + item.id + '/reports', { method: 'DELETE' }); await load(); }
                catch (error) { notice.textContent = error.message; }
              }); clear.disabled = readOnly; controls.append(clear);
            }
            row.append(controls, comments); list.append(row);
          }
        } catch (error) { notice.textContent = error.message; list.append(button('Try again', load)); }
      }
      await load();
    }
    try {
      if (tab === 'announcements') { await announcements(); return; }
      if (tab === 'student-qa') { await studentQA(); return; }
      if (tab === 'pricing') pricing();
      if (tab === 'curriculum') curriculum();
      if (tab === 'reviews') await reviews();
      if (tab === 'questions') questions();

      if (tab === 'learners') await learners();
      if (tab !== 'learners' && tab !== 'reviews') panel.append(actions, feedback);
    } catch (error) {
      feedback.textContent = error.message;
      feedback.dataset.state = 'error';
      panel.append(feedback);
    } finally {
      cleanWorking = JSON.stringify(working);
    }
  }
  window.CourseWorkspace = { mount };
})();
