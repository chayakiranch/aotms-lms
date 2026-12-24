// Study time belongs to a scheduled part, independently of lesson completion.
function createStudySessionTimer(courseId, params) {
  const week = params.get('studyWeek'), id = params.get('studySession');
  const lessonId = params.get('lessonId');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week || '') || !id || !lessonId) return null;
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth()+1, now.getDate()].map((n,i)=>String(n).padStart(i?2:4,'0')).join('-');
  const path = 'me/study-plans/' + encodeURIComponent(courseId) + '/' + week;
  let generation = 0, cleanup = () => {};
  return {
    attach(lesson, center) {
      cleanup();
      if (lesson.id !== lessonId) return;
      const current = ++generation;
      let active = false, last = 0, elapsed = 0, saved = 0, limit = 0, busy = false, disposed = false;
      let interval, observer, video, removeVideo = () => {};
      const panel = document.createElement('section'); panel.className = 'classroom-study-timer';
      const title = document.createElement('strong'); title.textContent = 'Study session';
      const clock = document.createElement('span'); clock.setAttribute('role','timer');
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'btn btn-outline';
      const message = document.createElement('small'); message.setAttribute('role','status');
      const back = document.createElement('a'); back.href = 'study-planner.html';
      back.className = 'btn btn-outline'; back.textContent = 'Back to Study Plan'; back.hidden = true;
      panel.append(title, clock, toggle, message, back); center.prepend(panel);
      toggle.disabled = true; message.textContent = 'Loading session…';
      function tick() {
        const t = performance.now();
        if (active && last) elapsed = Math.min(limit, elapsed + Math.max(0, (t-last)/1000));
        last = t;
        const remaining = Math.max(0, Math.ceil(limit-elapsed));
        clock.textContent = Math.floor(remaining/60) + ':' + String(remaining%60).padStart(2,'0') + ' remaining';
        toggle.textContent = remaining ? active ? 'Pause timer' : 'Start timer' : 'Session complete';
        toggle.disabled = !remaining;
        if (!remaining && active) {
          active = false;
          if (video && !video.paused) video.pause();
        }
      }
      async function save(force = false) {
        const seconds = Math.floor(elapsed);
        if (busy || seconds <= saved || (!force && seconds-saved < 10)) return;
        busy = true;
        try {
          const result = await courseApi.request(path + '/' + encodeURIComponent(id) + '?today=' + today,
            {signedIn:true, method:'PATCH', body:{action:'study', elapsedSeconds:seconds}});
          saved = Math.max(saved, result.elapsedSeconds);
          if (!disposed) {
            message.textContent = result.studyDone ? 'Study session completed. Return to your plan for the next lesson.' : 'Study time saved.';
            back.hidden = !result.studyDone;
          }
        } catch {
          if (!disposed) message.textContent = 'Could not save study time. Retrying while this page is open.';
        } finally {
          busy = false;
          if (!active && Math.floor(elapsed) > seconds) save(true);
        }
      }
      function pause() { if (limit) tick(); active = false; if (limit) tick(); save(true); }
      function start() {
        if (!limit || elapsed >= limit || document.hidden) return;
        active = true; last = performance.now(); tick();
      }
      toggle.onclick = () => { if (active) pause(); else start(); };
      const visibility = () => { if (document.hidden) pause(); else if (video && !video.paused) start(); };
      const leaving = () => pause();
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('pagehide', leaving);
      cleanup = () => {
        if (disposed) return;
        pause(); disposed = true; generation++;
        clearInterval(interval); observer?.disconnect(); removeVideo();
        document.removeEventListener('visibilitychange', visibility);
        window.removeEventListener('pagehide', leaving); panel.remove();
      };
      courseApi.request(path + '?today=' + today, {signedIn:true}).then(plan => {
        if (disposed || current !== generation) return;
        const session = plan.sessions.find(s => s.id === id && s.lessonId === lessonId && s.kind !== 'review');
        if (!session || session.carried) { message.textContent = 'This study session is unavailable.'; return; }
        limit = session.minutes * 60; elapsed = saved = Math.min(limit, session.elapsedSeconds || 0);
        title.textContent = 'Study session' + (Number.isInteger(session.offsetMinutes) && session.lessonMinutes > session.minutes
          ? ' · ' + session.offsetMinutes + '–' + (session.offsetMinutes + session.minutes) + ' of ' + session.lessonMinutes + ' min'
          : session.parts > 1 ? ' · Part ' + session.part + ' of ' + session.parts : '');
        message.textContent = elapsed >= limit ? 'Study session completed.' : 'Time pauses when you leave this tab.';
        back.hidden = elapsed < limit;
        tick();
        function bindVideo() {
          const next = center.querySelector('.course-learning-media video');
          if (!next || next === video) return;
          removeVideo(); video = next;
          const playing = () => start(), stopped = () => pause();
          video.addEventListener('playing', playing); video.addEventListener('pause', stopped); video.addEventListener('ended', stopped);
          removeVideo = () => { next.removeEventListener('playing', playing); next.removeEventListener('pause', stopped); next.removeEventListener('ended', stopped); };
          if (!video.paused) start();
        }
        observer = new MutationObserver(bindVideo); observer.observe(center, {childList:true, subtree:true}); bindVideo();
        interval = setInterval(() => { tick(); save(!active); }, 1000);
      }).catch(() => { if (!disposed) message.textContent = 'Study timer could not be loaded. Return to Study Plan and try again.'; });
    }
  };
}
