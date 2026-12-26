(() => {
  const $ = (id) => document.getElementById(id);
  const prefix = '/api/v1/admin/authoring';
  const login = '/student/html/login.html';
  const status = $('status');
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  function formatUpdated(value) {
    const when = new Date(value);
    const ms = Date.now() - when.getTime();
    if (Number.isNaN(ms)) return '—';
    if (ms >= 0 && ms < 24 * 60 * 60 * 1000) {
      const mins = Math.floor(ms / 60000);
      if (mins < 1) return 'Just now';
      if (mins < 60) return mins === 1 ? '1 min ago' : mins + ' mins ago';
      const hrs = Math.floor(mins / 60);
      return hrs === 1 ? '1 hour ago' : hrs + ' hours ago';
    }
    return shortDate.format(when);
  }
  const slug = (value) => value.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80).replace(/-$/, '');
  const node = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const link = (text, href) => Object.assign(node('a', text), { href });
  const action = (text, fn) => {
    const button = Object.assign(node('button', text), { type: 'button' });
    button.addEventListener('click', async event => { if (button.getAttribute('aria-busy') === 'true') return; const result = fn(event); if (!result || typeof result.then !== 'function') return; button.setAttribute('aria-busy', 'true'); try { await result; } finally { button.removeAttribute('aria-busy'); } });
    return button;
  };
  const courseLink = (id) => '/admin/html/course.html?id=' + encodeURIComponent(id);

  function message(target, text, error = false) {
    target.textContent = text;
    target.dataset.state = error ? 'error' : 'ready';
  }

  async function request(path, options = {}) {
    const client = await window.studentAuthClient;
    if (!client) throw new Error('Authentication is unavailable. Reload to retry.');
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (!data.session) {
      window.location.replace(login);
      throw new Error('Sign-in required.');
    }
    const headers = { Authorization: 'Bearer ' + data.session.access_token };
    if (options.body) headers['Content-Type'] = options.body instanceof Blob ? (options.body.type || 'application/octet-stream') : 'application/json';
    const timeoutSig = AbortSignal.timeout(options.body instanceof Blob ? 300000 : 10000);
    const signal = options.signal && AbortSignal.any ? AbortSignal.any([options.signal, timeoutSig]) : (options.signal || timeoutSig);
    const response = await fetch(path.startsWith('/') ? path : prefix + '/' + path, {
      ...options, headers, signal
    });
    if (response.status === 401) window.location.replace(login);
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) {
      const detail = result.detail;
      throw new Error(typeof detail === 'string' ? detail :
        detail?.map?.((issue) => issue.msg.replace(/^Value error, /, '')).join(' ') || 'The request could not be completed.');
    }
    return result;
  }

  function tableRow(...cells) {
    const row = document.createElement('tr');
    for (const content of cells) row.insertCell().append(content);
    return row;
  }

  async function withSubmit(form, target, task) {
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    button.disabled = true;
    message(target, 'Saving…');
    button.setAttribute('aria-busy', 'true');
    try { await task(); }
    catch (error) { message(target, error.message, true); }
    finally {
      if (target.textContent === 'Saving…') message(target, '');
      button.removeAttribute('aria-busy'); button.disabled = false;
    }
  }

  function wireSlug(form, titleField) {
    const target = form.elements.slug;
    let custom = false;
    target.addEventListener('input', () => { custom = true; });
    form.elements[titleField].addEventListener('input', (event) => {
      if (!custom) target.value = slug(event.target.value);
    });
    return (keep) => { custom = keep; };
  }

  function courses() {
    const form = $('filters');
    const params = new URLSearchParams(location.search);
    form.elements.q.value = params.get('q') || '';
    form.elements.status.value = params.get('status') || '';
    const categorySelect = $('categoryFilter');
    let page = 1;
    let generation = 0;
    let courseCtrl = null;
    let sort = 'updated', direction = 'desc', timer;
    const tabs = [...form.querySelectorAll('[data-status]')];
    const headings = [...document.querySelectorAll('[data-sort]')];
    if (categorySelect) {
      const initialCategory=params.get('category');
      if(initialCategory) categorySelect.add(new Option('Selected category',initialCategory,true,true));
      request('categories').then((cats) => {
        for (const cat of cats) {const option=Array.from(categorySelect.options).find(o=>o.value===cat.id);if(option)option.textContent=`${cat.name} (${cat.courseCount})`;else categorySelect.add(new Option(`${cat.name} (${cat.courseCount})`, cat.id));}
        if (params.get('category')) categorySelect.value = params.get('category');
      }).catch(() => {});
      categorySelect.addEventListener('change', () => { page = 1; load(); });
    }
    function syncControls() {
      tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.status === form.elements.status.value)));
      headings.forEach(th => {
        const active = th.dataset.sort === sort;
        th.setAttribute('aria-sort', active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none');
        th.querySelector('span').textContent = active ? (direction === 'asc' ? ' ↑' : ' ↓') : ' ↕';
      });
    }
    function courseCell(course) {
      const box = link('', courseLink(course.id));
      box.className = 'course-list-name';
      const cover = node('span', '');
      cover.className = 'course-list-cover';
      cover.style.setProperty('--cover-hue', String([...course.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 360));
      if (/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(course.cover || '')) {
        const img = document.createElement('img'); img.src = course.cover; img.alt = '';
        img.addEventListener('error', () => img.remove()); cover.append(img);
      }
      const label = node('div', '');
      const title = node('strong', course.title);
      label.append(title, node('small', '/' + course.slug));
      box.append(cover, label);
      return box;
    }
    async function load(animateSort = false) {
      const current = ++generation;
      if (courseCtrl) courseCtrl.abort();
      courseCtrl = new AbortController();
      message(status, 'Loading courses…');
      const query = new URLSearchParams(new FormData(form));
      query.set('page', page);
      query.set('sort', sort); query.set('direction', direction);
      syncControls();
      try {
        const result = await request('courses?' + query, { signal: courseCtrl.signal });
        if (current !== generation) return;
        const update = () => $('rows').replaceChildren(...result.courses.map((course) =>
          (() => {
            const badge = node('span', course.status);
            badge.className = 'course-status-badge'; badge.dataset.status = course.status;
            // FIX: COURSE-RATING — use a dash for courses without ratings.
            const rating = course.averageRating == null ? '-' : '★ ' + Number(course.averageRating).toFixed(1);
            const price = course.access === 'free' ? 'Free' : Number(course.price) > 0 ? '₹' + Number(course.price).toLocaleString('en-IN') : 'Not set';
            const updated = node('span', formatUpdated(course.updatedAt));
            const fullDate = new Date(course.updatedAt);
            if (!Number.isNaN(fullDate.getTime())) updated.title = date.format(fullDate);
            const row = tableRow(courseCell(course), badge, course.access === 'paid' ? 'Paid' : 'Free',
              String(course.lessonCount), String(course.learnerCount), rating, price, updated);
            row.dataset.motionKey = course.id; return row;
          })()));
        if (animateSort && window.portalPolish) window.portalPolish.reorder($('rows'), update); else update();
        $('listing').hidden = result.courses.length === 0;
        $('pagination').hidden = result.total <= 25;
        $('previous').disabled = page <= 1;
        $('next').disabled = page * 25 >= result.total;
        $('page-count').textContent = 'Page ' + page;
        message(status, result.total ? '' : 'No courses match these filters.');
        status.hidden = result.total > 0;
        if (!status.hidden) window.portalPolish?.empty(status);
      } catch (error) {
        if (error?.name !== 'AbortError' && current === generation) message(status, error.message, true);
      }
    }
    headings.forEach(th => {
      const button = action(th.textContent, () => {
        direction = sort === th.dataset.sort && direction === 'asc' ? 'desc' : 'asc';
        sort = th.dataset.sort; page = 1; load(true);
      });
      button.append(node('span', ' ↕')); th.replaceChildren(button);
    });
    tabs.forEach(tab => tab.addEventListener('click', () => {
      form.elements.status.value = tab.dataset.status; page = 1; load();
    }));
    form.elements.q.addEventListener('input', () => {
      clearTimeout(timer); timer = setTimeout(() => { page = 1; load(); }, 250);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      page = 1;
      history.replaceState(null, '', '?' + new URLSearchParams(new FormData(form)));
      load();
    });
    $('previous').addEventListener('click', () => { page--; load(); });
    $('next').addEventListener('click', () => { page++; load(); });
    return load();
  }

  async function information() {
    const form = $('details');
    const id = new URLSearchParams(location.search).get('id');
    function mediaUploadPath(endpoint, name) {
      const course = id || slug(form.elements.slug.value || form.elements.title.value);
      if (!course) throw new Error('Enter a course title before uploading images.');
      return endpoint + '?' + new URLSearchParams({ course, name });
    }
    const resetSlug = wireSlug(form, 'title');
    const [categories, course] = await Promise.all([
      request('categories'),
      id ? request('/api/v1/admin/courses/' + encodeURIComponent(id)) : Promise.resolve(null)
    ]);
    const values = course?.draft || {};

    // Searchable Language Dropdown
    const LANGUAGES = [
      ['en', 'English (en)'], ['hi', 'Hindi (hi)'], ['ta', 'Tamil (ta)'], ['te', 'Telugu (te)'],
      ['kn', 'Kannada (kn)'], ['ml', 'Malayalam (ml)'], ['mr', 'Marathi (mr)'], ['bn', 'Bengali (bn)'],
      ['gu', 'Gujarati (gu)'], ['es', 'Spanish (es)'], ['fr', 'French (fr)'], ['de', 'German (de)'],
      ['ja', 'Japanese (ja)'], ['zh', 'Chinese (zh)'], ['ar', 'Arabic (ar)']
    ];
    const langSearch = $('language-search');
    const langSelect = $('language-select');
    const initialLang = values.language || 'en';
    function drawLanguages(query = '') {
      const q = query.trim().toLowerCase();
      const current = langSelect.value || initialLang;
      const list = LANGUAGES.filter(([code, label]) => !q || code.includes(q) || label.toLowerCase().includes(q));
      if (current && !list.some(([c]) => c === current)) {
        list.unshift([current, current]);
      }
      langSelect.replaceChildren(...list.map(([code, label]) => new Option(label, code, false, code === current)));
    }
    drawLanguages();
    langSelect.value = initialLang;
    langSearch?.addEventListener('input', () => drawLanguages(langSearch.value));

    form.elements.projectOverview.value = values.projectOverview || '';
    form.elements.relatedMode.value = values.relatedMode || (values.relatedCourses?.length ? 'manual' : 'automatic');
    let faqItems = (values.faqs || []).map((item) => ({ ...item, _open: false }));
    let relatedIds = [...new Set(values.relatedCourses || [])];
    let projectItems = Array.isArray(values.projects) && values.projects.length
      ? values.projects.map((p) => ({ id: p.id || crypto.randomUUID(), title: p.title || '', description: p.description || '', image: p.image || '', _open: false }))
      : (values.projectOverview || (values.projectImages || []).length
          ? [{
              id: crypto.randomUUID(),
              title: 'Course Project',
              description: values.projectOverview || '',
              image: (values.projectImages || [])[0] || '',
              _open: false
            }]
          : []);
    const visMap = {
      outcomes: true, description: true, requirements: true, audience: true,
      topics: true, projects: true, faqs: true, ...(values.sectionVisibility || {})
    };
    document.querySelectorAll('[data-vis]').forEach((cb) => {
      cb.checked = visMap[cb.dataset.vis] !== false;
      const lbl = cb.parentElement?.querySelector('.ce-switch-state');
      if (lbl) lbl.textContent = cb.checked ? 'On' : 'Off';
      cb.addEventListener('change', () => {
        if (lbl) lbl.textContent = cb.checked ? 'On' : 'Off';
      });
    });

    const faqBox = $('information-faqs');
    const relatedBox = $('information-related');
    const relatedSearch = $('related-search');
    const relatedPicker = $('related-catalog-picker');
    let publishedChoices = [];

    function drawFaqs() {
      faqBox.replaceChildren();
      faqItems.forEach((item, index) => {
        const card = node('div', '');
        card.className = 'ce-accordion-item';
        const head = node('div', '');
        head.className = 'ce-accordion-head';
        const titleBtn = action(item.question?.trim() || `FAQ ${index + 1}`, () => {
          item._open = !item._open;
          drawFaqs();
        });
        titleBtn.className = 'ce-accordion-toggle';
        titleBtn.setAttribute('aria-expanded', String(Boolean(item._open)));

        const ctrls = node('div', '');
        ctrls.className = 'repeat-controls';
        const up = action('↑', () => { [faqItems[index - 1], faqItems[index]] = [faqItems[index], faqItems[index - 1]]; drawFaqs(); markDirty(); });
        up.disabled = index === 0; up.setAttribute('aria-label', 'Move FAQ up');
        const down = action('↓', () => { [faqItems[index + 1], faqItems[index]] = [faqItems[index], faqItems[index + 1]]; drawFaqs(); markDirty(); });
        down.disabled = index === faqItems.length - 1; down.setAttribute('aria-label', 'Move FAQ down');
        const remove = action('×', () => { faqItems.splice(index, 1); drawFaqs(); markDirty(); });
        remove.setAttribute('aria-label', 'Remove FAQ');
        ctrls.append(up, down, remove);
        head.append(titleBtn, ctrls);

        const body = node('div', '');
        body.className = 'ce-accordion-body';
        body.hidden = !item._open;
        const question = document.createElement('input');
        question.value = item.question;
        question.placeholder = 'Question';
        question.setAttribute('aria-label', 'FAQ question ' + (index + 1));
        question.maxLength = 200;
        const answer = document.createElement('textarea');
        answer.value = item.answer;
        answer.placeholder = 'Answer';
        answer.setAttribute('aria-label', 'FAQ answer ' + (index + 1));
        answer.maxLength = 2000;
        answer.rows = 3;
        question.addEventListener('input', () => {
          item.question = question.value;
          titleBtn.textContent = item.question.trim() || `FAQ ${index + 1}`;
        });
        answer.addEventListener('input', () => { item.answer = answer.value; });
        body.append(question, answer);
        card.append(head, body);
        faqBox.append(card);
      });
    }
    $('add-faq').addEventListener('click', () => {
      if (faqItems.length < 20) { faqItems.push({ question: '', answer: '', _open: true }); drawFaqs(); markDirty(); }
    });
    drawFaqs();

    function drawRelated() {
      relatedBox.hidden = form.elements.relatedMode.value !== 'manual';
      const q = (relatedSearch?.value || '').trim().toLowerCase();
      const available = publishedChoices.filter((item) => item.id !== id && !relatedIds.includes(item.id) && (!q || item.title.toLowerCase().includes(q)));
      relatedPicker.replaceChildren();
      available.slice(0, 12).forEach((item) => {
        const card = node('div', '');
        card.className = 'ce-related-choice-row';
        if (item.cover) {
          const thumb = document.createElement('img');
          thumb.src = item.cover;
          thumb.alt = '';
          thumb.className = 'ce-related-thumb';
          card.append(thumb);
        }
        const label = node('span', item.title);
        const addBtn = action('+ Add', () => {
          if (relatedIds.length < 20) { relatedIds.push(item.id); drawRelated(); markDirty(); }
        });
        card.append(label, addBtn);
        relatedPicker.append(card);
      });
      if (!available.length) relatedPicker.append(node('p', publishedChoices.length ? 'No matching published courses.' : 'Loading published courses…'));

      const selected = $('related-selection');
      selected.replaceChildren();
      relatedIds.forEach((courseId, index) => {
        const match = publishedChoices.find((item) => item.id === courseId);
        const row = node('div', '');
        row.className = 'repeat-row';
        const left = node('div', '');
        left.className = 'ce-related-selected-info';
        if (match?.cover) {
          const thumb = document.createElement('img');
          thumb.src = match.cover;
          thumb.alt = '';
          thumb.className = 'ce-related-thumb';
          left.append(thumb);
        }
        left.append(node('span', match?.title || courseId));
        const controls = node('div', '');
        controls.className = 'repeat-controls';
        for (const [label, delta] of [['↑', -1], ['↓', 1]]) {
          const move = action(label, () => {
            const next = index + delta;
            [relatedIds[index], relatedIds[next]] = [relatedIds[next], relatedIds[index]];
            drawRelated();
            markDirty();
          });
          move.disabled = index + delta < 0 || index + delta >= relatedIds.length;
          move.setAttribute('aria-label', delta < 0 ? 'Move course up' : 'Move course down');
          controls.append(move);
        }
        controls.append(action('×', () => { relatedIds.splice(index, 1); drawRelated(); markDirty(); }));
        row.append(left, controls);
        selected.append(row);
      });
    }
    form.elements.relatedMode.addEventListener('change', drawRelated);
    relatedSearch?.addEventListener('input', drawRelated);
    drawRelated();
    (async () => {
      for (let page = 1; ; page++) {
        const result = await request('courses?status=published&page=' + page);
        publishedChoices.push(...result.courses);
        if (publishedChoices.length >= result.total || !result.courses.length) break;
      }
      drawRelated();
    })().catch(() => {});

    for (const field of ['title', 'slug', 'subtitle', 'intro', 'description', 'accessDays', 'level']) {
      form.elements[field].value = values[field] ?? (field === 'slug' ? (id || '') : '');
    }
    form.elements.title.value ||= values.title || '';
    form.elements.access.value = values.access === 'paid' ? 'paid' : 'free';
    form.elements.enrollment.value = ['closed', 'coming-soon'].includes(values.enrollment) ? values.enrollment : 'open';
    form.elements.accessPeriod.value = values.accessPeriod === 'limited' ? 'limited' : 'lifetime';
    form.elements.certificateEnabled.checked = Boolean(values.completion?.certificate);
    form.elements.featured.checked = Boolean(values.featured);
    resetSlug(Boolean(id));
    const categoryOrder = [...(values.categoryIds || [])];
    const categorySummary = document.createElement('p');
    categorySummary.className = 'category-selection-summary';
    categorySummary.setAttribute('role','status');
    $('category-options').after(categorySummary);
    function syncCategories() {
      const inputs = [...$('category-options').querySelectorAll('input')];
      inputs.forEach(input => {
        input.disabled = !input.checked && categoryOrder.length >= 10;
        input.closest('label').classList.toggle('is-selected',input.checked);
        input.closest('label').classList.toggle('is-primary',input.value === categoryOrder[0]);
      });
      categorySummary.textContent = categoryOrder.length
        ? categoryOrder.length + ' of 10 selected · First category sets the cover colours.'
        : 'No categories selected.';
    }
    $('category-options').replaceChildren(...(categories.length ? categories.map((category) => {
      const label = node('label', '');
      label.className = 'check';
      const input = Object.assign(document.createElement('input'), {
        type: 'checkbox', name: 'categoryIds', value: category.id, checked: values.categoryIds?.includes(category.id)
      });
      input.addEventListener('change', () => {
        const index = categoryOrder.indexOf(input.value);
        if (input.checked && index < 0 && categoryOrder.length < 10) categoryOrder.push(input.value);
        else if (!input.checked && index >= 0) categoryOrder.splice(index,1);
        else if (input.checked && index < 0) input.checked = false;
        syncCategories();
      });
      label.append(input, category.name);
      return label;
    }) : [node('p', 'No categories yet.')]));
    syncCategories();

    const repeat = (key, list, fieldName) => {
      const source = Array.isArray(values[key]) ? values[key] : typeof values[key] === 'string' ? values[key].split('\n') : [];
      let valuesList = source.filter((item) => typeof item === 'string' && item.trim()).slice(0, 30);
      const target = $(list);
      function draw() {
        target.replaceChildren(...valuesList.map((value, index) => {
          const row = node('div', '');
          row.className = 'repeat-row';
          const input = document.createElement('input');
          input.type = 'text';
          input.value = value;
          input.maxLength = key === 'topics' ? 60 : 240;
          input.className = 'ce-repeat-edit';
          input.addEventListener('input', () => { valuesList[index] = input.value; markDirty(); });
          const controls = node('div', '');
          controls.className = 'repeat-controls';
          const move = (delta) => {
            const next = index + delta;
            if (next < 0 || next >= valuesList.length) return;
            [valuesList[index], valuesList[next]] = [valuesList[next], valuesList[index]];
            draw();
            markDirty();
          };
          const up = action('↑', () => move(-1)); up.setAttribute('aria-label', 'Move up'); up.disabled = index === 0;
          const down = action('↓', () => move(1)); down.setAttribute('aria-label', 'Move down'); down.disabled = index === valuesList.length - 1;
          const remove = action('×', () => { valuesList.splice(index, 1); draw(); markDirty(); }); remove.setAttribute('aria-label', 'Remove');
          controls.append(up, down, remove);
          row.append(input, controls);
          return row;
        }));
      }
      $('add-' + fieldName).addEventListener('click', () => {
        const input = $(fieldName + '-input');
        const value = input.value.trim();
        if (!value || valuesList.length >= 30) return;
        valuesList.push(value);
        input.value = '';
        draw();
        markDirty();
        input.focus();
      });
      return { draw, get: () => valuesList.map((v) => v.trim()).filter(Boolean) };
    };
    const outcomes = repeat('outcomes', 'outcome-list', 'outcome');
    const requirements = repeat('requirements', 'requirement-list', 'requirement');
    const audience = repeat('audience', 'audience-list', 'audience');

    // Compact removable tags for Related topics
    let topicTags = (Array.isArray(values.topics) ? values.topics : []).filter((t) => typeof t === 'string' && t.trim()).slice(0, 25);
    const topicListEl = $('topic-list');
    function drawTopics() {
      topicListEl.replaceChildren();
      topicTags.forEach((tag, idx) => {
        const pill = node('span', '');
        pill.className = 'ce-tag-pill';
        pill.append(node('span', tag));
        const rm = action('×', () => { topicTags.splice(idx, 1); drawTopics(); markDirty(); });
        rm.setAttribute('aria-label', 'Remove topic ' + tag);
        pill.append(rm);
        topicListEl.append(pill);
      });
    }
    $('add-topic').addEventListener('click', () => {
      const inp = $('topic-input');
      const v = inp.value.trim();
      if (!v || topicTags.length >= 25 || topicTags.some((t) => t.toLowerCase() === v.toLowerCase())) return;
      topicTags.push(v);
      inp.value = '';
      drawTopics();
      markDirty();
      inp.focus();
    });
    const topics = { draw: drawTopics, get: () => topicTags };
    outcomes.draw(); requirements.draw(); audience.draw(); topics.draw();

    // Structured Practical Projects & Exercises
    const projectsListEl = $('projects-list');
    const projImgFile = $('project-image-file');
    const projImgStatus = $('project-image-status');
    let pendingProjectUploadIdx = -1;

    function drawProjects() {
      projectsListEl.replaceChildren();
      projectItems.forEach((proj, index) => {
        const card = node('div', '');
        card.className = 'ce-accordion-item';
        const head = node('div', '');
        head.className = 'ce-accordion-head';
        const titleBtn = action(proj.title?.trim() || `Project ${index + 1}`, () => {
          proj._open = !proj._open;
          drawProjects();
        });
        titleBtn.className = 'ce-accordion-toggle';
        titleBtn.setAttribute('aria-expanded', String(Boolean(proj._open)));

        const ctrls = node('div', '');
        ctrls.className = 'repeat-controls';
        const up = action('↑', () => { [projectItems[index - 1], projectItems[index]] = [projectItems[index], projectItems[index - 1]]; drawProjects(); markDirty(); });
        up.disabled = index === 0;
        const down = action('↓', () => { [projectItems[index + 1], projectItems[index]] = [projectItems[index], projectItems[index + 1]]; drawProjects(); markDirty(); });
        down.disabled = index === projectItems.length - 1;
        const rm = action('×', () => { projectItems.splice(index, 1); drawProjects(); markDirty(); });
        ctrls.append(up, down, rm);
        head.append(titleBtn, ctrls);

        const body = node('div', '');
        body.className = 'ce-accordion-body';
        body.hidden = !proj._open;
        const pTitle = document.createElement('input');
        pTitle.type = 'text';
        pTitle.maxLength = 140;
        pTitle.placeholder = 'Project title';
        pTitle.value = proj.title;
        pTitle.addEventListener('input', () => {
          proj.title = pTitle.value;
          titleBtn.textContent = proj.title.trim() || `Project ${index + 1}`;
          markDirty();
        });
        const pDesc = document.createElement('textarea');
        pDesc.rows = 3;
        pDesc.maxLength = 2000;
        pDesc.placeholder = 'Describe what learners build or practice in this project';
        pDesc.value = proj.description;
        pDesc.addEventListener('input', () => { proj.description = pDesc.value; markDirty(); });

        const imgRow = node('div', '');
        imgRow.className = 'ce-proj-img-row';
        if (proj.image) {
          const thumb = document.createElement('img');
          thumb.src = proj.image;
          thumb.alt = proj.title || 'Project showcase';
          thumb.className = 'ce-proj-thumb';
          const rmImg = action('Remove image', () => { proj.image = ''; drawProjects(); markDirty(); });
          imgRow.append(thumb, rmImg);
        } else {
          const upImg = action('Upload showcase image', () => {
            pendingProjectUploadIdx = index;
            projImgFile.click();
          });
          imgRow.append(upImg);
        }

        body.append(pTitle, pDesc, imgRow);
        card.append(head, body);
        projectsListEl.append(card);
      });
    }
    drawProjects();
    $('add-project').addEventListener('click', () => {
      if (projectItems.length < 20) {
        projectItems.push({ id: crypto.randomUUID(), title: '', description: '', image: '', _open: true });
        drawProjects();
        markDirty();
      }
    });
    projImgFile.addEventListener('change', async () => {
      const f = projImgFile.files[0];
      projImgFile.value = '';
      const idx = pendingProjectUploadIdx;
      pendingProjectUploadIdx = -1;
      if (!f || idx < 0 || !projectItems[idx]) return;
      message(projImgStatus, 'Uploading project image…');
      try {
        const res = await request(mediaUploadPath('course-image', projectItems[idx].title || f.name), { method: 'POST', body: f });
        projectItems[idx].image = res.url;
        drawProjects();
        markDirty();
        message(projImgStatus, 'Project image added.');
      } catch (err) {
        message(projImgStatus, err.message, true);
      }
    });

    // Cover image, positioning & 16:9 crop
    const cover = $('cover-preview');
    const choose = $('choose-cover');
    const cropBtn = $('crop-cover');
    const file = $('cover-file');
    const remove = $('remove-cover');
    const posControls = $('cover-pos-controls');
    const posX = $('cover-pos-x');
    const posY = $('cover-pos-y');
    const coverStatus = $('cover-status');
    const save = form.querySelector('[type=submit]');
    let coverValue = values.featuredImage || '';
    let coverChanged = false;
    const posMatch = /^(\d{1,3})%\s+(\d{1,3})%$/.exec(values.coverPosition || '');
    posX.value = posMatch ? posMatch[1] : '50';
    posY.value = posMatch ? posMatch[2] : '50';

    function applyCoverPos() {
      cover.style.objectPosition = `${posX.value}% ${posY.value}%`;
    }
    posX.addEventListener('input', () => { applyCoverPos(); markDirty(); });
    posY.addEventListener('input', () => { applyCoverPos(); markDirty(); });

    function showCover() {
      const source = coverChanged ? coverValue : (coverValue || values.catalogueImage || '');
      const usable = source.startsWith('https://') || /^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(source);
      $('cover-title').textContent = form.elements.title.value.trim() || 'Untitled course';
      cover.hidden = !usable;
      $('cover-fallback').hidden = usable;
      posControls.hidden = !usable;
      if (!usable) posControls.open = false;
      cropBtn.hidden = !usable;
      if (usable) {
        if (cover.getAttribute('src') !== source) cover.src = source;
        cover.alt = form.elements.title.value.trim() + ' course cover';
        applyCoverPos();
      } else {
        cover.removeAttribute('src');
      }
      choose.textContent = source ? 'Replace cover' : 'Upload cover';
      remove.hidden = !source;
    }

    cropBtn.addEventListener('click', async () => {
      if (!cover.naturalWidth || !cover.naturalHeight) return;
      if (!posControls.open) { posControls.open = true; cropBtn.textContent = 'Apply crop'; return; }
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      const targetRatio = 16 / 9;
      const imgRatio = cover.naturalWidth / cover.naturalHeight;
      let sx = 0, sy = 0, sw = cover.naturalWidth, sh = cover.naturalHeight;
      if (imgRatio > targetRatio) {
        sw = cover.naturalHeight * targetRatio;
        sx = (cover.naturalWidth - sw) * (Number(posX.value) / 100);
      } else if (imgRatio < targetRatio) {
        sh = cover.naturalWidth / targetRatio;
        sy = (cover.naturalHeight - sh) * (Number(posY.value) / 100);
      }
      ctx.drawImage(cover, sx, sy, sw, sh, 0, 0, 1280, 720);
      message(coverStatus, 'Applying 16:9 crop…');
      canvas.toBlob(async (blob) => {
        if (!blob) return;
        try {
          const uploaded = await request(mediaUploadPath('course-cover', 'course-cover'), { method: 'POST', body: blob });
          coverValue = uploaded.featuredImage;
          coverChanged = true;
          posX.value = '50';
          posY.value = '50';
          showCover();
          markDirty();
          posControls.open = false; cropBtn.textContent = 'Edit image';
          message(coverStatus, 'Cropped widescreen cover ready. Save draft to keep.');
        } catch (err) {
          message(coverStatus, err.message, true);
        }
      }, 'image/jpeg', 0.9);
    });

    posControls.addEventListener('toggle', () => { cropBtn.textContent = posControls.open ? 'Apply crop' : 'Edit image'; });
    cover.addEventListener('error', () => {
      cover.hidden = true;
      $('cover-fallback').hidden = false;
    });
    form.elements.title.addEventListener('input', showCover);
    choose.addEventListener('click', () => file.click());
    remove.addEventListener('click', () => {
      coverValue = '';
      coverChanged = true;
      showCover();
      message(coverStatus, 'Cover removed from this draft. Save to keep the change.');
    });
    file.addEventListener('change', async () => {
      const image = file.files[0];
      file.value = '';
      if (!image || save.disabled) return;
      save.disabled = choose.disabled = remove.disabled = true;
      message(coverStatus, 'Uploading cover…');
      try {
        if (image.size > 8 * 1024 * 1024) throw new Error('Choose an image under 8 MB.');
        const uploaded = await request(mediaUploadPath('course-cover', 'course-cover'), { method: 'POST', body: image });
        coverValue = uploaded.featuredImage;
        coverChanged = true;
        showCover();
        message(coverStatus, 'Cover ready. Save the draft to keep it.');
      } catch (error) {
        message(coverStatus, error.message, true);
      } finally {
        save.disabled = choose.disabled = remove.disabled = false;
      }
    });
    showCover();
    let workspaceDirty = false;
    let cleanSnapshot = '';
    const getInfoSnapshot = () => {
      const data = new FormData(form);
      const vis = {};
      document.querySelectorAll('[data-vis]').forEach((cb) => { vis[cb.dataset.vis] = cb.checked; });
      return JSON.stringify({
        title: form.elements.title.value,
        subtitle: form.elements.subtitle.value,
        intro: form.elements.intro.value,
        slug: form.elements.slug.value,
        level: form.elements.level.value,
        language: langSelect.value,
        featured: form.elements.featured.checked,
        coverChanged,
        coverPosition: `${posX.value}% ${posY.value}%`,
        categoryIds: categoryOrder.filter(id => data.getAll('categoryIds').includes(id)),
        description: form.elements.description.value,
        outcomes: outcomes.get(),
        requirements: requirements.get(),
        audience: audience.get(),
        topics: topics.get(),
        projects: projectItems.map(({ id: pid, title, description: pd, image }) => ({ id: pid, title, description: pd, image })),
        faqs: faqItems.map(({ question, answer }) => ({ question, answer })),
        relatedMode: form.elements.relatedMode.value,
        relatedCourses: relatedIds,
        vis
      });
    };
    let dirty = false;
    const syncDirty = () => {
      dirty = workspaceDirty || (cleanSnapshot !== '' && getInfoSnapshot() !== cleanSnapshot);
      $('discard-details').disabled = !dirty;
    };
    const markDirty = (fromWorkspace) => {
      if (typeof fromWorkspace === 'boolean') workspaceDirty = fromWorkspace;
      syncDirty();
    };
    form.addEventListener('input', () => syncDirty());
    form.addEventListener('change', () => syncDirty());
    form.addEventListener('click', (event) => {
      if (event.target.closest('.repeat-add button, .repeat-controls button, #remove-cover')) syncDirty();
    });
    window.UnsavedChanges.register(() => dirty);
    $('discard-details').disabled = true;
    const updateDiscard = syncDirty;
    $('discard-details').onclick = async () => {
      if (dirty && await window.UnsavedChanges.confirm({
        title: 'Discard changes?', message: 'Your unsaved course changes will be lost.', confirmLabel: 'Discard changes'
      })) {
        dirty = false;
        workspaceDirty = false;
        window.UnsavedChanges.allowNavigation();
        location.reload();
      }
    };
    $('course-state').textContent = course?.status === 'published' ? 'Published course · editing private draft' :
      course?.status === 'archived' ? 'Archived course · read only' : 'Private draft';
    $('editor-title').textContent = values.title || 'New course';
    $('editor-address').textContent = values.slug ? '/' + values.slug : '';
    $('status-badge').textContent = course?.status === 'published' ? 'Published' : course?.status === 'archived' ? 'Archived' : 'Draft';
    $('status-summary').textContent = course?.status === 'published' ? 'Published course · edits are saved as a private draft' :
      course?.status === 'archived' ? 'Archived · read only' : 'Private draft · not published';
    const refreshChecks = () => {
      const curr = Array.isArray(values.curriculum) ? values.curriculum : [];
      const allLessons = curr.flatMap((m) => m?.lessons || []);
      const priceOk = values.access !== 'paid' || (Number(values.price) > 0 && (!values.compareAtPrice || Number(values.compareAtPrice) > Number(values.price)));
      const previewsOk = allLessons.filter((l) => l.sample).every((l) => l.type !== 'exam');
      const certOk = !values.completion?.certificate || allLessons.length > 0;
      const checks = {
        title: Boolean(form.elements.title.value.trim()),
        intro: Boolean(form.elements.intro.value.trim()),
        cover: true,
        pricing: priceOk,
        curriculum: allLessons.length > 0,
        previews: previewsOk,
        certificate: certOk
      };
      document.querySelectorAll('[data-check]').forEach((item) => {
        item.dataset.complete = String(checks[item.dataset.check]);
        if (!item.querySelector('.check-mark')) item.prepend(Object.assign(node('span', checks[item.dataset.check] ? '✓' : '○'), { className: 'check-mark', 'aria-hidden': 'true' }));
        item.querySelector('.check-mark').textContent = checks[item.dataset.check] ? '✓' : '○';
      });
      $('editor-title').textContent = form.elements.title.value.trim() || 'New course';
      $('editor-address').textContent = form.elements.slug.value.trim() ? '/' + form.elements.slug.value.trim() : '';
    };
    for (const field of ['title', 'intro', 'slug']) form.elements[field].addEventListener('input', refreshChecks);
    refreshChecks();

    // CMS-style WYSIWYG Rich-Text Editor
    const write = $('description-write'), previewTab = $('description-preview-tab'), description = form.elements.description;
    const rteEditor = $('rte-editor'), rteBlock = $('rte-block'), rteWords = $('rte-word-count'), rteWrap = $('ce-rte');

    function markdownToHtml(md) {
      if (!md) return '';
      if (/<[a-zA-Z][^>]*>/.test(md)) return md;
      const out = [];
      let listType = null;
      let inCode = false;
      let codeBuf = [];
      for (const line of md.split(/\r?\n/)) {
        if (line.trim().startsWith('```')) {
          if (inCode) {
            out.push(`<pre><code>${codeBuf.join('\n').replace(/</g, '&lt;')}</code></pre>`);
            inCode = false; codeBuf = [];
          } else {
            if (listType) { out.push(`</${listType}>`); listType = null; }
            inCode = true;
          }
          continue;
        }
        if (inCode) { codeBuf.push(line); continue; }
        const h = /^(#{1,3})\s+(.+)$/.exec(line);
        const li = /^([-*]|\d+\.)\s+(.+)$/.exec(line);
        if (li) {
          const nextType = /\d/.test(li[1]) ? 'ol' : 'ul';
          if (listType !== nextType) {
            if (listType) out.push(`</${listType}>`);
            listType = nextType;
            out.push(`<${listType}>`);
          }
          out.push(`<li>${li[2]}</li>`);
          continue;
        }
        if (listType) { out.push(`</${listType}>`); listType = null; }
        if (h) { out.push(`<h${Math.min(3, Math.max(2, h[1].length))}>${h[2]}</h${Math.min(3, Math.max(2, h[1].length))}>`); }
        else if (line.trim()) {
          const fmt = line
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>')
            .replace(/`([^`]+)`/g, '<code>$1</code>');
          out.push(`<p>${fmt}</p>`);
        }
      }
      if (listType) out.push(`</${listType}>`);
      return out.join('');
    }

    function syncRteToField() {
      const html = rteEditor.innerHTML.trim();
      description.value = html === '<br>' || html === '<p><br></p>' ? '' : html;
      const text = (rteEditor.innerText || '').trim();
      const words = text ? text.split(/\s+/).length : 0;
      rteWords.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    }

    rteEditor.innerHTML = markdownToHtml(values.description || '');
    syncRteToField();
    cleanSnapshot = getInfoSnapshot();
    syncDirty();
    function updateRteToolbarState() {
      if (rteEditor.hidden) return;
      document.querySelectorAll('[data-rte]').forEach((btn) => {
        const cmd = btn.dataset.rte;
        if (['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList'].includes(cmd)) {
          try { btn.setAttribute('aria-pressed', String(document.queryCommandState(cmd))); } catch { /* ignore */ }
        }
      });
    }
    rteEditor.addEventListener('keyup', updateRteToolbarState);
    rteEditor.addEventListener('mouseup', updateRteToolbarState);
    rteEditor.addEventListener('input', () => { syncRteToField(); syncDirty(); updateRteToolbarState(); });
    rteBlock.addEventListener('change', () => {
      document.execCommand('formatBlock', false, rteBlock.value);
      rteEditor.focus();
      syncRteToField();
      markDirty();
    });
    document.querySelectorAll('[data-rte]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.execCommand(btn.dataset.rte, false, null);
        rteEditor.focus();
        syncRteToField();
        markDirty();
      });
    });
    $('rte-link')?.addEventListener('click', () => {
      const url = window.prompt('Enter URL (https://...)');
      if (url && /^https?:\/\//i.test(url.trim())) {
        document.execCommand('createLink', false, url.trim());
        rteEditor.focus();
        syncRteToField();
        markDirty();
      }
    });
    $('rte-inline-code')?.addEventListener('click', () => {
      const sel = window.getSelection()?.toString() || 'code';
      document.execCommand('insertHTML', false, `<code>${sel.replace(/</g, '&lt;')}</code>`);
      rteEditor.focus();
      syncRteToField();
      markDirty();
    });
    $('rte-code-block')?.addEventListener('click', () => {
      const sel = window.getSelection()?.toString() || '// code';
      document.execCommand('insertHTML', false, `<pre><code>${sel.replace(/</g, '&lt;')}</code></pre><p><br></p>`);
      rteEditor.focus();
      syncRteToField();
      markDirty();
    });
    $('rte-expand')?.addEventListener('click', (e) => {
      const expanded = rteWrap.classList.toggle('is-expanded');
      e.currentTarget.setAttribute('aria-pressed', String(expanded));
      e.currentTarget.textContent = expanded ? 'Collapse' : 'Expand';
    });

    const rtImgFile = $('rt-image-file');
    $('rt-insert-image')?.addEventListener('click', () => rtImgFile.click());
    rtImgFile?.addEventListener('change', async () => {
      const f = rtImgFile.files[0];
      rtImgFile.value = '';
      if (!f) return;
      try {
        const res = await request(mediaUploadPath('course-image', 'description-' + f.name), { method: 'POST', body: f });
        rteEditor.focus();
        document.execCommand('insertHTML', false, `<p><img src="${res.url}" alt="Course illustration"></p>`);
        syncRteToField();
        markDirty();
      } catch (err) {
        message($('save-status'), err.message, true);
      }
    });

    write.addEventListener('click', () => {
      rteEditor.hidden = false;
      $('description-preview').hidden = true;
      write.setAttribute('aria-pressed', 'true');
      previewTab.setAttribute('aria-pressed', 'false');
    });
    previewTab.addEventListener('click', () => {
      syncRteToField();
      $('description-preview').innerHTML = description.value || '<p class="muted">Nothing written yet.</p>';
      rteEditor.hidden = true;
      $('description-preview').hidden = false;
      previewTab.setAttribute('aria-pressed', 'true');
      write.setAttribute('aria-pressed', 'false');
    });
    if (course?.status === 'archived') {
      rteEditor.contentEditable = 'false';
      for (const control of form.elements) control.disabled = true;
    }
    let revision = course?.revision || 0;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      syncRteToField();
      withSubmit(form, $('save-status'), async () => {
        const data = new FormData(form);
        const sectionVisibility = {};
        document.querySelectorAll('[data-vis]').forEach((cb) => { sectionVisibility[cb.dataset.vis] = cb.checked; });
        const cleanProjects = projectItems
          .filter((p) => p.title && p.title.trim())
          .map(({ id: pid, title, description: pdesc, image }) => ({ id: pid, title: title.trim(), description: (pdesc || '').trim(), image: image || '' }));
        const body = {
          ...Object.fromEntries(data),
          revision,
          coverChanged,
          featuredImage: coverChanged ? coverValue : '',
          coverPosition: `${posX.value}% ${posY.value}%`,
          imageAlt: coverChanged && coverValue ? String(data.get('title')).trim() + ' course cover' : '',
          faqs: faqItems.map(({ question, answer }) => ({ question, answer })).filter((f) => f.question.trim() && f.answer.trim()),
          relatedCourses: relatedIds,
          outcomes: outcomes.get(),
          audience: audience.get(),
          requirements: requirements.get().join('\n'),
          topics: topics.get(),
          projects: cleanProjects,
          projectOverview: cleanProjects[0]?.description || '',
          projectImages: cleanProjects.map((p) => p.image).filter(Boolean),
          sectionVisibility,
          completion: values.completion || { quizzes: true, exam: true, certificate: false },
          featured: form.elements.featured.checked,
          categoryIds: categoryOrder.filter(id => data.getAll('categoryIds').includes(id)),
          accessDays: data.get('accessDays') ? Number(data.get('accessDays')) : null
        };
        const saved = await request(id ? 'courses/' + encodeURIComponent(id) + '/information' : 'courses',
          { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
        if (!id) {
          dirty = false;
          window.location.assign(courseLink(saved.id));
          return;
        }
        revision = saved.revision;
        workspaceDirty = false;
        coverChanged = false;
        Object.assign(values, saved.draft);
        cleanSnapshot = getInfoSnapshot();
        syncDirty();
        refreshChecks();
        message($('save-status'), 'Draft saved.');
        if (coverChanged) message(coverStatus, 'Cover saved.');
      });
    });
    status.textContent = '';
    const params = new URLSearchParams(location.search);
    const tabs = ['details', 'information', 'pricing', 'curriculum', 'reviews', 'questions', 'student-qa', 'announcements', 'learners'];
    let selected = id && tabs.includes(params.get('tab')) ? params.get('tab') : 'details';
    const editorTabs = [...document.querySelectorAll('[data-editor-tab]')];
    editorTabs.forEach((tab) => {
      const name = tab.dataset.editorTab;
      if (id || name === 'details') {
        tab.href = courseLink(id || '') + (id ? '&tab=' + name : '');
        if (!id) tab.href = '#details';
        tab.classList.remove('inactive-tab');
        tab.removeAttribute('aria-disabled');
      } else {
        tab.title = 'Save the course before opening this tab.';
        tab.addEventListener('click', (event) => event.preventDefault());
      }
    });
    const actionStatus = $('action-status');
    const published = course?.status === 'published';
    const archived = course?.status === 'archived';
    $('publish-action').disabled = !id || archived;
    $('publish-action').textContent = published ? 'Publish changes' : 'Publish';
    $('unpublish-action').hidden = !published;
    const classroomPreview = $('learning-preview-action');
    classroomPreview.hidden = !id;
    if (id) classroomPreview.href = '/student/html/learning.html?course=' + encodeURIComponent(id) + '&adminPreview=1&portalPreview=1';

    // Responsive Student Preview Modal (Desktop/Tablet/Mobile + Light/Dark)
    const previewModalBtn = $('student-preview-modal-btn');
    const previewDialog = $('student-preview-dialog');
    const previewFrame = $('student-preview-frame');
    const previewStage = previewDialog?.querySelector('.ce-preview-stage');
    const previewExt = $('student-preview-ext');
    if (previewModalBtn && previewDialog && id) {
      previewModalBtn.hidden = false;
      const previewUrl = '/student/html/course.html?course=' + encodeURIComponent(id) + '&adminPreview=1&portalPreview=1';
      previewExt.href = previewUrl;
      let activePTheme = 'light';
      const VP_WIDTHS = { desktop: 1440, tablet: 768, mobile: 390 };
      function applyPreviewScale() {
        const vp = previewStage.dataset.vp || 'desktop';
        const targetW = VP_WIDTHS[vp] || 1440;
        const availW = Math.max(320, previewStage.clientWidth - 16);
        const scale = previewStage.dataset.zoom === "actual" ? 1 : Math.min(1, availW / targetW);
        previewFrame.style.width = targetW + 'px';
        previewFrame.style.transform = scale < 1 ? `scale(${scale})` : 'none';
        previewFrame.style.height = scale < 1 ? `${Math.round(100 / scale)}%` : '100%';
      }
      previewFrame.addEventListener('load', () => {
        try {
          previewFrame.contentDocument?.documentElement?.setAttribute('data-theme', activePTheme);
        } catch { /* ignore */ }
      });
      previewModalBtn.addEventListener('click', () => {
        previewFrame.src = previewUrl;
        previewDialog.showModal();
        requestAnimationFrame(applyPreviewScale);
      });
      window.addEventListener('resize', () => { if (previewDialog.open) applyPreviewScale(); });
      previewDialog.querySelectorAll('[data-zoom]').forEach(button => button.addEventListener('click', () => {
        previewStage.dataset.zoom = button.dataset.zoom;
        previewDialog.querySelectorAll('[data-zoom]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
        applyPreviewScale();
      }));
      const fullscreenButton = $('student-preview-fullscreen');
      fullscreenButton.addEventListener('click', () => {
        const expanded = previewDialog.classList.toggle('ce-preview-expanded');
        fullscreenButton.textContent = expanded ? 'Exit fullscreen' : 'Fullscreen';
        fullscreenButton.setAttribute('aria-pressed', String(expanded));
        applyPreviewScale();
      });
      previewDialog.addEventListener('close', () => {
        previewDialog.classList.remove('ce-preview-expanded');
        fullscreenButton.textContent = 'Fullscreen';
        fullscreenButton.setAttribute('aria-pressed', 'false');
      });
      $('student-preview-close').addEventListener('click', () => {
        previewDialog.close();
        previewFrame.removeAttribute('src');
      });
      previewDialog.querySelectorAll('[data-vp]').forEach((b) => {
        b.addEventListener('click', () => {
          previewStage.dataset.vp = b.dataset.vp;
          previewDialog.querySelectorAll('[data-vp]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          applyPreviewScale();
        });
      });
      previewDialog.querySelectorAll('[data-ptheme]').forEach((b) => {
        b.addEventListener('click', () => {
          activePTheme = b.dataset.ptheme;
          previewDialog.querySelectorAll('[data-ptheme]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          try {
            previewFrame.contentDocument?.documentElement?.setAttribute('data-theme', activePTheme);
          } catch { /* ignore */ }
        });
      });
    }
    $('catalog-action').hidden = !published;
    if (published) $('catalog-action').href = '/student/html/course.html?course=' + encodeURIComponent(id) + '&portalPreview=1';
    $('archive-action').hidden = !id || archived;
    $('archive-action').disabled = !id;
    $('restore-action').hidden = !archived;
    $('delete-action').hidden = !course?.canDeleteDraft;
    $('publish-help').textContent = 'Publishing uses the last saved draft. FastAPI validates the course before making it public.';
    async function courseAction(actionName, prompt, method = 'POST') {
      if (dirty) { message(actionStatus, 'Save or discard your changes first.', true); return; }
      if (!window.confirm(prompt)) return;
      message(actionStatus, 'Working…');
      try {
        const base = '/api/v1/admin/courses/' + encodeURIComponent(id);
        const path = actionName === 'delete' ? base : base + '/' + actionName;
        await request(path, { method, body: JSON.stringify({ revision }) });
        if (actionName === 'delete') location.assign('/admin/html/courses.html');
        else location.reload();
      } catch (error) { message(actionStatus, error.message, true); }
    }
    $('publish-action').onclick = () => courseAction('publish', 'Publish the saved draft to learners?');
    $('unpublish-action').onclick = () => courseAction('unpublish', 'Unpublish this course? Existing learners will lose access until it is published again.');
    $('archive-action').onclick = () => courseAction('archive', 'Archive this course? It will leave the catalogue and enrolled learners will keep access.');
    $('restore-action').onclick = () => courseAction('restore', 'Restore this course to its previous publication state?');
    $('delete-action').onclick = () => courseAction('delete', 'Permanently delete this unused draft?', 'DELETE');
    if (published) {
      const discard = action('Discard saved draft changes', () =>
        courseAction('discard', 'Replace the saved draft with the published version?'));
      discard.className = 'quiet-action';
      $('archive-action').before(discard);
    }
    $('status-more').hidden = !id;
    const workspace = $('course-workspace');
    const panels = new Map();
    function mountTab(name) {
      if (panels.has(name)) return panels.get(name);
      const panel = node('div', '');
      panel.className = 'workspace-tab-content';
      panel.hidden = true;
      panel.dataset.workspaceTab = name;
      workspace.append(panel);
      panels.set(name, panel);
      const ready = window.CourseWorkspace.mount({
        panel, tab: name, id, course, draft: values, request, markDirty,
        readOnly: archived, save: async (patch) => {
          const saved = await request('/api/v1/admin/courses/' + encodeURIComponent(id) + '/draft', {
            method: 'PUT', body: JSON.stringify({ revision, version: { ...values, ...patch } })
          });
          revision = saved.revision;
          Object.assign(values, saved.draft);
          for (const [key, cachedPanel] of panels) {
            if (key !== name) { cachedPanel.remove(); panels.delete(key); }
          }
          workspaceDirty = false;
          syncDirty();
          refreshChecks();
          return saved;
        }
      });
      Promise.resolve(ready).catch(error => message(actionStatus, error.message, true));
      return panel;
    }
    function showTab(name, updateHistory = true) {
      if (!tabs.includes(name) || (!id && name !== 'details')) return;
      if (name !== selected && dirty) {
        message(actionStatus, 'Save or discard your changes before switching tabs.', true);
        return;
      }
      if (name !== selected && panels.has(selected)) {
        panels.get(selected).remove();
        panels.delete(selected);
      }
      selected = name;
      const isFormTab = name === 'details' || name === 'information';
      form.hidden = !isFormTab;
      $('pane-details').hidden = name !== 'details';
      $('pane-information').hidden = name !== 'information';
      workspace.hidden = isFormTab;
      if (!isFormTab) mountTab(name);
      for (const [key, panel] of panels) panel.hidden = key !== name;
      editorTabs.forEach(tab => {
        if (tab.dataset.editorTab === name) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
      });
      if (updateHistory && id) {
        const url = new URL(location.href);
        url.searchParams.set('tab', name);
        if (url.href !== location.href) history.pushState({ courseEditorTab: name }, '', url);
      }
      message(actionStatus, '');
    }
    editorTabs.forEach(tab => tab.addEventListener('click', async event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (dirty && tab.dataset.editorTab !== selected) {
        const leave = await window.UnsavedChanges.confirm({
          message: 'Switching tabs will discard your unsaved course changes.'
        });
        if (!leave) return;
        window.UnsavedChanges.allowNavigation();
        location.assign(tab.href);
        return;
      }
      showTab(tab.dataset.editorTab);
    }));
    window.addEventListener('popstate', () => {
      const name = new URLSearchParams(location.search).get('tab') || 'details';
      if (dirty && name !== selected) {
        const url = new URL(location.href);
        url.searchParams.set('tab', selected);
        history.replaceState({ courseEditorTab: selected }, '', url);
        message(actionStatus, 'Save or discard your changes before switching tabs.', true);
      } else showTab(name, false);
    });
    showTab(selected, false);
    $('course-editor').hidden = false;
  }

  function categories() {
    const dialog = $('category-dialog');
    const form = $('category-form');
    const remove = $('remove-dialog');
    const resetSlug = wireSlug(form, 'name');
    let current = null;
    let removing = null;
    let pendingMove = false;
    let dragging = null;
    const paths = {
      grip: ['M9 5h.01 M15 5h.01 M9 12h.01 M15 12h.01 M9 19h.01 M15 19h.01'],
      up: ['M6 15l6-6 6 6'], down: ['M6 9l6 6 6-6'],
      edit: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z'],
      remove: ['M3 6h18 M9 6V4h6v2 M6 6l1 14h10l1-14 M10 10v6 M14 10v6']
    };
    function icon(kind) {
      const names = { grip:'grip-vertical', up:'chevron-up', down:'chevron-down', edit:'pencil', remove:'x' };
      if (window.PortalNavigation?.icon && names[kind]) return window.PortalNavigation.icon(names[kind]);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
      for (const d of paths[kind]) {
        const path = document.createElementNS(svg.namespaceURI, 'path');
        path.setAttribute('d', d); svg.append(path);
      }
      return svg;
    }
    function iconButton(kind, label, fn) {
      const button = action('', fn);
      button.className = 'category-icon'; button.title = label; button.setAttribute('aria-label', label);
      button.append(icon(kind)); return button;
    }
    function edit(item) {
      current = item;
      for (const field of ['name', 'slug', 'description']) form.elements[field].value = item?.[field] || '';
      resetSlug(Boolean(item));
      $('dialog-title').textContent = item ? 'Edit category' : 'New category';
      message($('dialog-status'), '');
      dialog.showModal();
    }
    let allRecords = [];
    function renderCategories(records, announcement) {
      const term = ($('category-search')?.value || '').trim().toLowerCase();
      const visible = term
        ? records.filter((r) => r.name.toLowerCase().includes(term) || r.slug.toLowerCase().includes(term) || (r.description || '').toLowerCase().includes(term))
        : records;
      async function moveTo(from, to) {
          if (pendingMove) return;
          const focusId = document.activeElement?.closest('.category-row')?.dataset.categoryId;
          pendingMove = true;
          try {
            const previous=records.map(record=>record.id);
            const order=[...previous];
            const [moved]=order.splice(from,1);order.splice(to,0,moved);
            await request('categories/reorder/all',{method:'PUT',body:JSON.stringify({ids:order,expectedIds:previous})});
            await load('Category moved.');
            if (focusId) [...document.querySelectorAll('.category-row')].find(row=>row.dataset.categoryId===focusId)?.querySelector('.category-grip')?.focus();
            window.adminPhaseThree?.offerUndo('Category order changed.', async () => {
              if (pendingMove) throw new Error('A category move is still saving.');
              const latest = await request('categories');
              if (latest.map(record=>record.id).join(',') !== order.join(','))
                throw new Error('Category order has changed. Refresh before reordering.');
              pendingMove = true;
              try {
                await request('categories/reorder/all',{method:'PUT',body:JSON.stringify({ids:previous,expectedIds:order})});
                await load('Category order restored.');
              } finally { pendingMove = false; }
            });
          } catch (error) { await load(); message(status, error.message, true); status.hidden = false; }
          finally { pendingMove = false; }
      }
      const updateRows = () => $('rows').replaceChildren(...visible.map((item) => {
        const index = records.indexOf(item);
        const row = node('div', ''); row.className = 'category-row'; row.setAttribute('role', 'listitem');
        const grip = iconButton('grip', 'Reorder ' + item.name + ' with up or down arrow keys', () => {});
        grip.classList.add('category-grip'); grip.draggable = !term;
        grip.addEventListener('dragstart', event => {
          dragging = index; row.classList.add('is-dragging'); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.id);
        });
        grip.addEventListener('dragend', () => { dragging = null; row.classList.remove('drag-target','is-dragging'); document.querySelectorAll('.category-row.drag-target').forEach(el=>el.classList.remove('drag-target')); });
        grip.addEventListener('keydown', event => {
          if (!term && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault();
            const target = index + (event.key === 'ArrowUp' ? -1 : 1);
            if (target >= 0 && target < records.length) moveTo(index, target);
          }
        });
        row.addEventListener('dragover', event => {
          if (!term && dragging !== null && dragging !== index) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; row.classList.add('drag-target'); }
        });
        row.addEventListener('dragleave', () => row.classList.remove('drag-target'));
        row.addEventListener('drop', event => {
          event.preventDefault(); row.classList.remove('drag-target');
          if (!term && dragging !== null && dragging !== index) moveTo(dragging, index);
          dragging = null;
        });
        const name = node('div', ''); name.className = 'category-name';
        name.append(node('strong', item.name), node('small', '/' + item.slug + (item.description ? ' · ' + item.description : '')));
        const count = node('div','');count.className='category-count';
        const href='/admin/html/courses.html?category='+encodeURIComponent(item.id);
        const total=link(`${item.courseCount} ${item.courseCount===1?'course':'courses'}`,href);total.className='category-count-link';count.append(total);
        const breakdown=node('small','');breakdown.append(link(`${item.publishedCount} published`,href+'&status=published'),' · ',link(`${item.draftCount} draft`,href+'&status=draft'));if(item.archivedCount)breakdown.append(' · ',link(`${item.archivedCount} archived`,href+'&status=archived'));count.append(breakdown);
        const controls = node('div', ''); controls.className = 'category-actions';
        if (!term) {
          const up = iconButton('up', 'Move ' + item.name + ' up', () => moveTo(index,index-1));
          const down = iconButton('down', 'Move ' + item.name + ' down', () => moveTo(index,index+1));
          up.disabled = index === 0; down.disabled = index === records.length - 1;
          controls.append(up,down);
        }
        controls.append(iconButton('edit', 'Edit ' + item.name, () => edit(item)), iconButton('remove', 'Remove ' + item.name, () => {
          removing = item;
          $('remove-title').textContent = 'Remove ' + item.name + '?';
          $('remove-description').textContent=`This removes the category from ${item.courseCount} ${item.courseCount===1?'course':'courses'}, including published and draft versions. Courses and learner progress are preserved.`;
          message($('remove-status'), '');
          remove.showModal();
        }));
        row.dataset.categoryId = item.id; row.dataset.motionKey = item.id; row.append(grip, name, count, controls); return row;
      }));
      if (['Category moved.','Category order restored.'].includes(announcement) && window.portalPolish) window.portalPolish.reorder($('rows'),updateRows);
      else updateRows();
      $('listing').hidden = visible.length === 0;
      $('category-empty').hidden=visible.length>0;
      $('category-empty-title').textContent=records.length?'No matching categories':'No categories yet';
      $('category-empty-copy').textContent=records.length?'Try a different search.':'Create a category to group your courses and help learners find them.';
      $('category-empty-create').hidden=records.length>0;
      $('category-result-count').textContent=`${visible.length} ${visible.length===1?'category':'categories'}`;
      status.hidden=!announcement;
      message(status,announcement||'');
    }
    let loadGeneration=0;
    async function load(announcement, showBusy = false) {
      const current=++loadGeneration;$('category-refresh').disabled=true; if (showBusy) $('category-refresh').setAttribute('aria-busy', 'true');
      try {const records=await request('categories');if(current!==loadGeneration)return;allRecords=records;renderCategories(records,announcement);}
      catch(error){if(current===loadGeneration){status.hidden=false;message(status,error.message,true);}}
      finally{if(current===loadGeneration){$('category-refresh').disabled=false; $('category-refresh').removeAttribute('aria-busy');}}
    }
    $('category-search')?.addEventListener('input', () => renderCategories(allRecords));
    $('new-category').addEventListener('click', () => edit(null));
    $('category-empty-create').addEventListener('click',()=>edit(null));
    $('cancel-category').addEventListener('click', () => dialog.close());
    $('cancel-category-footer').addEventListener('click',()=>dialog.close());
    $('category-refresh').addEventListener('click',()=>load(undefined, true));
    $('cancel-remove').addEventListener('click', () => remove.close());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      withSubmit(form, $('dialog-status'), async () => {
        await request(current ? 'categories/' + current.id : 'categories', {
          method: current ? 'PUT' : 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) });
        dialog.close();
        await load('Category saved.');
      });
    });
    $('remove-form').addEventListener('submit', (event) => {
      event.preventDefault();
      withSubmit($('remove-form'), $('remove-status'), async () => {
        await request('categories/' + removing.id, { method: 'DELETE' });
        remove.close();
        await load('Category removed.');
      });
    });
    return load();
  }

  $('logout').addEventListener('click', async () => {
    try {
      const response = await fetch('/api/v1/admin/session', { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not end the admin session.');
      const client = await window.studentAuthClient;
      if (client) await client.auth.signOut({ scope: 'local' });
      window.location.replace(login);
    } catch (error) { message(status, error.message, true); }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      window.UnsavedChanges?.allowNavigation();
      location.reload();
    }
  });
  ({ courses, course: information, categories })[document.documentElement.dataset.page]()
    .catch((error) => message(status, error.message, true));
})();
