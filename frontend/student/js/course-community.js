document.addEventListener('pointerdown', event => {
  document.querySelectorAll('.question-filter-menu[open]').forEach(menu => {
    if (!menu.contains(event.target)) menu.open = false;
  });
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const menu = event.target.closest?.('.question-filter-menu[open]');
  if (!menu) return;
  event.preventDefault();
  menu.open = false;
  menu.querySelector('summary')?.focus();
});

function createCourseCommunity(courseId, enrolled, curriculum = [], supportUrl = '') {
  const endpoint = 'courses/' + encodeURIComponent(courseId) + '/community';
  let request;
  let saving = false;

  const make = (tag, text, className) => courseNode(tag, text || '', className || '');
  const textDate = value => new Date(value).toLocaleDateString(undefined,
    { day: 'numeric', month: 'short', year: 'numeric' });

  function formattedText(text) {
    const paragraph = make('p');
    const pattern = /(!?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|_([^_]+)_|`([^`]+)`)/g;
    let last = 0;
    for (const match of String(text || '').matchAll(pattern)) {
      paragraph.append(document.createTextNode(text.slice(last, match.index)));
      if (match[2]) {
        const link = make('a', match[2]); link.href = match[3]; link.target = '_blank'; link.rel = 'noopener noreferrer';
        if (match[1].startsWith('!')) {
          const img = make('img'); img.src = match[3]; img.alt = match[2]; img.loading = 'lazy';
          img.style.maxWidth = '100%'; link.replaceChildren(img);
        }
        paragraph.append(link);
      } else paragraph.append(make(match[4] ? 'strong' : match[5] ? 'em' : 'code', match[4] || match[5] || match[6]));
      last = match.index + match[0].length;
    }
    paragraph.append(document.createTextNode(String(text || '').slice(last)));
    paragraph.style.whiteSpace = 'pre-wrap';
    return paragraph;
  }
  function entry(title, text, date) {
    const item = make('section', '', 'lesson-community-entry');
    item.append(make('h3', title), make('small', textDate(date)), formattedText(text));
    return item;
  }

  function announcementCard(item) {
    const card = make('section', '', 'announcement-post');
    const avatar = name => {
      const initials = (name || 'Course team').trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase();
      const el = make('span', initials, 'announcement-avatar');
      el.setAttribute('aria-hidden', 'true');
      return el;
    };
    function timestamp(value) {
      const date = new Date(value);
      const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
      const unit = days >= 365 ? 'year' : days >= 30 ? 'month' : days >= 7 ? 'week' : 'day';
      const divisor = unit === 'year' ? 365 : unit === 'month' ? 30 : unit === 'week' ? 7 : 1;
      const time = make('time', days ? new Intl.RelativeTimeFormat(undefined, { numeric: 'always' }).format(-Math.floor(days / divisor), unit) : 'today');
      time.dateTime = date.toISOString(); time.title = textDate(value); return time;
    }
    function reportFlag(path, label) {
      const report = make('details', '', 'announcement-report');
      const flag = make('summary', '⚐'); flag.setAttribute('aria-label', label); flag.title = label;
      const reportButton = make('button', label, 'btn btn-outline'); reportButton.type = 'button';
      const reportStatus = make('span'); reportStatus.setAttribute('role', 'status');
      reportButton.onclick = async () => {
        reportButton.disabled = true;
        try {
          await courseApi.request(path, { method: 'POST', signedIn: true });
          reportStatus.textContent = 'Report submitted.';
        } catch (error) { reportStatus.textContent = error.message || 'Could not submit report.'; reportButton.disabled = false; }
      };
      report.append(flag, reportButton, reportStatus); return report;
    }
    const header = make('div', '', 'announcement-author');
    const byline = make('div');
    byline.append(make('strong', item.author || 'Course team'), make('span', 'posted an announcement ·'), timestamp(item.createdAt));
    const report = reportFlag(endpoint + '/announcements/' + item.id + '/report', 'Report announcement');
    header.append(avatar(item.author), byline, report);
    const body = make('div', '', 'announcement-body');
    // Preserve paragraphs and turn plain URLs into safe links.
    for (const part of String(item.body || '').split(/(https?:\/\/[^\s<>]+)/g)) {
      if (/^https?:\/\//i.test(part)) {
        const link = make('a', part); link.href = part; link.target = '_blank'; link.rel = 'noopener noreferrer'; body.append(link);
      } else body.append(document.createTextNode(part));
    }
    const form = make('form', '', 'announcement-comment-form');
    const input = make('textarea'); input.placeholder = 'Enter your comment'; input.setAttribute('aria-label', 'Enter your comment');
    input.maxLength = 2000; input.required = true; input.rows = 1;
    const submit = make('button', 'Post comment', 'btn btn-primary'); submit.type = 'submit'; submit.hidden = true;
    const status = make('p'); status.setAttribute('role', 'status');
    form.append(avatar('You'), input, submit);
    const toggle = make('button', '', 'announcement-comments-toggle'); toggle.type = 'button';
    const comments = make('div', '', 'announcement-comments'); comments.hidden = true;
    let count = Number(item.commentCount) || 0, loaded = 0, initialized = false;
    const updateToggle = () => { toggle.textContent = (comments.hidden ? 'Show' : 'Hide') + ' comments (' + count + ')'; };
    async function loadComments() {
      const more = comments.querySelector('.announcement-load-more'); more?.remove();
      status.textContent = 'Loading comments…';
      try {
        const result = await courseApi.request(endpoint + '/announcements/' + item.id + '/comments?offset=' + loaded, { signedIn: true });
        for (const comment of result.comments) {
          const row = make('div', '', 'announcement-comment');
          const content = make('div', '', 'announcement-comment-content');
          const meta = make('div', '', 'announcement-comment-meta');
          meta.append(make('strong', comment.author), make('span', '·'), timestamp(comment.createdAt), make('span', '·'),
            reportFlag(endpoint + '/announcements/' + item.id + '/comments/' + comment.id + '/report', 'Report comment'));
          content.append(meta, make('p', comment.body));
          row.append(avatar(comment.author), content); comments.append(row);
        }
        loaded += result.comments.length; initialized = true; status.textContent = '';
        if (result.hasMore) {
          const next = make('button', 'Load more comments', 'btn btn-outline announcement-load-more'); next.type = 'button';
          next.onclick = () => loadComments(); comments.append(next);
        }
      } catch (error) { status.textContent = error.message || 'Could not load comments. Try again.'; initialized = false; }
    }
    toggle.onclick = async () => {
      comments.hidden = !comments.hidden; toggle.setAttribute('aria-expanded', String(!comments.hidden)); updateToggle();
      if (!comments.hidden && !initialized) await loadComments();
    };
    input.addEventListener('input', () => { submit.hidden = !input.value.trim(); });
    form.onsubmit = async event => {
      event.preventDefault(); if (!input.value.trim()) return;
      submit.disabled = true;
      try {
        await courseApi.request(endpoint + '/announcements/' + item.id + '/comments', { method: 'POST', signedIn: true, body: { body: input.value.trim() } });
        input.value = ''; submit.hidden = true; count++; loaded = 0; initialized = false; comments.replaceChildren();
        comments.hidden = false; toggle.setAttribute('aria-expanded', 'true'); updateToggle(); await loadComments();
      } catch (error) { status.textContent = error.message || 'Could not post comment.'; }
      finally { submit.disabled = false; }
    };
    toggle.setAttribute('aria-expanded', 'false'); updateToggle();
    card.append(header, make('h3', item.title), body, form, toggle, status, comments);
    return card;
  }

  function showQuestions(host, lessonId, announcement) {
    const titles = new Map(curriculum.flatMap(module => module.lessons).map(lesson => [lesson.id, lesson.title]));
    const selected = titles.has(lessonId) ? lessonId : '';
    const compose = make('button', 'Ask a question', 'btn btn-primary');
    compose.type = 'button';
    const editor = make('section', '', 'question-composer');
    editor.id = 'questionComposer';
    editor.hidden = true;
    compose.setAttribute('aria-controls', editor.id);
    compose.setAttribute('aria-expanded', 'false');
    const controls = make('form', '', 'lesson-question-filters');
    controls.setAttribute('aria-label', 'Find questions');
    const searchLabel = make('label', 'Search questions', 'question-search-label');
    const search = make('input'); search.type = 'search'; search.maxLength = 120;
    search.placeholder = 'Search questions'; searchLabel.append(search);
    const find = make('button', '', 'question-search-submit');
    find.type = 'submit'; find.setAttribute('aria-label', 'Search questions');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('width', '20'); icon.setAttribute('height', '20');
    icon.setAttribute('aria-hidden', 'true');
    const stroke = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    stroke.setAttribute('d', 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Zm5-1.5L21 21');
    stroke.setAttribute('fill', 'none'); stroke.setAttribute('stroke', 'currentColor'); stroke.setAttribute('stroke-width', '2');
    icon.append(stroke); find.append(icon);
    const lessonLabel = make('label', 'Filters:');
    const lessonFilter = make('select');
    lessonFilter.append(new Option('All lessons', ''));
    if (selected) lessonFilter.append(new Option('Current lesson', selected));
    lessonLabel.append(lessonFilter);
    const sortLabel = make('label', 'Sort by');
    const sort = make('select');
    sort.append(new Option('Recommended', 'recommended'), new Option('Most recent', 'recent'), new Option('Most helpful', 'helpful'));
    sortLabel.append(sort);
    const filters = make('details', '', 'question-filter-menu');
    filters.append(make('summary', 'Filter questions'));
    const checks = {};
    const menu = make('div', '', 'question-filter-options');
    for (const [key, label] of [['following', 'Questions I’m following'], ['mine', 'Questions I asked'], ['unanswered', 'Questions without responses']]) {
      const line = make('label'); const input = make('input'); input.type = 'checkbox';
      line.append(input, label); menu.append(line); checks[key] = input;
    }
    filters.append(menu);
    const filterControl = make('div', '', 'question-filter-control');
    filterControl.append(make('span', 'More filters'), filters);
    controls.append(searchLabel, find, lessonLabel, sortLabel, filterControl, compose);
    const count = make('h3', '', 'question-feed-heading');
    const countNumber = make('span', '', 'question-feed-total');
    count.append(make('span', 'All questions in this course'), countNumber);
    const status = make('p'); status.setAttribute('role', 'status');
    const list = make('div', '', 'lesson-question-list');
    host.classList.add('question-reference-layout');
    const questionListView = make('div', '', 'question-list-view');
    questionListView.append(controls, count, status, list);
    const heading = host.querySelector(':scope > h2');
    const backHeader = make('button', 'Back', 'btn btn-outline question-back-header');
    backHeader.type = 'button'; backHeader.hidden = true;
    const thread = make('section', '', 'question-inline-thread');
    thread.hidden = true;
    host.append(backHeader, questionListView, editor, thread);
    let offset = 0, generation = 0;
    let threadGeneration = 0, threadTrigger = null;
    function closeThread() {
      threadGeneration++; thread.hidden = true; thread.replaceChildren(); questionListView.hidden = false;
      threadTrigger?.focus();
    }
    function threadAvatar(name) {
      const avatar = make('span', (name || 'Learner').trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase(), 'question-avatar');
      avatar.setAttribute('aria-hidden', 'true'); return avatar;
    }
    async function openThread(question, trigger) {
      const current = ++threadGeneration;
      threadTrigger = trigger; questionListView.hidden = true; thread.hidden = false;
      const back = make('button', 'Back to All Questions', 'question-thread-back'); back.type = 'button'; back.onclick = closeThread;
      const original = make('div', '', 'question-thread-post');
      const originalContent = make('div', '', 'question-thread-content');
      const title = make('h3', question.title || question.question);
      const meta = make('div', '', 'question-feed-meta');
      meta.append(make('span', question.author || 'Learner'));
      if (question.lessonId && titles.has(question.lessonId)) meta.append(make('span', titles.get(question.lessonId)));
      meta.append(make('time', textDate(question.createdAt)));
      const description = make('div', '', 'question-thread-description');
      if (question.title && question.question !== question.title) description.append(formattedText(question.question));
      originalContent.append(title, meta, description); original.append(threadAvatar(question.author), originalContent);
      const vote = make('button', '', 'question-icon-action'); vote.type = 'button'; vote.title = 'Mark as helpful';
      const voteCount = make('span', String(question.votes || 0));
      const voteIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      voteIcon.setAttribute('viewBox', '0 0 24 24'); voteIcon.setAttribute('aria-hidden', 'true');
      const votePath = document.createElementNS(voteIcon.namespaceURI, 'path');
      votePath.setAttribute('d', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12l4-4 4 4m-4-4v8');
      votePath.setAttribute('fill', 'none'); votePath.setAttribute('stroke', 'currentColor'); votePath.setAttribute('stroke-width', '1.8');
      voteIcon.append(votePath); vote.append(voteCount, voteIcon);
      vote.setAttribute('aria-label', 'Helpful votes'); vote.setAttribute('aria-pressed', String(!!question.voted));
      vote.onclick = async () => {
        vote.disabled = true;
        try {
          const data = await courseApi.request(endpoint + '/questions/' + question.id + '/vote', {signedIn:true, method:'PUT', body:{helpful:vote.getAttribute('aria-pressed') !== 'true'}});
          voteCount.textContent = String(data.votes); vote.setAttribute('aria-pressed', String(data.voted));
          question.votes = data.votes; question.voted = data.voted;
        } catch (error) { message.textContent = error.message || 'Could not save vote.'; }
        finally { vote.disabled = false; }
      };
      original.append(vote);
      const replyHeading = make('h4', '', 'question-thread-reply-heading');
      const message = make('p'); message.setAttribute('role', 'status'); message.textContent = 'Loading discussion…';
      const replies = make('div', '', 'question-thread-replies');
      const form = make('form', '', 'question-reply-composer');
      const composerAvatar = threadAvatar('You');
      const composerBody = make('div', '', 'question-reply-composer-body');
      const label = make('label', '', 'question-reply-editor');
      const toolbar = make('span', '', 'question-reply-toolbar'); toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', 'Format reply');
      const input = make('textarea'); input.maxLength = 2000; input.rows = 1; input.placeholder = 'Add reply'; input.setAttribute('aria-label', 'Add reply');
      const submit = make('button', 'Add an answer', 'btn btn-primary'); submit.type = 'submit'; submit.hidden = true;
      const updateComposer = () => { submit.hidden = !input.value.trim(); };
      const expandComposer = () => { form.classList.add('is-expanded'); input.rows = 4; input.placeholder = 'Write your response'; };
      const collapseComposer = () => { if (!input.value.trim()) { form.classList.remove('is-expanded'); input.rows = 1; input.placeholder = 'Add reply'; } };
      for (const [name, symbol, before, after] of [
        ['Bold', 'B', '**', '**'], ['Italic', 'I', '_', '_'], ['Link', '↗', '[', '](https://example.com)'],
        ['Image link', '▧', '![', '](https://example.com/image.png)'], ['Code', '‹›', '`', '`'], ['Quote', '❞', '> ', '']
      ]) {
        const tool = make('button', symbol); tool.type = 'button'; tool.title = name; tool.setAttribute('aria-label', name);
        tool.onclick = () => {
          const start = input.selectionStart, end = input.selectionEnd;
          const selected = input.value.slice(start, end) || (name === 'Link' ? 'link text' : name === 'Image link' ? 'image description' : 'text');
          const replacement = before + selected + after;
          if (input.value.length - (end - start) + replacement.length > input.maxLength) return;
          input.setRangeText(replacement, start, end, 'select'); input.focus(); updateComposer();
        };
        toolbar.append(tool);
      }
      input.addEventListener('focus', expandComposer); input.addEventListener('input', updateComposer);
      form.addEventListener('focusout', event => { if (!form.contains(event.relatedTarget)) collapseComposer(); });
      label.append(toolbar, input); composerBody.append(label, submit); form.append(composerAvatar, composerBody); form.hidden = true;
      const more = make('button', 'Load more replies', 'btn btn-outline'); more.type = 'button'; more.hidden = true;
      thread.replaceChildren(back, original, replyHeading, message, replies, more, form); back.focus();
      let replyOffset = 0;
      async function fetchThread(append = false) {
        more.disabled = true;
        try {
          const data = await courseApi.request(endpoint + '/questions/' + question.id + '?offset=' + (append ? replyOffset : 0), {signedIn:true});
          if (current !== threadGeneration) return;
          if (!append) {
            replies.replaceChildren(); replyOffset = 0;
            const total = Number(question.replies) || 0;
            replyHeading.textContent = total + (total === 1 ? ' reply' : ' replies');
            if (data.previousAnswer) replies.append(make('p', data.previousAnswer, 'question-thread-reply'));
          }
          for (const reply of data.replies) {
            const row = make('div', '', 'question-thread-reply');
            const author = reply.author || (reply.fromAdmin ? 'Administrator' : 'Learner');
            const copy = make('div', '', 'question-thread-content');
            copy.append(make('strong', author, 'question-thread-author'), make('small', textDate(reply.createdAt)), formattedText(reply.body));
            row.append(threadAvatar(author), copy);
            replies.append(row);
          }
          replyOffset += data.replies.length; more.hidden = !data.hasMore; form.hidden = !data.canReply;
          message.textContent = ''; if (!data.replies.length && !data.previousAnswer) message.textContent = 'No replies yet.';
        } catch (error) { if (current === threadGeneration) message.textContent = error.message || 'Could not load discussion.'; }
        finally { more.disabled = false; }
      }
      more.onclick = () => fetchThread(true);
      form.onsubmit = async event => {
        event.preventDefault(); if (!input.value.trim() || submit.disabled) return;
        submit.disabled = true;
        try {
          await courseApi.request(endpoint + '/questions/' + question.id + '/replies', {signedIn:true, method:'POST', body:{answer:input.value.trim()}});
          question.replies = (Number(question.replies) || 0) + 1;
          input.value = ''; updateComposer(); collapseComposer(); await fetchThread(); message.textContent = 'Reply posted.';
          await load();
        } catch (error) { message.textContent = error.message || 'Could not post reply.'; }
        finally { submit.disabled = false; }
      };
      await fetchThread();
    }
    const close = () => {
      backHeader.onclick = close; editor.hidden = true; questionListView.hidden = false; backHeader.hidden = true; if (heading) heading.hidden = false; compose.setAttribute('aria-expanded', 'false'); compose.focus();
    };
    backHeader.onclick = close;
    function chooseType() {
      editor.classList.remove('question-support-step');
      backHeader.onclick = close;
      editor.replaceChildren();
      const choices = make('fieldset', '', 'question-type-choices');
      choices.append(make('legend', 'My question relates to'));
      const next = make('button', 'Continue', 'btn btn-primary'); next.type = 'button'; next.disabled = true;
      let choice = '';
      for (const [value, title, help] of [
        ['content', 'Course content', 'This might include comments, questions, tips, or projects to share.'],
        ['help', 'Something else', 'This might include questions about certificates, audio and video troubleshooting, or download issues.']
      ]) {
        const label = make('label', '', 'question-type-choice');
        const radio = make('input'); radio.type = 'radio'; radio.name = 'questionType'; radio.value = value;
        radio.addEventListener('change', () => { choice = value; next.disabled = false; });
        const copy = make('span'); copy.append(make('strong', title), make('small', help));
        label.append(radio, copy); choices.append(label);
      }
      const cancel = make('button', 'Cancel', 'btn btn-outline'); cancel.type = 'button'; cancel.onclick = close;
      next.onclick = () => choice === 'content' ? writeQuestion('content') : chooseSupport();
      editor.append(choices, next);
    }
    function chooseSupport() {
      editor.classList.add('question-support-step');
      editor.replaceChildren(make('p', 'My question relates to something outside of course content.', 'question-support-intro'));
      const choices = make('fieldset', '', 'question-type-choices');
      choices.append(make('legend', 'Is it one of the following?'));
      const next = make('button', 'Continue', 'btn btn-primary'); next.type = 'button'; next.disabled = true;
      let topic = '';
      for (const [value, title] of [
        ['certificates', 'Certificates and accreditation'],
        ['media', 'Audio and video troubleshooting'],
        ['downloads', 'Downloading resources'],
        ['other', 'It’s something else']
      ]) {
        const label = make('label', '', 'question-type-choice');
        const radio = make('input'); radio.type = 'radio'; radio.name = 'supportTopic'; radio.value = value;
        radio.onchange = () => { topic = value; next.disabled = false; };
        label.append(radio, make('strong', title)); choices.append(label);
      }
      next.onclick = () => { if (topic) writeQuestion('support', topic); };
      backHeader.onclick = chooseType;
      editor.append(choices, next);
    }
    function writeQuestion(category, supportTopic = null) {
      editor.classList.remove('question-support-step');
      backHeader.onclick = category === "support" ? chooseSupport : chooseType;
      editor.replaceChildren();
      const form = make('form', '', 'lesson-community-form question-publish-form');
      const titleLabel = make('label', 'Title or summary');
      const titleWrap = make('span', '', 'question-title-wrap');
      const title = make('input'); title.required = true; title.maxLength = 160; title.placeholder = category === 'support' ? 'Summarize your issue' : 'Summarize your question';
      const counter = make('span', '160', 'question-title-count'); counter.setAttribute('aria-hidden', 'true');
      title.oninput = () => { counter.textContent = String(160 - title.value.length); };
      titleWrap.append(title, counter); titleLabel.append(titleWrap);
      const detailsLabel = make('label', 'Details (optional)');
      const body = make('textarea'); body.maxLength = 1000; body.rows = 4;
      body.placeholder = category === 'support' ? 'Describe your issue and what you have tried...' : "e.g. At 05:28, I didn't understand this part, here is a screenshot of what I tried...";
      const detailBox = make('div', '', 'question-detail-box');
      const toolbar = make('div', '', 'question-format-toolbar'); toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', 'Format details');
      const formats = [
        ['Bold', 'B', '**', '**'], ['Italic', 'I', '_', '_'],
        ['Link', '↗', '[', '](https://example.com)'], ['Image link', '▧', '![', '](https://example.com/image.png)'],
        ['Code', '‹›', '`', '`'], ['Quote', '❞', '> ', '']
      ];
      for (const [label, symbol, prefix, suffix] of formats) {
        const button = make('button', symbol); button.type = 'button'; button.title = label; button.setAttribute('aria-label', label);
        button.onclick = () => {
          const start = body.selectionStart, end = body.selectionEnd;
          const selectedText = body.value.slice(start, end) || (label === 'Link' ? 'link text' : label === 'Image link' ? 'image description' : 'text');
          const insert = prefix + selectedText + suffix;
          if (body.value.length - (end - start) + insert.length > body.maxLength) return;
          body.setRangeText(insert, start, end, 'end'); body.focus();
        };
        toolbar.append(button);
      }
      detailBox.append(toolbar, body);
      detailsLabel.append(detailBox);
      const submit = make('button', 'Publish', 'btn btn-primary'); submit.type = 'submit';
      const message = make('p'); message.setAttribute('role', 'status');
      if (category === "support") form.append(make("p", "Private support · Only you and administrators can see this question. Only administrators can reply."));
      form.append(titleLabel, detailsLabel, submit, message);
      editor.append(form); title.focus();
      form.onsubmit = async event => {
        event.preventDefault(); if (submit.disabled) return;
        if (!title.value.trim()) { message.textContent = 'Enter a title.'; title.focus(); return; }
        submit.disabled = true; message.textContent = 'Posting…';
        try {
          await courseApi.request(endpoint + '/questions', { signedIn: true, method: 'POST',
            body: { category, supportTopic, title: title.value.trim(), question: body.value.trim() || title.value.trim(), lessonId: selected || null,
              videoSeconds: null } });
          request = undefined; search.value = lessonFilter.value = ''; Object.values(checks).forEach(c => c.checked = false);
          offset = 0; close(); load('Question posted.');
        } catch (error) { message.textContent = error.message || 'Could not post your question.'; }
        finally { submit.disabled = false; }
      };
    }
    compose.onclick = () => {
      if (!editor.hidden) { close(); return; }
      backHeader.onclick = close; chooseType(); questionListView.hidden = true; backHeader.hidden = false; if (heading) heading.hidden = true; editor.hidden = false; compose.setAttribute('aria-expanded', 'true');
      editor.querySelector('input')?.focus();
    };
    function refresh(event) { event.preventDefault(); offset = 0; load(); }
    controls.addEventListener('submit', refresh);
    for (const field of [lessonFilter, sort, ...Object.values(checks)]) field.addEventListener('change', refresh);
    async function load(message = '') {
      const current = ++generation; status.textContent = '';
      const query = new URLSearchParams({ search: search.value, lesson: lessonFilter.value, sort: sort.value,
        unanswered: String(checks.unanswered.checked), mine: String(checks.mine.checked),
        following: String(checks.following.checked), offset: String(offset) });
      try {
        const result = await courseApi.request(endpoint + '/questions?' + query, { signedIn: true });
        if (current !== generation || !host.isConnected) return;
        countNumber.textContent = '(' + result.total.toLocaleString() + ')'; status.textContent = message;
        list.replaceChildren();
        if (!result.questions.length) { list.append(make('p', 'No questions found. Try searching different keywords or adjusting your filters.')); }
        for (const question of result.questions) {
          const card = make('section', '', 'lesson-community-entry question-feed-card');
          const author = question.author || 'Learner';
          const avatar = make('span', author.trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase(), 'question-avatar');
          avatar.setAttribute('aria-hidden', 'true');
          const content = make('div', '', 'question-feed-content');
          const title = make('a', question.title || question.question, 'question-feed-title');
          const discussionUrl = 'course-discussion.html?' + new URLSearchParams({ course: courseId, question: question.id });
          title.href = discussionUrl;
          title.onclick = event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); openThread(question, title); } };
          content.append(title);
          if (question.title && question.question && question.title !== question.question) content.append(formattedText(question.question));
          const meta = make('div', '', 'question-feed-meta');
          meta.append(make('span', author));
          if (question.lessonId && titles.has(question.lessonId)) meta.append(make('span', titles.get(question.lessonId)));
          meta.append(make('time', textDate(question.createdAt)));
          content.append(meta);
          if (question.category === 'support') content.append(make('small', 'Private · Administrator support'));
          if (question.videoSeconds != null) content.append(make('small', 'Video time ' + Math.floor(question.videoSeconds / 60) + ':' + String(question.videoSeconds % 60).padStart(2, '0')));
          const actions = make('div', '', 'question-feed-actions');
          function actionIcon(kind) {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
            const path = document.createElementNS(svg.namespaceURI, 'path');
            path.setAttribute('d', kind === 'vote' ? 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12l4-4 4 4m-4-4v8' : 'M20 11a8 8 0 0 1-8 8H8l-4 3v-6a8 8 0 1 1 16-5Z');
            path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.8');
            path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round'); svg.append(path); return svg;
          }
          const vote = make('button', '', 'question-icon-action'); vote.type = 'button';
          const voteCount = make('span', String(question.votes || 0));
          vote.append(voteCount, actionIcon('vote')); vote.title = 'Mark as helpful'; vote.setAttribute('aria-label', 'Helpful votes');
          vote.setAttribute('aria-pressed', String(question.voted));
          vote.onclick = async () => {
            vote.disabled = true;
            try {
              const data = await courseApi.request(endpoint + '/questions/' + question.id + '/vote',
                { signedIn: true, method: 'PUT', body: { helpful: vote.getAttribute('aria-pressed') !== 'true' } });
              voteCount.textContent = String(data.votes); vote.setAttribute('aria-pressed', String(data.voted));
            } catch (error) { status.textContent = error.message; } finally { vote.disabled = false; }
          };
          const discussion = make('a', '', 'question-icon-action');
          discussion.append(make('span', String(question.replies || 0)), actionIcon('comment'));
          discussion.href = discussionUrl; discussion.title = 'Open discussion'; discussion.setAttribute('aria-label', 'Open discussion, ' + (question.replies || 0) + ' replies');
          discussion.onclick = event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); openThread(question, discussion); } };
          actions.append(vote, discussion);
          card.append(avatar, content, actions); list.append(card);
        }
        for (const [label, step, enabled] of [['Previous questions', -20, offset > 0], ['Next questions', 20, offset + 20 < result.total]]) {
          if (!enabled) continue;
          const button = make('button', label, 'btn btn-outline'); button.type = 'button';
          button.onclick = () => { offset += step; load(); }; list.append(button);
        }
      } catch (error) { if (current === generation) status.textContent = error.message || 'Could not load questions.'; }
    }
    load(announcement);
  }

  function reviewCard(item) {
    const card = make('article', '', 'classroom-review-card');
    const avatar = make('span', (item.author || 'L').trim().charAt(0).toUpperCase(), 'classroom-review-avatar');
    avatar.setAttribute('aria-hidden', 'true');
    const content = make('div', '', 'classroom-review-content');
    const meta = make('div', '', 'classroom-review-meta');
    const stars = make('span', '★'.repeat(item.rating) + '☆'.repeat(5 - item.rating), 'classroom-review-stars');
    stars.setAttribute('aria-label', item.rating + ' out of 5 stars');
    const date = new Date(item.updatedAt);
    const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
    const relative = days < 1 ? 'Today' : new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
      .format(-Math.max(1, Math.floor(days / (days >= 365 ? 365 : days >= 7 ? 7 : 1))), days >= 365 ? 'year' : days >= 7 ? 'week' : 'day');
    const time = make('time', relative); time.dateTime = date.toISOString(); time.title = textDate(item.updatedAt);
    meta.append(stars, time);
    const actions = make('div', '', 'classroom-review-actions');
    const status = make('p'); status.setAttribute('role', 'status');
    const votes = [];
    let busy = false;
    function thumb(helpful) {
      const button = make('button', '', 'classroom-review-vote'); button.type = 'button';
      const label = helpful ? 'Helpful' : 'Not helpful'; button.title = label; button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(item.myVote === helpful)); button.disabled = !item.canVote;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', 'M7 10v11H3V10h4Zm0 0 5-8c2 0 3 2 2 5l-1 3h6c2 0 3 1 2 4l-2 6H7');
      svg.append(path); if (!helpful) svg.style.transform = 'rotate(180deg)';
      button.append(svg); votes.push(button);
      button.onclick = async () => {
        if (busy || item.myVote === helpful) return;
        busy = true; votes.forEach(v => { v.disabled = true; }); status.textContent = '';
        try {
          await courseApi.request('courses/' + encodeURIComponent(courseId) + '/reviews/' + encodeURIComponent(item.id) + '/vote?helpful=' + helpful,
            { method: 'PUT', signedIn: true });
          item.myVote = helpful;
          votes[0].setAttribute('aria-pressed', String(helpful)); votes[1].setAttribute('aria-pressed', String(!helpful));
          status.textContent = 'Feedback saved.';
        } catch (error) { status.textContent = error.message || 'Could not save feedback.'; }
        finally { busy = false; votes.forEach(v => { v.disabled = false; }); }
      };
      return button;
    }
    actions.append(thumb(true), thumb(false));
    if (enrolled && item.id && item.canVote) {
      const report = communityReportButton(courseId, 'review', item.id); report.className = 'classroom-review-report'; actions.append(report);
    }
    content.append(make('strong', item.author || 'Learner'), meta, formattedText(item.body),
      make('small', 'Was this review helpful?', 'classroom-review-helpful-label'), actions, status);
    card.append(avatar, content); return card;
  }

  function showReviews(host, room) {
    const { count, average, breakdown } = room.ratingSummary;
    const feedback = make('div', '', 'course-review-summary');
    const total = make('div', '', 'course-review-average');
    total.append(make('strong', count ? average.toFixed(1) : '—'),
      make('span', count + (count === 1 ? ' course review' : ' course reviews')));
    feedback.append(total);
    const bars = make('div', '', 'course-review-bars');
    bars.setAttribute('aria-label', 'Filter reviews by star rating');
    const ratingRows = [];
    for (let rating = 5; rating >= 1; rating--) {
      const row = make('button'); row.type = 'button'; row.setAttribute('aria-pressed', 'false');
      const percent = count ? Math.round((breakdown[rating] || 0) / count * 100) : 0;
      const bar = make('meter');
      bar.max = 100;
      bar.value = percent;
      bar.setAttribute('aria-label', 'Share of ' + rating + '-star reviews');
      row.append(make('span', rating + ' ★'), bar, make('span', percent + '%'));
      row.setAttribute('aria-label', 'Filter by ' + rating + ' stars, ' + percent + '%');
      ratingRows.push([rating, row]);
      row.onclick = () => {
        filter.value = filter.value === String(rating) ? '' : String(rating);
        filterReviews();
      };
      bars.append(row);
    }
    feedback.append(bars);
    const write = make('button', room.ownReview ? 'Edit your review' : 'Write a review', 'btn btn-primary');
    write.type = 'button';
    write.setAttribute('aria-expanded', 'false');
    write.setAttribute('aria-controls', 'courseReviewEditor');
    const editor = make('div');
    editor.id = 'courseReviewEditor';
    editor.hidden = true;
    form(editor, { label: 'Your course review', fieldLabel: 'Your review', fieldName: 'body',
      limit: 1500, value: room.ownReview?.body, rating: room.ownReview?.rating || '',
      submit: 'Save review', path: '/review', method: 'PUT',
      onSaved: () => display(host, 'Course Reviews', 'Review saved.') });
    write.addEventListener('click', () => {
      editor.hidden = !editor.hidden;
      write.setAttribute('aria-expanded', String(!editor.hidden));
      if (!editor.hidden) editor.querySelector('select').focus();
    });

    const controls = make('div', '', 'course-review-filters');
    const searchLabel = make('label', 'Search reviews');
    const search = make('input');
    search.type = 'search';
    searchLabel.append(search);
    const filterLabel = make('label', 'Filter ratings');
    const filter = make('select');
    filter.append(new Option('All ratings', ''));
    for (let rating = 5; rating >= 1; rating--) filter.append(new Option(rating + ' out of 5', rating));
    filterLabel.append(filter);
    controls.append(searchLabel, filterLabel);
    const list = make('div');
    const more = make('button', 'Load more reviews', 'btn btn-outline'); more.type = 'button'; more.hidden = true;
    const feedbackStatus = make('p'); feedbackStatus.setAttribute('role', 'status');
    let reviewGeneration = 0, offset = 0, timer;
    const identity = Promise.all([courseApi.session(), courseApi.request('courses/' + encodeURIComponent(courseId) + '/reviews/my-votes', {signedIn:true})]).catch(() => [null, {}]);
    async function filterReviews(append = false) {
      const generation = ++reviewGeneration;
      if (!append) { offset = 0; list.replaceChildren(); }
      ratingRows.forEach(([rating, row]) => row.setAttribute('aria-pressed', String(filter.value === String(rating))));
      feedbackStatus.textContent = 'Loading reviews…'; more.disabled = true;
      try {
        const query = new URLSearchParams({rating:filter.value || '0', search:search.value.trim(), offset:String(offset)});
        const [result, [session, votes]] = await Promise.all([
          courseApi.request('courses/' + encodeURIComponent(courseId) + '/reviews?' + query), identity
        ]);
        if (generation !== reviewGeneration) return;
        for (const item of result.reviews) {
          list.append(reviewCard({...item, author:item.name, canVote:!!session && item.id !== session.user.id, myVote:votes[item.id]}));
        }
        offset += result.reviews.length; more.hidden = !result.hasMore;
        feedbackStatus.textContent = result.total ? '' : count ? 'No reviews match your filters.' : 'No reviews yet.';
      } catch (error) { if (generation === reviewGeneration) feedbackStatus.textContent = error.message || 'Could not load reviews.'; }
      finally { if (generation === reviewGeneration) more.disabled = false; }
    }
    more.onclick = () => filterReviews(true);
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => filterReviews(), 220); });
    filter.addEventListener('change', () => filterReviews());
    filterReviews();
    host.append(feedback, write, editor, make('h3', 'Course reviews', 'course-review-list-heading'), controls, feedbackStatus, list, more);
  }

  function form(host, { label, fieldLabel, fieldName, limit, value = '', rating, submit, path, method,
    extra = {}, onSaved }) {
    const form = make('form', '', 'lesson-community-form');
    form.setAttribute('aria-label', label);
    if (rating !== undefined) {
      const ratingLabel = make('label', 'Rating');
      const select = make('select');
      select.name = 'rating';
      select.required = true;
      select.append(new Option('Choose a rating', ''));
      for (let score = 5; score >= 1; score--) select.append(new Option(score + ' out of 5', score));
      select.value = rating || '';
      ratingLabel.append(select);
      form.append(ratingLabel);
    }
    const labelText = make('label', fieldLabel);
    const field = make('textarea');
    field.name = fieldName;
    field.required = true;
    field.maxLength = limit;
    field.rows = 3;
    field.value = value;
    labelText.append(field);
    const button = make('button', submit, 'btn btn-primary');
    const status = make('p');
    status.setAttribute('role', 'status');
    form.append(labelText, button, status);
    host.append(form);

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (saving) return;
      const body = { ...extra, ...Object.fromEntries(new FormData(form)) };
      body[fieldName] = body[fieldName].trim();
      if (!body[fieldName]) {
        status.textContent = 'Enter some text before saving.';
        field.focus();
        return;
      }
      if (rating !== undefined) body.rating = Number(body.rating);
      saving = button.disabled = true;
      status.textContent = '';
      button.setAttribute('aria-busy', 'true');
      try {
        await courseApi.request(endpoint + path, { method, body, signedIn: true });
        request = undefined;
        if (host.isConnected) onSaved();
      } catch (error) {
        status.textContent = error.message || 'Could not save. Try again.';
      } finally {
        button.removeAttribute('aria-busy');
        saving = button.disabled = false;
      }
    });
  }

  async function display(host, name, message = '', lessonId) {
    host.replaceChildren();
    const heading = make('h2', name);
    heading.tabIndex = -1;
    if (name !== 'Q&A') host.append(heading);
    if (name === 'Learning Tools') {
      const links = make('ul', '', 'lesson-community-links');
      for (const [title, href, description] of [
        ['Study Plan', 'study-planner.html', 'Plan lesson, practice, and review sessions.'],
        ['Certificates', 'certificates.html', 'View your earned certificates.']
      ]) {
        const item = make('li');
        const link = make('a', title);
        link.href = href;
        item.append(link, make('p', description));
        links.append(item);
      }
      host.append(links);
      return;
    }
    if (!enrolled) {
      host.append(make('p', 'Enroll in this course to access this section.'));
      return;
    }
    if (name === 'Q&A') {
      showQuestions(host, lessonId, message);
      return;
    }
    const status = make('p', 'Loading…');
    status.setAttribute('role', 'status');
    host.append(status);
    try {
      request ??= courseApi.request(endpoint, { signedIn: true }).catch(error => {
        request = undefined;
        throw error;
      });
      const room = await request;
      if (!host.isConnected || !host.contains(status)) return;
      status.textContent = message;
      if (message) heading.focus();
      if (name === 'Announcements') {
        if (!room.announcements.length) host.append(make('p', 'No announcements have been posted.'));
        for (const item of room.announcements) host.append(announcementCard(item));
      } else {
        showReviews(host, room);
      }
    } catch (error) {
      status.textContent = error.message || 'Could not load this section.';
      const retry = make('button', 'Try again', 'btn btn-outline');
      retry.type = 'button';
      retry.addEventListener('click', () => display(host, name));
      status.after(retry);
    }
  }

  return display;
}
