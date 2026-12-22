(() => {
  const language = document.querySelector('#compilerLanguage');
  const editor = document.querySelector('#compilerSource');
  const file = document.querySelector('#compilerFile');
  const cursor = document.querySelector('#compilerCursor');
  const gutter = document.querySelector('#compilerGutter pre');
  const input = document.querySelector('#compilerInput');
  const output = document.querySelector('#compilerOutput');
  const status = document.querySelector('#compilerRunState');
  const run = document.querySelector('#compilerRun');
  const stop = document.querySelector('#compilerStop');
  const programs = {
    python: ['main.py', 'print("Hello from AOTMS!")\n'],
    javascript: ['main.js', 'console.log("Hello from AOTMS!");\n'],
  };
  const drafts = new Map();
  let active = language.value;
  let leaveEditor = false;
  let cancelRun;

  function finish(label) {
    cancelRun = undefined;
    status.textContent = label;
    run.disabled = false; run.removeAttribute('aria-busy');
    stop.disabled = true;
    language.disabled = false;
  }

  run.addEventListener('click', () => {
    if (cancelRun) return;
    if (!editor.value.trim()) {
      status.textContent = 'Enter code first.';
      editor.focus();
      return;
    }
    if (editor.value.length > 16000 || input.value.length > 4000) {
      status.textContent = 'Use up to 16,000 code and 4,000 input characters.';
      return;
    }
    output.textContent = '';
    run.disabled = true; run.setAttribute('aria-busy', 'true');
    stop.disabled = false;
    language.disabled = true;
    status.textContent = active === 'python' ? 'Loading Python…' : 'Starting…';
    cancelRun = compilerBrowserRunner.start({language: active, source: editor.value, input: input.value}, ({kind, text}) => {
      if (kind === 'running') status.textContent = 'Running…';
      if (kind === 'output' || kind === 'errorOutput' || kind === 'failed') {
        output.append(document.createTextNode(text + '\n'));
      }
      if (kind === 'done') {
        if (!output.textContent) output.textContent = '(No output)';
        finish('Finished');
      } else if (kind === 'failed') finish('Execution failed');
    });
  });
  stop.addEventListener('click', () => {
    cancelRun?.();
    finish('Stopped');
    run.focus();
  });
  window.addEventListener('pagehide', () => {
    if (cancelRun) {
      cancelRun();
      finish('Stopped');
    }
  });

  function syncScroll() {
    gutter.style.transform = 'translateY(' + -editor.scrollTop + 'px)';
  }

  function updateCursor() {
    const before = editor.value.slice(0, editor.selectionStart);
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    cursor.textContent = 'Line ' + line + ', Column ' + column;
  }

  function updateEditor() {
    const lines = editor.value.split('\n').length;
    gutter.textContent = Array.from({length: lines}, (_, index) => index + 1).join('\n');
    syncScroll();
    updateCursor();
  }

  function openFile(source) {
    file.textContent = programs[active][0];
    editor.value = source;
    editor.setSelectionRange(0, 0);
    editor.scrollTop = 0;
    editor.scrollLeft = 0;
    updateEditor();
  }

  language.addEventListener('change', () => {
    drafts.set(active, editor.value);
    active = language.value;
    openFile(drafts.get(active) ?? programs[active][1]);
  });

  document.querySelector('#compilerReset').addEventListener('click', () => {
    if (editor.value !== programs[active][1] && !window.confirm('Reset this file to its starter code?')) return;
    openFile(programs[active][1]);
    editor.focus();
  });

  editor.addEventListener('input', updateEditor);
  editor.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      leaveEditor = true;
      return;
    }
    const insertIndent = event.key === 'Tab' && !event.shiftKey && !leaveEditor;
    leaveEditor = false;
    if (!insertIndent) return;
    event.preventDefault();
    editor.setRangeText('    ', editor.selectionStart, editor.selectionEnd, 'end');
    updateEditor();
  });
  editor.addEventListener('blur', () => { leaveEditor = false; });
  editor.addEventListener('scroll', syncScroll);
  for (const event of ['select', 'keyup', 'click']) editor.addEventListener(event, updateCursor);
  openFile(programs[active][1]);
})();
