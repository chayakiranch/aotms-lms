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
    c: ['main.c', '#include <stdio.h>\n\nint main(void) {\n    printf("Hello from AOTMS!\\n");\n    return 0;\n}\n'],
    cpp: ['main.cpp', '#include <iostream>\n\nint main() {\n    std::cout << "Hello from AOTMS!\\n";\n    return 0;\n}\n'],
    java: ['Main.java', 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from AOTMS!");\n    }\n}\n'],
  };
  const drafts = new Map();
  let active = language.value;
  let leaveEditor = false;
  let runController;

  function finish(label) {
    runController = undefined;
    status.textContent = label;
    run.disabled = false; run.removeAttribute('aria-busy');
    stop.disabled = true;
    language.disabled = false;
  }

  run.addEventListener('click', () => {
    if (runController) return;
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
    status.textContent = 'Running on Judge0 CE…';
    runController = new AbortController();
    courseApi.request('compiler/run', {
      method: 'POST', signedIn: true, timeout: 28000, signal: runController.signal,
      body: {language: active, source: editor.value, stdin: input.value}
    }).then(result => {
      const sections = [result.status];
      if (result.stdout) sections.push('Output:\n' + result.stdout);
      if (result.stderr) sections.push('Errors:\n' + result.stderr);
      if (result.compilerOutput) sections.push('Compiler message:\n' + result.compilerOutput);
      if (result.time != null) sections.push('Time: ' + result.time + 's');
      if (result.memory != null) sections.push('Memory: ' + Math.round(Number(result.memory) / 1024 * 10) / 10 + ' MB');
      output.textContent = sections.join('\n\n') || '(No output)';
      finish(result.status || 'Finished');
    }).catch(error => {
      if (error.name === 'AbortError') return;
      output.textContent = error.message || 'The code runner is unavailable.';
      finish('Execution failed');
    });
  });
  stop.addEventListener('click', () => {
    runController?.abort();
    finish('Stopped');
    run.focus();
  });
  window.addEventListener('pagehide', () => {
    if (runController) {
      runController.abort();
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
