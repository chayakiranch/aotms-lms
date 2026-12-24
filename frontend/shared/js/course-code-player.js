/* Browser practice runner: opaque-origin sandbox plus a disposable worker and execution timeout. */
class CourseCodePlayer extends HTMLElement {
  connectedCallback() {
    if (this.ready) return;
    this.ready = true;
    const config = this.config || {};
    const langName = config.language === 'javascript' ? 'JavaScript' : 'Python';

    const grid = courseNode('div', '', 'compiler-workspace-grid');
    const problem = courseNode('section', '', 'compiler-problem-pane');
    problem.setAttribute('aria-label', 'Problem statement');
    const heading = courseNode('h3', config.lessonTitle || config.title || 'Coding exercise');
    problem.append(heading);

    const descText = config.description || config.lessonDescription || '';
    if (descText) problem.append(courseNode('p', descText, 'course-learning-reading'));
    if (config.instructions) {
      problem.append(courseNode('h4', 'Instructions'), courseNode('p', config.instructions, 'course-learning-reading'));
    }
    if (config.inputFormat) {
      problem.append(courseNode('h4', 'Input format'), courseNode('p', config.inputFormat, 'course-learning-reading'));
    }
    if (config.outputFormat) {
      problem.append(courseNode('h4', 'Expected output format'), courseNode('p', config.outputFormat, 'course-learning-reading'));
    }
    if (config.constraints) {
      problem.append(courseNode('h4', 'Constraints'), courseNode('p', config.constraints, 'course-learning-reading'));
    }

    const samples = Array.isArray(config.sampleTests) && config.sampleTests.length
      ? config.sampleTests
      : (config.expected ? [{ input: config.input || '', expected: config.expected }] : []);
    if (samples.length) {
      problem.append(courseNode('h4', 'Sample test cases'));
      samples.forEach((item, index) => {
        const card = courseNode('div', '', 'compiler-sample-card');
        card.append(
          courseNode('strong', 'Sample ' + (index + 1)),
          courseNode('pre', 'Input:\n' + (item.input || '(none)') + '\n\nExpected output:\n' + (item.expected || ''))
        );
        problem.append(card);
      });
    }

    const workspace = courseNode('section', '', 'compiler-editor-pane');
    const header = courseNode('div', '', 'compiler-editor-header');
    header.append(courseNode('span', 'Language: ' + langName, 'compiler-lang-badge'));

    const editorWrap = courseNode('div', '', 'compiler-editor-wrap');
    const gutter = courseNode('div', '1', 'compiler-line-numbers');
    gutter.setAttribute('aria-hidden', 'true');
    const editor = courseNode('textarea', '', 'compiler-code-textarea');
    editor.value = config.starter || '';
    editor.spellcheck = false;
    editor.setAttribute('aria-label', langName + ' code editor');
    editorWrap.append(gutter, editor);

    const syncLines = () => {
      const count = Math.max(1, editor.value.split('\n').length);
      gutter.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
    };
    syncLines();
    editor.addEventListener('input', syncLines);
    editor.addEventListener('scroll', () => { gutter.scrollTop = editor.scrollTop; });
    editor.addEventListener('keydown', e => {
      if (e.key === 'Tab') {
        e.preventDefault();
        editor.setRangeText('    ', editor.selectionStart, editor.selectionEnd, 'end');
        syncLines();
      }
    });

    const inputLabel = courseNode('label', 'Standard input (one value per line)', 'compiler-stdin-label');
    const input = courseNode('textarea');
    input.rows = 2;
    input.value = config.input || '';
    inputLabel.append(input);

    const controls = courseNode('div', '', 'compiler-controls');
    const makeBtn = (text, cls, fn) => {
      const b = courseNode('button', text, cls);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    };
    const run = makeBtn('Run code', 'btn btn-primary', () => execute());
    const stop = makeBtn('Stop', 'btn btn-outline', () => {
      this.stop?.();
      state.textContent = 'Execution stopped.';
      run.disabled = false; run.removeAttribute('aria-busy');
      stop.disabled = true;
    });
    stop.disabled = true;
    const reset = makeBtn('Reset code', 'btn btn-outline', () => {
      if (confirm('Restore the starter code? Your current edits will be lost.')) {
        editor.value = config.starter || '';
        syncLines();
      }
    });
    controls.append(run, stop, reset);

    const state = courseNode('p', '', 'compiler-status');
    state.setAttribute('role', 'status');
    const output = courseNode('pre', 'Run your code to see the output.', 'compiler-output');
    output.setAttribute('role', 'log');
    output.setAttribute('aria-label', 'Code output');

    workspace.append(header, editorWrap, inputLabel, controls, state, output);
    grid.append(problem, workspace);
    this.append(grid);

    const workerCode = `self.onmessage=async(e)=>{const c=e.data;let output='';const emit=(s)=>{output+=(output?'\\n':'')+String(s);if(output.length>50000)throw Error('Output limit reached.');self.postMessage({kind:'output',text:output});};try{if(c.language==='python'){importScripts('https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js');const py=await loadPyodide({indexURL:'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',stdout:emit,stderr:emit});let lines=(c.input||'').split('\\n'),i=0;py.setStdin({stdin:()=>lines[i++]??null});self.postMessage({kind:'running'});await py.runPythonAsync(c.code);}else{self.console={log:(...a)=>emit(a.join(' ')),error:(...a)=>emit(a.join(' '))};self.postMessage({kind:'running'});const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;await new AsyncFunction('input',c.code)(c.input);}self.postMessage({kind:'done',text:output});}catch(e){self.postMessage({kind:'error',text:e.message});}};`;

    const execute = () => {
      this.stop?.();
      run.disabled = true; run.setAttribute('aria-busy', 'true');
      stop.disabled = false;
      output.textContent = '';
      state.textContent = config.language === 'javascript' ? 'Starting…' : 'Loading Python runtime…';
      const token = crypto.randomUUID();
      const frame = courseNode('iframe');
      frame.hidden = true;
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.title = 'Isolated code runner';
      const script = `const token=${JSON.stringify(token)};const worker=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(workerCode)}],{type:'text/javascript'})));worker.onmessage=e=>parent.postMessage({token,...e.data},'*');worker.onerror=e=>parent.postMessage({token,kind:'error',text:e.message},'*');onmessage=e=>{if(e.source===parent&&e.data.token===token)worker.postMessage(e.data.config);};parent.postMessage({token,kind:'ready'},'*');`;
      frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' blob: https://cdn.jsdelivr.net; worker-src blob:; connect-src https://cdn.jsdelivr.net"><script>' + script.replace(/<\/script/gi, '<\\/script') + '<\/script>';
      let timer;
      const cleanup = () => {
        clearTimeout(timer);
        window.removeEventListener('message', receive);
        frame.remove();
        this.stop = null;
      };
      const finish = (message) => {
        state.textContent = message;
        run.disabled = false; run.removeAttribute('aria-busy');
        stop.disabled = true;
        cleanup();
      };
      const receive = e => {
        if (e.source !== frame.contentWindow || e.data?.token !== token) return;
        const { kind, text } = e.data;
        if (kind === 'ready') frame.contentWindow.postMessage({ token, config: { language: config.language || 'python', code: editor.value, input: input.value } }, '*');
        if (kind === 'running') {
          state.textContent = 'Running…';
          clearTimeout(timer);
          timer = setTimeout(() => finish('Stopped: execution exceeded 10 seconds.'), 10000);
        }
        if (kind === 'output') output.textContent = String(text).slice(0, 50000);
        if (kind === 'error') {
          output.textContent = String(text);
          finish('Fix the error and try again.');
        }
        if (kind === 'done') {
          output.textContent = String(text) || '(No output)';
          const matches = config.expected && String(text).trim() === config.expected.trim();
          finish(config.expected ? (matches ? 'Output matches the expected result.' : 'Output does not match yet. Try again.') : 'Run completed.');
        }
      };
      this.stop = cleanup;
      window.addEventListener('message', receive);
      this.append(frame);
      timer = setTimeout(() => finish('The runtime could not load. Check your connection and try again.'), 60000);
    };
  }

  disconnectedCallback() {
    this.stop?.();
    this.ready = false;
    this.replaceChildren();
  }
}
customElements.define('course-code-player', CourseCodePlayer);
