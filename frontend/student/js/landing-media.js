// The public tour is silent and always paused. Course players live on other pages.
window.LandingMedia = (() => {
  const fps = 24;
  const scenes = ['Explore courses', 'Open a course', 'Watch a lesson', 'Practise a skill', 'Track progress', 'Sample certificate'];

  // Native lazy loading can pull the poster and both card backgrounds into the
  // first viewport's network queue. Give them a short head start on scrolling.
  function revealArtwork(element) {
    if (element.dataset.poster) element.src = element.dataset.poster;
    else element.setAttribute('data-artwork', '');
  }
  const artwork = document.querySelectorAll('.landing [data-poster], .landing .shelf');
  if (window.IntersectionObserver) {
    const nearby = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        revealArtwork(entry.target);
        nearby.unobserve(entry.target);
      }
    }, { rootMargin: '180px 0px' });
    artwork.forEach(element => nearby.observe(element));
  } else {
    artwork.forEach(revealArtwork);
  }

  function mount(main, layoutTop, desktop, mobile) {
    const section = main.querySelector('#about');
    const video = section?.querySelector('.film video');
    if (!video || !window.IntersectionObserver || navigator.connection?.saveData) return;

    const film = video.parentElement;
    const wrap = section.querySelector('.duo');
    const distance = section.querySelector('.tour-distance');
    const title = section.querySelector('.tour-caption strong');
    const status = section.querySelector('.tour-caption span');
    const bar = section.querySelector('.tour-progress i');
    const controller = new AbortController();
    const { signal } = controller;
    const state = { progress: 0 };
    const sources = [];
    if (!mobile && video.canPlayType) {
      const webm = video.canPlayType('video/webm; codecs="vp9"');
      if (desktop && webm) sources.push(video.dataset.webm);
      if (video.canPlayType('video/mp4; codecs="avc1.64001F"')) {
        sources.push(desktop ? video.dataset.mp4 : video.dataset.small);
      }
      if (!desktop && webm) sources.push(video.dataset.webm);
    }

    let lastFrame = 0;
    let requested = -1;
    let lastScene = -1;
    let frame, timeout, steps;
    let busy = false;
    let ready = false;
    let visible = false;
    let started = false;

    function paint(progress) {
      const index = Math.min(scenes.length - 1, Math.floor(progress * scenes.length));
      bar.style.transform = 'scaleX(' + progress + ')';
      if (lastScene === index) return;
      lastScene = index;
      title.dataset.number = '0' + (index + 1) + '  /  ';
      title.textContent = scenes[index];
      if (steps) film.style.setProperty('--step', (-index * 100 / scenes.length) + '%');
    }

    // Keep only the latest target while a decoder seek is outstanding.
    function schedule() {
      if (!visible || document.hidden || signal.aborted) return;
      if (steps) {
        if (steps.isConnected) paint(state.progress);
        return;
      }
      if (!ready || busy || frame || Math.round(state.progress * lastFrame) === requested) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const target = Math.round(state.progress * lastFrame);
        if (target === requested) return;
        busy = true;
        requested = target;
        watchLoad();
        try {
          video.currentTime = target / fps;
        } catch {
          tryNext();
        }
      });
    }

    function present() {
      if (!lastFrame || video.seeking || video.readyState < 2) return;
      clearTimeout(timeout);
      busy = false;
      ready = true;
      requested = Math.round(video.currentTime * fps);
      if (visible && !document.hidden) {
        film.classList.add('has-frame');
        if (status.textContent !== 'Scroll to explore') status.textContent = 'Scroll to explore';
        paint(requested / lastFrame);
      }
      schedule();
    }

    function watchLoad() {
      clearTimeout(timeout);
      if (!visible || document.hidden) return;
      timeout = setTimeout(() => {
        status.textContent = 'Loading tour…';
        timeout = setTimeout(tryNext, 8000);
      }, 400);
    }

    function release() {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      frame = lastFrame = 0;
      ready = busy = false;
      if (video.hasAttribute('src')) {
        video.removeAttribute('src');
        video.load();
      }
    }

    function tryNext() {
      if (signal.aborted || steps) return;
      release();
      film.classList.remove('has-frame');
      const src = sources.shift();
      if (src) {
        video.preload = 'auto';
        video.src = src;
        watchLoad();
        return;
      }

      // One narrow image strip covers all six beats on phones and on media failure.
      steps = new Image();
      steps.alt = '';
      steps.onload = () => {
        film.append(steps);
        film.classList.add('has-steps');
        status.textContent = 'Scroll to explore';
        lastScene = -1;
        paint(state.progress);
      };
      steps.onerror = () => {
        steps = null;
        // A static poster alone should never hold the user in this section.
        tour.scrollTrigger.kill();
        section.classList.remove('tour-active');
        status.textContent = 'Course preview';
        title.textContent = scenes[0];
        delete title.dataset.number;
        bar.style.removeProperty('transform');
      };
      steps.src = video.dataset.steps;
    }

    video.addEventListener('loadedmetadata', () => {
      if (!Number.isFinite(video.duration) || video.duration <= 1 / fps) return tryNext();
      lastFrame = Math.round(video.duration * fps) - 1;
    }, { signal });
    video.addEventListener('loadeddata', present, { signal });
    video.addEventListener('seeked', present, { signal });
    video.addEventListener('error', tryNext, { signal });

    function visibility() {
      if (document.hidden || !visible) {
        cancelAnimationFrame(frame);
        frame = 0;
        clearTimeout(timeout);
      } else if (!started) {
        started = true;
        tryNext();
      } else if (steps) {
        schedule();
      } else if (ready && !busy) {
        present();
      } else if (video.hasAttribute('src')) {
        watchLoad();
      }
    }
    // Keep the selected source on exit for reverse scrolling, but stop decoding
    // new frames and suspend the stall watchdog until the film is visible.
    const observer = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      visibility();
    });
    observer.observe(film);
    document.addEventListener('visibilitychange', visibility, { signal });

    section.classList.add('tour-active');
    function start() {
      const space = innerHeight - wrap.offsetHeight;
      const top = Math.min(space - 20, Math.max(88, (space + 80) / 2));
      section.style.setProperty('--tour-top', top + 'px');
      return layoutTop(section) + section.clientTop + parseFloat(getComputedStyle(section).paddingTop) - top;
    }
    // Owned by landing-motion's matchMedia context, including refresh and revert.
    const tour = gsap.to(state, {
      progress: 1, ease: 'none', onUpdate: schedule,
      scrollTrigger: { trigger: section, start, end: () => '+=' + distance.offsetHeight, scrub: 0.18 }
    });

    return () => {
      controller.abort();
      observer.disconnect();
      release();
      if (steps) {
        steps.onload = steps.onerror = null;
        steps.remove();
      }
      section.classList.remove('tour-active');
      section.style.removeProperty('--tour-top');
      film.classList.remove('has-frame', 'has-steps');
      film.style.removeProperty('--step');
      bar.style.removeProperty('transform');
      title.textContent = scenes[0];
      delete title.dataset.number;
      status.textContent = 'Course preview';
    };
  }

  return { mount };
})();

