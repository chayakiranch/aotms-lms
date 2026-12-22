function showVideoNotes(host, base, lessonId, videoControl, context) {
  const make = (tag, text = '', cls = '') => courseNode(tag, text, cls);
  const format = sec => {
    const n = Math.max(0, Math.floor(sec || 0));
    return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  };
  const button = (text, cls, fn) => {
    const b = make('button', text, cls); b.type = 'button'; b.onclick = fn; return b;
  };
  const root = make('section', '', 'video-notes');
  const status = make('p', '', 'video-notes-status'); status.setAttribute('role', 'status');
  const list = make('div', '', 'video-notes-list');
  const composer = make('div', '', 'video-notes-composer');
  const create = button(context.isVideo ? 'Create a new note at ' + format(videoControl?.getTime()) : 'Create a new note',
    'video-note-create', () => openEditor());
  create.disabled = !context.isVideo;
  root.append(create, composer);
  const filters = make('div', '', 'video-notes-filters');
  const scope = make('select'); scope.setAttribute('aria-label', 'Filter notes');
  scope.append(new Option('All lessons', 'all'), new Option('Current lesson', 'current'));
  const sort = make('select'); sort.setAttribute('aria-label', 'Sort notes');
  sort.append(new Option('Most recent', 'recent'), new Option('Oldest first', 'oldest'));
  filters.append(scope, sort); root.append(filters, status, list); host.append(root);
  let notes = [], editing = null, busy = false, timeTimer;
  const refreshTime = () => {
    if (!context.isVideo) { clearInterval(timeTimer); return; }
    if (!create.isConnected) return;
    if (!editing && !composer.childElementCount) {
      const seconds = videoControl?.getTime();
      create.disabled = !Number.isFinite(seconds);
      create.textContent = create.disabled ? 'Video time unavailable' : 'Create a new note at ' + format(seconds);
    }
  };
  if (context.isVideo) { refreshTime(); timeTimer = setInterval(() => { if (!root.isConnected) clearInterval(timeTimer); else refreshTime(); }, 1000); }

  function formatted(text) {
    const out = make('div', '', 'video-note-text');
    const pattern = /(\*\*([^*]+)\*\*|_([^_]+)_|\x60([^\x60]+)\x60)/g;
    let last = 0;
    for (const m of text.matchAll(pattern)) {
      out.append(document.createTextNode(text.slice(last, m.index)));
      out.append(make(m[2] ? 'strong' : m[3] ? 'em' : 'code', m[2] || m[3] || m[4]));
      last = m.index + m[0].length;
    }
    out.append(document.createTextNode(text.slice(last))); return out;
  }
  function draw() {
    list.replaceChildren();
    const visible = notes.filter(n => scope.value === 'all' || n.lessonId === lessonId);
    if (sort.value === 'oldest') visible.reverse();
    status.replaceChildren();
    if (!visible.length) {
      status.textContent = context.isVideo
        ? 'Click the "Create a new note" box, the "+" button, or press "B" to make your first note.'
        : 'No saved video notes to show.';
    }
    for (const note of visible) {
      const row = make('article', '', 'video-note-row');
      const head = make('div', '', 'video-note-heading');
      const jump = button(format(note.seconds), 'video-note-time', () => {
        context.openVideo(note.lessonId, note.seconds);
      });
      head.append(jump, make('strong', note.title));
      if (context.isVideo && note.lessonId === lessonId) {
        const edit = button('Edit', 'video-note-action', () => openEditor(note));
        const remove = button('Delete', 'video-note-action', async () => {
          if (!confirm('Delete this note?')) return;
          remove.disabled = true;
          try { await courseApi.request(base + '/' + note.id, { method: 'DELETE', signedIn: true }); await load(); }
          catch (error) { status.textContent = error.message || 'Could not delete note.'; }
          finally { remove.disabled = false; }
        });
        head.append(edit, remove);
      }
      const body = make('div', '', 'video-note-body'); body.append(formatted(note.body));
      row.append(head, body); list.append(row);
    }
  }
  async function load() {
    status.textContent = 'Loading notes…';
    try {
      const result = await courseApi.request(base, { signedIn: true });
      if (!root.isConnected) return;
      notes = Array.isArray(result.notes) ? result.notes : []; draw();
    } catch (error) {
      if (!root.isConnected) return;
      status.replaceChildren(document.createTextNode('Notes could not be loaded. '));
      const retry = button('Try again', 'video-note-action', load);
      status.append(retry);
    }
  }
  function closeEditor() {
    editing = null; composer.replaceChildren(); create.hidden = false; refreshTime(); create.focus();
  }
  function openEditor(note = null) {
    if (!context.isVideo || busy || (!note && !Number.isFinite(videoControl?.getTime()))) return;
    editing = note;
    create.hidden = true; composer.replaceChildren();
    const seconds = note?.seconds ?? videoControl?.getTime() ?? 0;
    const editor = make('div', '', 'video-note-editor');
    const toolbar = make('div', '', 'video-note-toolbar'); toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', 'Note formatting');
    const input = make('textarea'); input.maxLength = 1000; input.rows = 4;
    input.setAttribute('aria-label', 'Note text'); input.placeholder = 'Write your note…'; input.value = note?.body || '';
    const editorStatus = make('p', '', 'video-notes-status'); editorStatus.setAttribute('role', 'alert');
    const count = make('small', String(1000 - input.value.length), 'video-note-count');
    input.oninput = () => { count.textContent = String(1000 - input.value.length); };
    for (const [label, symbol, prefix, suffix] of [
      ['Bold', 'B', '**', '**'], ['Italic', 'I', '_', '_'], ['Bulleted list', '•', '- ', ''],
      ['Numbered list', '1.', '1. ', ''], ['Code', '‹›', '\x60', '\x60']
    ]) {
      const tool = button(symbol, 'video-note-tool', () => {
        const start = input.selectionStart, end = input.selectionEnd;
        const value = input.value.slice(start, end) || 'text';
        const insert = prefix + value + suffix;
        if (input.value.length - (end - start) + insert.length > 1000) return;
        input.setRangeText(insert, start, end, 'end'); input.dispatchEvent(new Event('input')); input.focus();
      });
      tool.title = label; tool.setAttribute('aria-label', label); toolbar.append(tool);
    }
    toolbar.append(count); editor.append(toolbar, input);
    const actions = make('div', '', 'video-note-editor-actions');
    const cancel = button('Cancel', 'btn btn-outline', closeEditor);
    const save = button('Save note', 'btn btn-primary', async () => {
      if (busy || !input.value.trim()) { input.focus(); return; }
      editorStatus.textContent = '';
      busy = save.disabled = true;
      try {
        await courseApi.request(base + (note ? '/' + note.id : ''), {
          method: note ? 'PUT' : 'POST', signedIn: true,
          body: note ? { body: input.value.trim() } : { lessonId, seconds, body: input.value.trim() }
        });
        closeEditor(); await load();
      } catch (error) { editorStatus.textContent = error.message || 'Could not save note. Try again.'; }
      finally { busy = save.disabled = false; }
    });
    actions.append(cancel, save);
    const line = make('div', '', 'video-note-editor-line');
    line.append(make('span', format(seconds), 'video-note-time'), editor);
    composer.append(line, editorStatus, actions); input.focus();
  }
  const onShortcut = event => {
    if (!root.isConnected) { document.removeEventListener('keydown', onShortcut); return; }
    if (!context.isVideo || event.key.toLowerCase() !== 'b' || event.ctrlKey || event.metaKey || event.altKey ||
        event.shiftKey || event.repeat || composer.childElementCount ||
        event.target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault(); openEditor();
  };
  if (context.isVideo) document.addEventListener('keydown', onShortcut);
  scope.onchange = sort.onchange = draw;
  load();
}