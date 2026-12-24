class CourseAssessmentPlayer extends HTMLElement {
  static observedAttributes = ['data-lesson'];

  attributeChangedCallback(name, previous, value) {
    if (!this.isConnected || previous === value) return;
    this.disconnectedCallback();
    queueMicrotask(() => { if (this.isConnected) this.connectedCallback(); });
  }

  connectedCallback() {
    if (this.initialized) return;
    const key = this.getAttribute('data-lesson');
    if (!key && !this.previewLesson) return;
    const [course, module, lesson] = (key || '').split(':');
    const entry = courseAuthoring.read(course);
    const record = this.previewLesson || this.lessonRecord || entry.published?.curriculum?.[Number(module)]?.lessons?.[Number(lesson)]; // [CHANGED]
    if (!record?.assessment || record.locked) return;
    this.initialized = true;
    if (this.serverExam) {
      this.cleanup = mountFinalExam(this, record.assessment, this.serverExam);
      return;
    }
    const assessment = normalizeCourseAssessment(record.assessment); // [CHANGED] Trim unused C/D choices in an unsaved true/false preview.
    const hosted = Boolean(globalThis.aotmsHostedCourses) && !this.previewLesson;
    /* [CHANGED] Stable lesson identity survives module reorder and unrelated publication changes. */
    const identity = typeof courseAccess !== 'undefined' ? courseAccess.user() : 'guest';
    const storageKey = 'aotms-assessment-v2:' + identity + ':' + course + ':' + (record.id || key) + ':' + JSON.stringify(assessment);
    let saved = { count: 0, sets: [], answers: [] };
    if (!this.previewLesson) {
      try { saved = JSON.parse(localStorage.getItem(storageKey)) || saved; } catch { /* Work in memory. */ }
    }
    const store = () => {
      if (this.previewLesson) return;
      try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch { /* Work in memory. */ }
    };
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const heading = document.createElement('h3');
    heading.textContent = record.type === 'exam' ? 'Exam' : 'Quiz';
    const rules = document.createElement('p');
    rules.textContent = [
      (assessment.count || record.assessment.bankSize || assessment.questions.length) + ' questions',
      assessment.minutes ? assessment.minutes + ' min' : 'Untimed',
      assessment.pass + '% to pass',
      assessment.attempts ? assessment.attempts + ' attempt(s)' : 'Unlimited attempts'
    ].join(' · ');
    const instructions = document.createElement('p');
    instructions.textContent = assessment.instructions;
    const area = document.createElement('div');
    this.append(heading, rules, instructions, status, area);
    /* [NEW] Explicit exam consent and browser-enforced interruption handling. */
    const strict = record.type === 'exam' && assessment.fullscreen !== false;
    const consent = document.createElement('input'); consent.type='checkbox';
    const consentLabel = document.createElement('label');
    consentLabel.append(consent,' I understand: the first two fullscreen exits or tab switches require returning to fullscreen. The third fails the attempt. Refreshing or closing the page cancels it.');
    if (strict) { this.insertBefore(consentLabel,area); this.insertBefore(document.createElement('br'),area); }
    let active = false, submitting = false, interrupted = false;
    let finishRequest = Promise.resolve();
    const recordResult = (state, percent, reason = '') => {
      if (this.previewLesson || this.gradePractice || typeof courseAccess === 'undefined') return;
      try {
        courseAccess.recordResult({
          id: saved.resultId || (saved.resultId = crypto.randomUUID()),
          course, lesson: record.title, type: record.type, state, percent, reason,
          date: new Date().toISOString(),
          remaining: assessment.attempts ? Math.max(0, assessment.attempts - saved.count) : null
        });
      } catch { /* An unavailable history store must not interrupt an exam. */ }
    };
    const leaveFullscreen = () => { this.removeAttribute('data-running'); if(document.fullscreenElement===this)document.exitFullscreen().catch(()=>{}); };
    const cancel = (reason, failed = false) => {
      if(!active||submitting)return;
      active=false; interrupted=false;
      clearInterval(this.timer);
      saved.view=null; saved.result=null; saved.cancelled=reason;
      recordResult(failed ? 'Failed' : 'Canceled', failed ? 0 : null, reason);
      store(); leaveFullscreen(); paint();
      if (hosted) finishRequest = request('end', { token: saved.token, failed }).catch(() => {});
    };
    const interrupt = () => {
      if (!strict || !active || submitting || interrupted) return;
      interrupted = true;
      saved.exits = (saved.exits || 0) + 1;
      if (saved.exits >= 3) {
        cancel('You left the exam screen 3 times. This attempt failed. Try again if you have attempts remaining.', true);
        return;
      }
      store();
      paint();
    };
    const onFullscreen=()=>{if(document.fullscreenElement!==this)interrupt();};
    const onVisibility=()=>{if(document.hidden)interrupt();};
    const onLeave=()=>{if(strict)cancel('Exam cancelled because the page was closed or refreshed.');};
    document.addEventListener('fullscreenchange',onFullscreen);document.addEventListener('visibilitychange',onVisibility);window.addEventListener('pagehide',onLeave);
    this.cleanup=()=>{onLeave();document.removeEventListener('fullscreenchange',onFullscreen);document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',onLeave);leaveFullscreen();};
    const request = async (action, extra = {}) => {
      const response = await fetch('api/assessment', {
        method: 'POST', keepalive: action === 'end', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra })
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'The assessment service is unavailable.');
      return data;
    };
    const button = (label, run) => {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'l-btn';
      control.textContent = label;
      control.addEventListener('click', async () => {
        control.disabled = true; control.setAttribute('aria-busy', 'true');
        status.textContent = '';
        try { await run(); } catch (error) { status.textContent = error.message; }
        finally { control.disabled = false; control.removeAttribute('aria-busy'); }
      });
      return control;
    };
    const start = async () => {
      if (assessment.attempts && saved.count >= assessment.attempts) throw Error('You have used all available attempts in this browser.');
      if (strict && !consent.checked) throw Error('Accept the exam rules before starting.');
      if (strict) {
        if(!this.requestFullscreen)throw Error('Fullscreen exams are unavailable in this browser. Use a supported desktop browser.');
        try { await this.requestFullscreen(); } catch { throw Error('Fullscreen was not allowed. Try again to start the exam.'); }
      }
      saved.answers = [];
      saved.result = null;
      saved.cancelled = null;
      try {
      await finishRequest;
      if (hosted) {
        let browser = localStorage.getItem('aotms-assessment-browser');
        if (!browser) {
          browser = crypto.randomUUID();
          localStorage.setItem('aotms-assessment-browser', browser);
        }
        const { token, ...view } = await request('start', { browser, course, module: Number(module), lesson: Number(lesson) });
        saved.token = token;
        saved.view = view;
      } else if (this.gradePractice) {
        if (!assessment.questions.length) throw Error('The practice quiz is unavailable.');
        saved.view = { deadline: null, questions: assessment.questions.map(({text, choices}) => ({text, choices})) };
      } else {
        if (assessment.attempts && saved.count >= assessment.attempts) throw Error('You have used all available attempts in this tab.');
        saved.attempt = createCourseAttempt(assessment, record.type === 'exam' ? saved.sets : [], record.type === 'exam');
        saved.sets.push(saved.attempt.key);
        saved.view = courseAttemptView(saved.attempt);
      }
      saved.count++;
      saved.exits = 0;
      saved.resultId = crypto.randomUUID();
      active=true;
      if(strict)this.setAttribute('data-running','');
      store();
      paint();
      if (strict && (document.fullscreenElement !== this || document.hidden)) interrupt();
      } catch(error) { leaveFullscreen();throw error; }
    };
    let answerQueue = Promise.resolve();
    const submit = async () => {
      if (submitting || !saved.view) return;
      submitting=true;
      clearInterval(this.timer);
      try {
      await answerQueue;
      saved.result = this.gradePractice
        ? await this.gradePractice(saved.view.questions.map((_, index) => saved.answers[index] ?? null))
        : hosted ? (await request('submit', { token: saved.token, answers: saved.answers })).result
          : gradeCourseAttempt(saved.attempt, saved.answers);
      saved.view = null;
      active=false;leaveFullscreen();
      recordResult(saved.result.passed ? 'Passed' : 'Failed', saved.result.percent);
      store();
      this.dispatchEvent(new CustomEvent('assessment-complete',{bubbles:true,detail:saved.result}));
      paint();
      } catch (error) {
        status.textContent = error.message;
      } finally { submitting=false; }
    };
    const paint = () => {
      clearInterval(this.timer);
      area.replaceChildren();
      consentLabel.hidden=Boolean(saved.view);
      if(saved.cancelled)status.textContent=saved.cancelled;
      if (saved.result) {
        const { percent, passed, correct, total, feedback } = saved.result;
        status.textContent = correct + ' of ' + total + ' correct (' + percent + '%). ' + (passed ? 'Passed.' : 'Below the pass mark.');
        (assessment.feedback === 'never' ? [] : feedback || []).forEach((item, index) => {
          const line = document.createElement('p');
          line.textContent = 'Question ' + (index + 1) + ': ' + (item.correct ? 'Correct.' : 'Correct answer: ' + item.answer + '.') + ' ' + item.explanation;
          area.append(line);
        });
      }
      if (!saved.view) {
        const begin=button(saved.result || saved.cancelled ? 'Try again' : 'Start ' + heading.textContent.toLowerCase(), start);
        begin.disabled=Boolean(assessment.attempts&&saved.count>=assessment.attempts);
        area.append(begin);
        if(begin.disabled)area.append(document.createTextNode(' Attempt limit reached.'));
        return;
      }
      if (interrupted) {
        status.textContent = 'You left the exam screen ' + saved.exits + ' of 3 times. Return to fullscreen to continue. The timer keeps running.';
        area.append(button('Return to fullscreen', async () => {
          await this.requestFullscreen();
          if (document.fullscreenElement === this && !document.hidden) {
            interrupted = false;
            status.textContent = saved.exits + ' of 3 exits used. Exam resumed.';
            paint();
          }
        }));
      }
      if (!interrupted) saved.view.questions.forEach((question, index) => {
        const group = document.createElement('fieldset');
        const label = document.createElement('legend');
        label.textContent = (index + 1) + '. ' + question.text;
        group.append(label);
        question.choices.forEach((choice, option) => {
          const input = document.createElement('input');
          input.type = 'radio';
          input.name = 'assessment-' + course + '-' + module + '-' + lesson + '-' + index;
          input.checked = saved.answers[index] === option;
          input.addEventListener('change', () => {
            saved.answers[index] = option;
            store();
            if (hosted) {
              const answers = [...saved.answers];
              const token = saved.token;
              answerQueue = answerQueue.then(() => request('answers', { token, answers }))
                .catch(() => { status.textContent = 'Answer saved in this tab. The server could not be reached.'; });
            }
          });
          const wrapper = document.createElement('label');
          wrapper.append(input, ' ' + choice);
          group.append(wrapper);
        });
        area.append(group);
      });
      const submitButton = button('Submit answers', submit);
      if (!interrupted) area.append(submitButton);
      if (saved.view.deadline) {
        const tick = () => {
          const remaining = Math.max(0, Math.ceil((saved.view.deadline - Date.now()) / 1000));
          if (!interrupted) status.textContent = (saved.exits ? saved.exits + ' of 3 exits · ' : '') + Math.floor(remaining / 60) + 'm ' + remaining % 60 + 's remaining';
          if (!remaining) {
            clearInterval(this.timer);
            area.querySelectorAll('input').forEach((input) => { input.disabled = true; });
            submitButton.click();
          }
        };
        this.timer = setInterval(tick, 1000);
        tick();
      }
    };
    if (strict && saved.view) {
      active = true;
      cancel('The previous exam was interrupted. Start a new attempt.');
    } else paint();
  }

  disconnectedCallback() {
    this.cleanup?.(); this.cleanup=null; // [NEW]
    clearInterval(this.timer);
    this.replaceChildren();
    this.initialized = false;
  }
}

customElements.define('course-assessment-player', CourseAssessmentPlayer);
