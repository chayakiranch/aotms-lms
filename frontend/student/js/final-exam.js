function mountFinalExam(host, rules, request) {
  const status = courseNode('p', '');
  status.setAttribute('role', 'status');
  const timer = courseNode('p', '');
  const area = courseNode('div', '');
  host.append(courseNode('h3', 'Final exam'), courseNode('p',
    [rules.count + ' questions', rules.minutes ? rules.minutes + ' min' : 'Untimed',
      rules.pass + '% to pass'].join(' · ')), courseNode('p', rules.instructions), timer, status, area);
  let attempt, remaining, interval, endTime, pending = Promise.resolve(), finishing = false;
  let answerError = false;
  const fullscreenReady = () => !rules.fullscreen || document.fullscreenElement === host;

  function control(label, action) {
    const button = courseNode('button', label, 'l-btn');
    button.type = 'button';
    button.addEventListener('click', async () => {
      button.disabled = true; button.setAttribute('aria-busy', 'true');
      status.textContent = '';
      try { await action(); } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; button.removeAttribute('aria-busy'); }
    });
    return button;
  }

  function update(result) {
    attempt = result.attempt;
    remaining = result.remaining;
    endTime = attempt?.deadline && attempt.serverTime
      ? performance.now() + (Date.parse(attempt.deadline) - Date.parse(attempt.serverTime)) : null;
    render();
  }

  async function finish(action) {
    if (finishing || attempt?.state !== 'In progress') return;
    finishing = true;
    const { id, answers } = attempt;
    area.querySelectorAll('input, button').forEach(input => { input.disabled = true; });
    try {
      await pending;
      attempt = await request('PUT', { id, action, answers });
      if (document.fullscreenElement === host) await document.exitFullscreen().catch(() => {});
      host.dispatchEvent(new CustomEvent('assessment-complete', { detail: attempt }));
    } finally {
      finishing = false;
      render();
    }
  }

  function render() {
    clearInterval(interval);
    if (!host.isConnected) return;
    area.replaceChildren();
    timer.textContent = remaining === null ? 'Unlimited attempts' : (remaining ?? 0) + ' attempts remaining';
    if (attempt?.state !== 'In progress') {
      host.removeAttribute('data-running');
      if (attempt) {
        status.textContent = attempt.state + (attempt.percent === null ? '' : ' · ' + attempt.percent + '%');
        const summary = courseNode('div', '', 'exam-result-summary');
        const scoreText = attempt.correct !== null && attempt.total
          ? `Score: ${attempt.correct} of ${attempt.total} (${attempt.percent ?? 0}%) · Pass mark: ${rules.pass}%`
          : `Status: ${attempt.state}`;
        summary.append(courseNode('p', scoreText));
        const resultsLink = courseNode('a', 'View My Results', 'l-link');
        resultsLink.href = 'my-results.html';
        summary.append(resultsLink);
        area.append(summary);
      }
      if (remaining === undefined) return;
      if (remaining !== 0) area.append(control(attempt ? 'Try again' : 'Start exam', async () => {
        if (rules.fullscreen) await host.requestFullscreen();
        try { update(await request('POST')); }
        catch (error) {
          if (document.fullscreenElement === host) await document.exitFullscreen().catch(() => {});
          throw error;
        }
      }));
      return;
    }

    const clock = courseNode('span', '');
    timer.append(clock);
    if (fullscreenReady()) {
      host.setAttribute('data-running', '');
      attempt.questions.forEach((question, index) => {
        const group = document.createElement('fieldset');
        group.append(courseNode('legend', (index + 1) + '. ' + question.text));
        question.choices.forEach((choice, option) => {
          const input = document.createElement('input');
          input.type = 'radio';
          input.name = attempt.id + '-' + index;
          input.checked = attempt.answers[index] === option;
          input.addEventListener('change', () => {
            attempt.answers[index] = option;
            const { id, answers } = attempt;
            const snapshot = [...answers];
            pending = pending.then(async () => {
              const saved = await request('PUT', { id, action: 'save', answers: snapshot });
              if (saved.state !== 'In progress') {
                attempt = saved;
                render();
              }
              if (answerError) status.textContent = '';
              answerError = false;
            }).catch(() => {
              answerError = true;
              status.textContent = 'Could not save your answers. Submit to retry before the deadline.';
            });
          });
          const label = document.createElement('label');
          label.append(input, ' ' + choice);
          group.append(label);
        });
        area.append(group);
      });
      area.append(control('Submit answers', () => finish('submit')));
    } else {
      host.removeAttribute('data-running');
      area.append(control('Resume in fullscreen', () => host.requestFullscreen()));
    }
    area.append(control('Cancel attempt', () => finish('cancel')));
    if (endTime !== null) {
      const tick = () => {
        const seconds = Math.max(0, Math.ceil((endTime - performance.now()) / 1000));
        clock.textContent = ' · ' + Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's left';
        if (!seconds && !finishing) {
          clearInterval(interval);
          area.replaceChildren();
          const refresh = () => request('GET').then(update);
          refresh().catch(error => {
            status.textContent = error.message;
            area.append(control('Check exam status', refresh));
          });
        }
      };
      interval = setInterval(tick, 1000);
      tick();
    }
  }

  const onFullscreen = () => { if (!finishing && attempt?.state === 'In progress') render(); };
  const onVisibility = () => {
    if (!finishing && attempt?.state === 'In progress' && rules.fullscreen && document.hidden) {
      status.textContent = 'Tab switch detected. Stay in fullscreen until you submit your exam.';
    }
  };
  document.addEventListener('fullscreenchange', onFullscreen);
  document.addEventListener('visibilitychange', onVisibility);
  request('GET').then(update).catch(error => {
    status.textContent = error.message;
    area.append(control('Retry', async () => update(await request('GET'))));
  });
  return () => {
    clearInterval(interval);
    document.removeEventListener('fullscreenchange', onFullscreen);
    document.removeEventListener('visibilitychange', onVisibility);
    if (document.fullscreenElement === host) document.exitFullscreen().catch(() => {});
  };
}
