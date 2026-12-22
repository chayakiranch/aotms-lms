(() => {
  const { gsap, ScrollTrigger } = window;
  const main = document.querySelector('.landing #view');
  if (!main || !gsap || !ScrollTrigger) return;

  gsap.registerPlugin(ScrollTrigger);
  const loader = document.querySelector('#siteLoader');
  const media = gsap.matchMedia();
  let opened = false;

  // Use document coordinates on refresh, independent of scroll restoration, smooth
  // anchor navigation and transforms applied to a panel or its parent.
  function layoutTop(element) {
    let top = 0;
    for (let node = element; node; node = node.offsetParent) {
      // A sticky panel's live offset includes the distance already scrubbed.
      top += node.matches('.tour-active > .duo')
        ? parseFloat(getComputedStyle(node.parentElement).paddingTop)
        : node.offsetTop;
    }
    return top;
  }

  // Start and end are fractions of the viewport measured from its top.
  function sequence(target, start, end) {
    const trigger = typeof target === 'string' ? main.querySelector(target) : target;
    let top;
    return gsap.timeline({
      defaults: { ease: 'power2.out', duration: 1 },
      scrollTrigger: {
        trigger, scrub: true,
        start: () => {
          top = layoutTop(trigger);
          return top - window.innerHeight * start;
        },
        end: () => Math.min(top - window.innerHeight * end, ScrollTrigger.maxScroll(window))
      }
    });
  }

  // Keep the still in layout until a complete frame has actually been drawn.
  function enhanceSurface(host, desktop, camera, certificate = false) {
    const controller = new AbortController();
    const { signal } = controller;
    let visible = false;
    let active;
    let lost = false;
    let width, height;
    let studio;
    let entrance;
    let gl;
    let scheduled = false;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const shot = { turn: 1, hinge: 1, wake: 1 };
    let introducing = !certificate && !opened && !location.hash && window.scrollY < 2;
    let deadline;

    // Never flash the open photographic fallback before the closed model.
    // A slow load, interrupted intro or restored context goes to the final pose.
    if (introducing) host.classList.add('studio-opening');
    function finishIntro() {
      if (!introducing) return;
      introducing = false;
      clearTimeout(deadline);
      entrance?.kill();
      entrance = null;
      shot.turn = shot.hinge = shot.wake = 1;
      host.classList.remove('studio-opening');
      invalidate();
    }

    function startIntro() {
      clearTimeout(deadline);
      const speed = desktop ? 1 : 0.76;
      entrance = gsap.timeline({ onUpdate: invalidate, onComplete: finishIntro })
        .to(shot, { turn: 1, duration: 1.85, ease: 'power2.inOut' }, 0)
        .to(shot, { hinge: 1, duration: 1.38, ease: 'power2.inOut' }, 0.68)
        .to(shot, { wake: 1, duration: 0.58, ease: 'power2.out' }, 1.92)
        .timeScale(1 / speed);
    }

    function paint() {
      gsap.ticker.remove(paint);
      scheduled = false;
      if (!visible || document.hidden || !studio || !width || !height) return;
      try {
        studio.draw(camera.progress, shot, width, height);
        if (!signal.aborted && !host.classList.contains('studio-ready')) {
          host.classList.add('studio-ready');
          if (introducing) startIntro();
        }
      } catch (error) {
        fallback(error);
      }
    }

    function invalidate() {
      if (scheduled || !visible || document.hidden || !studio) return;
      scheduled = true;
      gsap.ticker.add(paint);
    }

    function release() {
      finishIntro();
      active?.abort();
      active = null;
      resize.disconnect();
      themeObserver?.disconnect();
      gsap.ticker.remove(paint);
      scheduled = false;
      width = height = 0;
      host.classList.remove('studio-ready');
      studio?.dispose();
      studio = null;
      if (!lost && gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
      if (!lost) gl = null;
    }

    function stop() {
      controller.abort();
      observer.disconnect();
      release();
    }

    function contextLost(event) {
      event.preventDefault();
      lost = true;
      release();
      // Rebuild from clean resources only after the browser restores the context.
      canvas.addEventListener('webglcontextrestored', () => {
        lost = false;
        update();
      }, { once: true, signal });
    }

    function fallback(error) {
      if (!signal.aborted) console.warn('AOTMS studio unavailable. Keeping static artwork.', error);
      stop();
    }

    async function update() {
      if (signal.aborted || !visible || document.hidden) return;
      if (studio) {
        entrance?.resume();
        invalidate();
        return;
      }
      if (active || lost) return;
      active = new AbortController();
      if (introducing) deadline = setTimeout(finishIntro, 3000);
      const attempt = active.signal;
      try {
        gl = canvas.getContext('webgl2', { alpha: true, antialias: !certificate });
        if (!gl) return stop();
        canvas.addEventListener('webglcontextlost', contextLost, { signal: attempt });
        const { createStudio, createPaper } = await import('./landing-scenes.js?v=mobile-laptop-5');
        if (attempt.aborted) return;
        const scene = certificate ? createPaper(canvas, gl) : await createStudio(canvas, gl, desktop, attempt);
        if (attempt.aborted) return scene.dispose();
        studio = scene;
        host.insertBefore(canvas, certificate ? host.firstChild : host.querySelector('.milestone'));
        resize.observe(canvas);
        if (introducing) shot.turn = shot.hinge = shot.wake = 0;
        update();
      } catch (error) {
        if (!attempt.aborted) fallback(error);
      }
    }

    function visibility() {
      if (visible && !document.hidden) update();
      else if (!visible && active) finishIntro();
      else entrance?.pause();
    }
    const observer = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      visibility();
    });
    const resize = new ResizeObserver(([entry]) => {
      width = Math.round(entry.contentRect.width);
      height = Math.round(entry.contentRect.height);
      invalidate();
    });
    const themeObserver = !certificate ? new MutationObserver(() => {
      studio?.setTheme?.(document.documentElement.dataset.theme === 'light');
      invalidate();
    }) : null;
    themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    document.addEventListener('visibilitychange', visibility, { signal });
    camera.invalidate = invalidate;
    // Defer GPU work until the critical page assets have finished loading.
    function observe() {
      if (certificate || !loader || loader.matches('.is-opening, .is-dismissed')) observer.observe(host);
      else loader.addEventListener('landing:opening', () => observer.observe(host), { once: true, signal });
    }
    if (document.readyState === 'complete') observe();
    else window.addEventListener('load', observe, { once: true, signal });
    return stop;
  }

  function hero(context, desktop, mobile) {
    // The loader's opening is a one-time event, independent of later media changes.
    context.add('enter', () => {
      if (opened || window.scrollY > 1 || location.hash) return;
      opened = true;
      const reveal = gsap.timeline({ defaults: { ease: 'power3.out', duration: mobile ? 0.48 : 0.82 } })
        .from('.intro .kicker', { opacity: 0, x: mobile ? 0 : -18 }, 0.1)
        .from('.intro h1 span', { opacity: 0, yPercent: mobile ? 12 : 38, stagger: 0.1 }, 0.18)
        .from('.product img', { scale: mobile ? 1 : 0.94, opacity: 0, duration: 1.05 }, 0.2)
        .from('.intro .lead, .intro .actions, .intro .signin', { opacity: 0, y: 12, stagger: 0.07 }, 0.36);
      if (!main.querySelector('.studio-opening')) {
        reveal.from('.milestone', { opacity: 0, y: mobile ? 6 : 20 }, 0.68);
      }
    });
    loader?.addEventListener('landing:opening', context.enter, { once: true });

    const camera = { progress: 0 };
    if (desktop) {
      const opening = main.querySelector('.opening');
      gsap.timeline({
        defaults: { duration: 1 },
        scrollTrigger: { trigger: opening, start: 0, end: () => opening.offsetHeight, scrub: true }
      })
        .to(camera, { progress: 1, ease: 'none', onUpdate: () => camera.invalidate?.() }, 0)
        .to('.product img', { yPercent: 15, ease: 'none' }, 0)
        .to('.milestone', { y: -45, ease: 'none' }, 0)
        .to('.scroll-cue', { opacity: 0, duration: 0.24 }, 0);
    }
    // Mobile uses the lower-cost studio settings in createStudio. Keep the
    // still for data-saving mode and browsers without a working WebGL context.
    if (!navigator.connection?.saveData) {
      return enhanceSurface(main.querySelector('.product'), desktop, camera);
    }
  }

  function certificate(desktop) {
    if (!desktop || navigator.connection?.saveData) return;
    const paper = main.querySelector('.paper');
    const light = { progress: 0 };
    const dispose = enhanceSurface(paper, desktop, light, true);
    sequence(paper, 1, -0.32)
      .fromTo(paper, { rotationX: 10, rotationY: -12, transformPerspective: 1450 },
        { rotationX: -5, rotationY: 7, transformPerspective: 1450, ease: 'none' }, 0)
      .to(light, { progress: 1, ease: 'none', onUpdate: light.invalidate }, 0);
    return dispose;
  }

  function chapters(desktop, mobile) {
    for (const section of main.querySelectorAll('.chapter')) {
      const title = section.querySelector('h2');
      const label = section.querySelector('.kicker');
      const copy = section.querySelector('.lead');
      const reveal = sequence(title, 0.99, mobile ? 0.85 : 0.71);
      if (label) reveal.from(label, { x: desktop ? -24 : 0, opacity: 0.35 }, 0);
      reveal.from(title, { y: mobile ? 8 : 25, opacity: 0.15 }, 0);
      if (copy) reveal.from(copy, { opacity: 0.25, duration: 0.75 }, 0.24);

      const panel = section.querySelector('.showcase, .paper');
      if (!panel) continue;
      const side = section.querySelector('.reverse') ? -1 : 1;
      const entrance = sequence(panel, 0.98, mobile ? 0.82 : 0.59);
      entrance.from(panel, {
        opacity: 0.4, x: desktop ? side * 40 : 0, scale: mobile ? 1 : 0.96
      }, 0);
      if (panel.matches('.paper') && desktop) {
        entrance.from(panel, { rotation: -8, y: 32 }, 0)
          .from(panel.querySelector('svg'), { scale: 0.7, opacity: 0 }, 0.28);
      }
    }

    if (desktop) {
      sequence('.closing', 1, 0.47)
        .from('.closing .wrap', { scale: 0.94, ease: 'none' });
    }
  }

  function exercise(mobile) {
    const demo = sequence('.editor pre', 0.93, mobile ? 0.65 : 0.42);
    if (!mobile) {
      for (const line of main.querySelectorAll('.editor pre code > span')) {
        demo.set(line, { '--caret': '-2px 0 0 #35d9f5' })
          .fromTo(line, { '--typed': '0%' }, {
            '--typed': '100%', ease: 'steps(' + line.textContent.length + ')'
          })
          .set(line, { '--caret': 'none' });
      }
    }
    demo.from('.editor .console code', { opacity: 0, stagger: 0.3 })
      .from('.editor .passed', { opacity: 0, x: mobile ? 0 : -12 }, '<0.55');
  }

  function dashboard(mobile) {
    const chart = sequence('.insights .metrics', 0.94, mobile ? 0.68 : 0.46);
    chart.from('.insights .track i', { scaleX: 0 }, 0)
      .from('.week i', { scaleY: 0, stagger: 0.065, duration: 0.75 }, 0.15)
      .from('.insights .notes', { opacity: 0.15, duration: 0.5 }, 0.65);

    // Keep the final values in the accessibility tree throughout the count.
    const originals = new Map();
    if (!mobile) {
      for (const metric of main.querySelectorAll('.metrics b')) {
        const value = metric.textContent;
        const target = parseInt(value, 10);
        const suffix = value.slice(String(target).length);
        originals.set(metric, value);
        const label = document.createElement('span');
        label.className = 'sr-only';
        label.textContent = value;
        const digits = document.createElement('span');
        digits.setAttribute('aria-hidden', 'true');
        digits.textContent = '0' + suffix;
        metric.replaceChildren(label, digits);
        const counter = { n: 0 };
        chart.to(counter, {
          n: target, snap: { n: 1 },
          onUpdate: () => {
            const next = counter.n + suffix;
            if (digits.textContent !== next) digits.textContent = next;
          }
        }, 0);
      }
    }
    return () => originals.forEach((value, metric) => { metric.textContent = value; });
  }

  function mount() {
    media.add({
      motion: '(prefers-reduced-motion: no-preference)',
      desktop: '(min-width: 901px)',
      mobile: '(max-width: 720px)'
    }, context => {
      const { motion, desktop, mobile } = context.conditions;
      if (!motion) return;

      const disposeStudio = hero(context, desktop, mobile);
      const disposeTour = window.LandingMedia?.mount(main, layoutTop, desktop, mobile);
      chapters(desktop, mobile);
      const disposePaper = certificate(desktop);
      exercise(mobile);
      const restoreMetrics = dashboard(mobile);

      // Pages can arrive before or after setup. Register each card only on insertion.
      context.add('cards', nodes => {
        for (const card of nodes) {
          if (!card.matches?.('.study-card')) continue;
          const grid = card.parentElement;
          const index = Array.prototype.indexOf.call(grid.children, card);
          const stagger = mobile ? 0 : index % Math.min(grid.childElementCount, desktop ? 3 : 2);
          sequence(card, 0.99 - stagger * 0.03, mobile ? 0.84 : 0.73 - stagger * 0.04)
            .from(card, {
              opacity: 0.25, y: mobile ? 10 : 32 + stagger * 12,
              rotationX: desktop ? -6 : 0, transformPerspective: desktop ? 950 : 0
            });
        }
      });
      const observer = new MutationObserver(records => {
        for (const record of records) context.cards(record.addedNodes);
        refresh();
      });
      for (const grid of main.querySelectorAll('.shelf')) {
        context.cards(grid.children);
        observer.observe(grid, { childList: true });
      }

      let frame;
      function refresh() {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => ScrollTrigger.refresh());
      }
      let initial = true;
      const layout = new ResizeObserver(() => {
        if (!initial) refresh();
        initial = false;
      });
      layout.observe(main);
      // ScrollTrigger already refreshes on load. Only later font changes need a pass.
      const fontsChanged = () => { if (document.readyState === 'complete') refresh(); };
      document.fonts.addEventListener('loadingdone', fontsChanged);

      return () => {
        disposeStudio?.();
        disposeTour?.();
        disposePaper?.();
        loader?.removeEventListener('landing:opening', context.enter);
        observer.disconnect();
        layout.disconnect();
        document.fonts.removeEventListener('loadingdone', fontsChanged);
        cancelAnimationFrame(frame);
        restoreMetrics();
      };
    }, main);
  }

  mount();
  window.addEventListener('pagehide', () => media.revert());
  window.addEventListener('pageshow', event => {
    if (event.persisted) mount();
  });
})();
