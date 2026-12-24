(() => {
  function element(tag, text = '', className = '') {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  class CompilerWorkspace extends HTMLElement {
    connectedCallback() {
      if (this.childElementCount) return;
      const config = this.config || {};
      const draftKey = config.userId && config.userId !== 'guest' && config.courseId && config.lessonId
        ? 'aotms-code-draft:' + config.userId + ':' + config.courseId + ':' + config.lessonId
        : '';

      const grid = element('div', '', 'compiler-workspace-grid');
      const problem = element('section', '', 'compiler-problem-pane');
      problem.setAttribute('aria-label', 'Problem statement');
      problem.append(element('h3', config.lessonTitle || config.title || 'Coding exercise'));

      const desc = config.description || config.lessonDescription || '';
      if (desc) problem.append(element('p', desc, 'course-learning-reading'));
      if (config.instructions) {
        problem.append(element('h4', 'Instructions'), element('p', config.instructions, 'course-learning-reading'));
      }
      if (config.inputFormat) {
        problem.append(element('h4', 'Input format'), element('p', config.inputFormat, 'course-learning-reading'));
      }
      if (config.outputFormat) {
        problem.append(element('h4', 'Expected output format'), element('p', config.outputFormat, 'course-learning-reading'));
      }
      if (config.constraints) {
        problem.append(element('h4', 'Constraints'), element('p', config.constraints, 'course-learning-reading'));
      }
      if (config.sampleTests?.length) {
        problem.append(element('h4', 'Sample tests'));
        config.sampleTests.forEach((item, index) => {
          const card = element('div', '', 'compiler-sample-card');
          card.append(
            element('strong', 'Sample ' + (index + 1)),
            element('pre', 'Input:\n' + (item.input || '(none)') + '\n\nExpected output:\n' + (item.expected || ''))
          );
          problem.append(card);
        });
      }

      const form = element('form', '', 'compiler-form compiler-editor-pane');
      const header = element('div', '', 'compiler-editor-header');
      const languageLabel = element('label', 'Language', 'compiler-lang-label');
      const language = element('select');
      language.required = true;
      languageLabel.append(language);
      header.append(languageLabel);

      const editorLabel = element('label', 'Source code', 'compiler-code-label');
      const editorWrap = element('div', '', 'compiler-editor-wrap');
      const gutter = element('div', '1', 'compiler-line-numbers');
      gutter.setAttribute('aria-hidden', 'true');
      const editor = element('textarea', '', 'compiler-code-textarea');
      editor.value = config.starter || '';
      editor.required = true;
      editor.spellcheck = false;
      editor.rows = 14;
      editor.maxLength = 16000;
      editorWrap.append(gutter, editor);
      editorLabel.append(editorWrap);

      const syncLines = () => {
        const count = Math.max(1, editor.value.split('\n').length);
        gutter.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
      };
      syncLines();

      editor.addEventListener('input', () => {
        syncLines();
        if (draftKey) {
          try { localStorage.setItem(draftKey, editor.value); } catch { /* ignore */ }
        }
      });
      editor.addEventListener('scroll', () => { gutter.scrollTop = editor.scrollTop; });
      editor.addEventListener('keydown', e => {
        if (e.key === 'Tab') {
          e.preventDefault();
          editor.setRangeText('    ', editor.selectionStart, editor.selectionEnd, 'end');
          syncLines();
          if (draftKey) {
            try { localStorage.setItem(draftKey, editor.value); } catch { /* ignore */ }
          }
        }
      });

      const inputLabel = element('label', 'Standard input (custom run)', 'compiler-stdin-label');
      const stdin = element('textarea');
      stdin.rows = 3;
      stdin.maxLength = 4000;
      stdin.value = config.input || '';
      inputLabel.append(stdin);

      const controls = element('div', '', 'compiler-controls');
      const run = element('button', 'Run code', 'btn btn-outline');
      run.type = 'submit';
      controls.append(run);
      if (config.judgePath) {
        const sampleBtn = element('button', 'Run sample tests', 'btn btn-outline');
        sampleBtn.type = 'submit';
        sampleBtn.value = 'sample';
        const submitBtn = element('button', 'Submit solution', 'btn btn-primary');
        submitBtn.type = 'submit';
        submitBtn.value = 'submit';
        controls.append(sampleBtn, submitBtn);
      }
      const reset = element('button', 'Reset code', 'btn btn-outline');
      reset.type = 'button';
      reset.addEventListener('click', () => {
        if (confirm('Restore the starter code? Your current edits will be lost.')) {
          editor.value = config.starter || '';
          syncLines();
          if (draftKey) {
            try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
          }
          status.textContent = 'Starter code restored.';
        }
      });
      controls.append(reset);

      const status = element('p', '', 'compiler-status');
      status.setAttribute('role', 'status');
      const output = element('pre', 'Run code to see the result.', 'compiler-output');
      output.tabIndex = 0;
      output.setAttribute('aria-label', 'Execution output');

      form.append(header, editorLabel, inputLabel, controls, status, output);
      if (problem.childElementCount > 1 || config.sampleTests?.length) {
        grid.append(problem, form);
        this.append(grid);
      } else {
        this.append(form);
      }

      const buttons = [...controls.querySelectorAll('button')];
      const setBusy = busy => buttons.forEach(button => { button.disabled = busy; });
      setBusy(true);

      let restoredDraft = null;
      if (draftKey) {
        try { restoredDraft = localStorage.getItem(draftKey); } catch { /* ignore */ }
      }
      if (restoredDraft !== null) {
        editor.value = restoredDraft;
        syncLines();
      }

      const requests = [courseApi.request('compiler/languages', { signedIn: true })];
      if (config.submissionPath && restoredDraft === null) {
        requests.push(courseApi.request(config.submissionPath, { signedIn: true }).catch(() => ({ submission: null })));
      }

      Promise.all(requests).then(([items, subResult]) => {
        if (!this.isConnected) return;
        for (const item of items.filter(item => !config.language || item.id === config.language)) {
          language.append(new Option(item.name, item.id));
        }
        if (subResult?.submission?.sourceCode && restoredDraft === null) {
          editor.value = subResult.submission.sourceCode;
          syncLines();
          status.textContent = 'Restored your last submission (' + subResult.submission.passed + ' of ' + subResult.submission.total + ' tests passed).';
        }
        setBusy(!language.value);
      }).catch(error => {
        status.textContent = error.message || 'Could not load compiler languages.';
      });

      const formatMetrics = result => {
        const parts = [];
        if (result.time !== undefined && result.time !== null && result.time !== '') parts.push(result.time + 's');
        if (result.memory !== undefined && result.memory !== null && result.memory !== '') parts.push(Math.round(Number(result.memory) / 1024 * 10) / 10 + ' MB');
        return parts.length ? ' (' + parts.join(' · ') + ')' : '';
      };

      const details = result => [
        result.status + formatMetrics(result),
        result.stdout && 'Output:\n' + result.stdout,
        result.stderr && 'Errors:\n' + result.stderr,
        result.compilerOutput && 'Compiler message:\n' + result.compilerOutput,
      ].filter(Boolean).join('\n\n');

      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (run.disabled) return;
        const mode = event.submitter?.value;
        const body = { language: language.value, source: editor.value, stdin: stdin.value };
        let path = 'compiler/run';
        if (mode && config.judgePath) {
          path = config.judgePath;
          body.mode = mode;
        }
        setBusy(true);
        status.textContent = mode === 'submit' ? 'Grading submission…' : 'Running…';
        output.textContent = '';
        try {
          const result = await courseApi.request(path, { method: 'POST', signedIn: true, body, timeout: 28000 });
          if (mode) {
            status.textContent = result.passed + ' of ' + result.total + ' tests passed' +
              (mode === 'submit' && result.allPassed ? ' · Exercise passed!' : '');
            output.textContent = result.samples.map((sample, index) =>
              'Sample ' + (index + 1) + (sample.passed ? ' · Passed' : ' · Failed') + '\n' + details(sample)
            ).join('\n\n') || (result.allPassed ? 'All tests passed.' : 'Hidden test details are private.');
            if (mode === 'submit' && result.allPassed) {
              this.dispatchEvent(new CustomEvent('code-complete', { bubbles: true, detail: result }));
            }
          } else {
            status.textContent = result.status + formatMetrics(result);
            output.textContent = details(result);
          }
        } catch (error) {
          status.textContent = error.message || 'The compiler is unavailable.';
        } finally {
          setBusy(false);
        }
      });
    }
  }

  customElements.define('compiler-workspace', CompilerWorkspace);
})();
