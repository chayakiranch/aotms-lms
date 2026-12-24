/* Original AOTMS LMS Branded Cursor System
 * - 1:1 instant precision stylus nib tracking (zero click latency)
 * - Event-driven damped progress ring (stops RAF automatically when idle)
 * - Context-aware states: default | button | link | course | video | native
 * - Respects fine-pointer detection, touch fallback, form inputs, and prefers-reduced-motion
 */
window.AOTMSCursor = (() => {
  const ROOT_CLASS = 'has-aotms-cursor';
  const NATIVE_ATTR = 'data-aotms-cursor-native';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const NATIVE_SELECTOR = [
    'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"])',
    'textarea',
    'select',
    '[contenteditable="true"]',
    'pre',
    'code',
    '.compiler-source',
    '#compilerGutter',
    '.cm-editor',
    '.CodeMirror',
    '.monaco-editor',
    '.ace_editor',
    '.category-grip',
    '.course-curriculum-grip',
    '.course-editor-drag-handle',
    '.course-section-dragging',
    '[draggable="true"]',
    'iframe',
    'video[controls]',
    ':disabled',
    '[aria-disabled="true"]',
    '[data-cursor="native"]'
  ].join(',');

  const VIDEO_SELECTOR = [
    '[data-cursor="video"]',
    '[data-cursor="play"]',
    '.film',
    '.l-bigplay',
    'video:not([controls])',
    '.video-preview',
    '[data-video-trigger]'
  ].join(',');

  const COURSE_SELECTOR = [
    '[data-cursor="course"]',
    '.study-card',
    '.course-list-card',
    '.course-card',
    '[data-course-card]'
  ].join(',');

  const BUTTON_SELECTOR = [
    '[data-cursor="button"]',
    'button',
    '.action',
    '.btn',
    '.scroll-cue',
    '.l-les',
    '[role="button"]',
    '[role="tab"]',
    '[role="menuitem"]',
    'summary',
    'input[type="button"]',
    'input[type="submit"]',
    'input[type="reset"]',
    'input[type="checkbox"]',
    'input[type="radio"]',
    'label[for]'
  ].join(',');

  const LINK_SELECTOR = [
    '[data-cursor="link"]',
    'a[href]',
    '.next'
  ].join(',');

  let instance = null;

  function createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function buildDom() {
    document.getElementById('aotmsCursorRoot')?.remove();
    const root = document.createElement('div');
    root.id = 'aotmsCursorRoot';
    root.className = 'aotms-cursor';
    root.setAttribute('aria-hidden', 'true');
    root.dataset.state = 'default';
    if (typeof root.showPopover === 'function') {
      root.setAttribute('popover', 'manual');
    }

    // Ring overlay
    const ring = document.createElement('div');
    ring.className = 'aotms-cursor-ring';

    const ringSvg = createSvgEl('svg', {
      class: 'aotms-cursor-ring-svg',
      viewBox: '0 0 44 44'
    });
    const defs = createSvgEl('defs');
    const grad = createSvgEl('linearGradient', {
      id: 'aotmsCursorGrad',
      x1: '0%',
      y1: '0%',
      x2: '100%',
      y2: '100%'
    });
    grad.append(
      createSvgEl('stop', { offset: '0%', 'stop-color': 'var(--cursor-accent)' }),
      createSvgEl('stop', { offset: '100%', 'stop-color': 'var(--cursor-cyan)' })
    );
    defs.append(grad);

    const track = createSvgEl('circle', {
      class: 'aotms-cursor-track',
      cx: '22',
      cy: '22',
      r: '16'
    });
    const progress = createSvgEl('circle', {
      class: 'aotms-cursor-progress',
      cx: '22',
      cy: '22',
      r: '16'
    });
    const node = createSvgEl('circle', {
      class: 'aotms-cursor-node',
      cx: '38',
      cy: '22',
      r: '2.1'
    });
    ringSvg.append(defs, track, progress, node);

    // Play glyph (video areas)
    const playGlyph = document.createElement('span');
    playGlyph.className = 'aotms-cursor-glyph aotms-cursor-glyph--play';
    const playSvg = createSvgEl('svg', { viewBox: '0 0 18 18' });
    playSvg.append(createSvgEl('path', {
      class: 'aotms-cursor-glyph-play',
      d: 'M5.2 3.8L14.2 9L5.2 14.2Z'
    }));
    playGlyph.append(playSvg);

    // Course glyph (open-course milestone arrow/bookmark cue)
    const courseGlyph = document.createElement('span');
    courseGlyph.className = 'aotms-cursor-glyph aotms-cursor-glyph--course';
    const courseSvg = createSvgEl('svg', { viewBox: '0 0 18 18' });
    courseSvg.append(createSvgEl('path', {
      class: 'aotms-cursor-glyph-course',
      d: 'M5.5 12.5L12.5 5.5M7 5.5H12.5V11'
    }));
    courseGlyph.append(courseSvg);

    ring.append(ringSvg, playGlyph, courseGlyph);

    // Primary precision stylus nib
    const tip = document.createElement('div');
    tip.className = 'aotms-cursor-tip';
    const tipSvg = createSvgEl('svg', {
      class: 'aotms-cursor-tip-svg',
      viewBox: '0 0 24 24'
    });
    tipSvg.append(
      createSvgEl('path', {
        class: 'aotms-cursor-nib-body',
        d: 'M2 2L20.5 9.8L12.4 12.4L9.8 20.5Z'
      }),
      createSvgEl('path', {
        class: 'aotms-cursor-nib-facet',
        d: 'M2 2L12.4 12.4L9.8 20.5Z'
      }),
      createSvgEl('circle', {
        class: 'aotms-cursor-nib-spark',
        cx: '12.4',
        cy: '12.4',
        r: '1.35'
      })
    );
    tip.append(tipSvg);

    root.append(ring, tip);
    return { root, ring, tip };
  }

  function resolveTargetState(target) {
    if (!target || target.nodeType !== 1) return 'default';
    if (target.closest(NATIVE_SELECTOR)) return 'native';
    if (target.closest(VIDEO_SELECTOR)) return 'video';
    if (target.closest(COURSE_SELECTOR)) return 'course';
    if (target.closest(BUTTON_SELECTOR)) return 'button';
    if (target.closest(LINK_SELECTOR)) return 'link';
    return 'default';
  }

  function init() {
    if (instance) return instance;
    if (typeof window === 'undefined' || !document.body) return null;

    const finePointer = window.matchMedia('(any-hover: hover) and (any-pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const canUseCursor = () => finePointer.matches || navigator.maxTouchPoints === 0;
    if (!canUseCursor()) return null;

    const dom = buildDom();
    document.body.append(dom.root);
    document.documentElement.classList.add(ROOT_CLASS);

    let x = -100;
    let y = -100;
    let ringX = -100;
    let ringY = -100;
    let hasPosition = false;
    let visible = false;
    let suspendedForTouch = false;
    let manualState = null;
    let activeState = 'default';
    let rafId = 0;

    function applyTransforms() {
      dom.tip.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      dom.ring.style.transform = `translate3d(${ringX.toFixed(2)}px, ${ringY.toFixed(2)}px, 0)`;
    }

    function step() {
      rafId = 0;
      if (!visible || suspendedForTouch) return;
      const ease = reducedMotion.matches ? 1 : 0.28;
      const dx = x - ringX;
      const dy = y - ringY;
      if (Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15) {
        ringX = x;
        ringY = y;
        applyTransforms();
        return;
      }
      ringX += dx * ease;
      ringY += dy * ease;
      applyTransforms();
      rafId = requestAnimationFrame(step);
    }

    function schedule() {
      if (!rafId && visible && !suspendedForTouch) {
        rafId = requestAnimationFrame(step);
      }
    }

    function updateStateFromElement(el) {
      const next = manualState || resolveTargetState(el);
      if (next === activeState) return;
      activeState = next;
      if (next === 'native') {
        document.documentElement.setAttribute(NATIVE_ATTR, 'true');
        dom.root.classList.add('is-hidden');
        dom.root.dataset.state = 'default';
      } else {
        document.documentElement.removeAttribute(NATIVE_ATTR);
        dom.root.classList.remove('is-hidden');
        dom.root.dataset.state = next;
      }
    }

    function promoteLayer() {
      if (typeof dom.root.showPopover !== 'function') return;
      try {
        if (dom.root.matches(':popover-open')) dom.root.hidePopover();
        dom.root.showPopover();
      } catch {
        // Ignore if element is temporarily detached or browser restricts popover
      }
    }

    function show() {
      if (visible || suspendedForTouch || !canUseCursor()) return;
      visible = true;
      promoteLayer();
      dom.root.classList.add('is-visible');
    }

    function hide() {
      visible = false;
      dom.root.classList.remove('is-visible', 'is-pressed');
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function onPointerMove(e) {
      if (e.pointerType && e.pointerType !== 'mouse') {
        if (!suspendedForTouch) {
          suspendedForTouch = true;
          document.documentElement.classList.remove(ROOT_CLASS);
          document.documentElement.removeAttribute(NATIVE_ATTR);
          hide();
        }
        return;
      }
      if (suspendedForTouch) {
        suspendedForTouch = false;
        document.documentElement.classList.add(ROOT_CLASS);
      }
      x = e.clientX;
      y = e.clientY;
      if (!hasPosition) {
        hasPosition = true;
        ringX = x;
        ringY = y;
      }
      dom.tip.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (reducedMotion.matches) {
        ringX = x;
        ringY = y;
        dom.ring.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;
      } else {
        schedule();
      }
      show();
      updateStateFromElement(e.target);
    }

    function onPointerOver(e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      updateStateFromElement(e.target);
    }

    function onPointerDown(e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      dom.root.classList.add('is-pressed');
    }

    function onPointerUp() {
      dom.root.classList.remove('is-pressed');
    }

    function onMouseOut(e) {
      if (!e.relatedTarget) hide();
    }

    function onPointerChange() {
      if (!canUseCursor()) {
        document.documentElement.classList.remove(ROOT_CLASS);
        document.documentElement.removeAttribute(NATIVE_ATTR);
        hide();
      } else if (!suspendedForTouch) {
        document.documentElement.classList.add(ROOT_CLASS);
      }
    }

    const controller = new AbortController();
    const { signal } = controller;

    document.addEventListener('pointermove', onPointerMove, { passive: true, signal });
    document.addEventListener('pointerover', onPointerOver, { passive: true, signal });
    document.addEventListener('pointerdown', onPointerDown, { passive: true, signal });
    document.addEventListener('pointerup', onPointerUp, { passive: true, signal });
    document.addEventListener('pointercancel', onPointerUp, { passive: true, signal });
    document.addEventListener('mouseout', onMouseOut, { passive: true, signal });
    window.addEventListener('blur', hide, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hide();
    }, { signal });
    finePointer.addEventListener('change', onPointerChange, { signal });

    const dialogObserver = typeof MutationObserver === 'function'
      ? new MutationObserver((records) => {
          for (const rec of records) {
            if (rec.target?.nodeName === 'DIALOG' && rec.target.hasAttribute('open')) {
              promoteLayer();
              break;
            }
          }
        })
      : null;
    dialogObserver?.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

    instance = {
      setState(state) {
        manualState = state || null;
        activeState = null;
        updateStateFromElement(document.elementFromPoint(x, y));
      },
      refresh() {
        if (hasPosition && visible) {
          updateStateFromElement(document.elementFromPoint(x, y));
        }
      },
      destroy() {
        controller.abort();
        dialogObserver?.disconnect();
        hide();
        try {
          if (typeof dom.root.hidePopover === 'function' && dom.root.matches(':popover-open')) {
            dom.root.hidePopover();
          }
        } catch {}
        document.documentElement.classList.remove(ROOT_CLASS);
        document.documentElement.removeAttribute(NATIVE_ATTR);
        dom.root.remove();
        instance = null;
      }
    };

    return instance;
  }

  function autoMount() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => init(), { once: true });
    } else {
      init();
    }
  }

  autoMount();
  return { init, get instance() { return instance; } };
})();
