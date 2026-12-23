(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const counters = new WeakMap();
  const animations = new WeakMap();
  const allow = () => !reduced.matches;

  function count(element, value, format = String) {
    if (!element) return;
    const previous = counters.get(element);
    if (previous?.frame) cancelAnimationFrame(previous.frame);
    const final = format(value);
    if (!Number.isFinite(value) || !allow() || previous?.value === value) {
      element.textContent = final;
      counters.set(element, {value, current:value});
      return;
    }
    const state = {value, current:previous?.current ?? 0};
    counters.set(element, state);
    const start = performance.now(), from = state.current;
    const visual = document.createElement('span');
    visual.setAttribute('aria-hidden','true');
    const accessible = document.createElement('span');
    accessible.className = 'sr-only';
    accessible.textContent = final;
    element.replaceChildren(visual, accessible);
    function tick(now) {
      const t = Math.min(1, (now-start)/520);
      state.current = from + (value-from)*(1-Math.pow(1-t,3));
      visual.textContent = format(Math.round(state.current));
      if (t < 1 && allow() && element.isConnected) state.frame = requestAnimationFrame(tick);
      else {
        element.textContent = final;
        state.current = value;
        state.frame = 0;
      }
    }
    state.frame = requestAnimationFrame(tick);
  }

  function slide(element, direction) {
    if (!element || !allow() || !element.animate) return;
    animations.get(element)?.cancel();
    const animation = element.animate([
      {opacity:.55, transform:'translateX(' + (direction < 0 ? -10 : 10) + 'px)'},
      {opacity:1, transform:'translateX(0)'}
    ], {duration:180, easing:'ease-out'});
    animations.set(element, animation);
  }

  function reorder(container, update) {
    if (!container || !allow()) { update(); return; }
    const key = el => el.dataset.motionKey || el;
    const before = new Map([...container.children].map(el => [key(el),el.getBoundingClientRect()]));
    update();
    for (const el of container.children) {
      const old = before.get(key(el));
      if (!old || !el.animate) continue;
      const next = el.getBoundingClientRect(), x = old.left-next.left, y = old.top-next.top;
      if (!x && !y) continue;
      animations.get(el)?.cancel();
      animations.set(el, el.animate([{transform:'translate(' + x + 'px,' + y + 'px)'},
        {transform:'translate(0,0)'}], {duration:240,easing:'cubic-bezier(.2,.7,.25,1)'}));
    }
  }

  const emptyMessages = new WeakMap();
  function empty(element) {
    if (!element) return;
    const text = element.textContent;
    if (!text) { emptyMessages.delete(element); return; }
    if (emptyMessages.get(element) === text) return;
    emptyMessages.set(element,text);
    if (allow() && element.animate) {
      animations.get(element)?.cancel();
      animations.set(element,element.animate([{opacity:0},{opacity:1}],{duration:180,easing:'ease-out'}));
    }
  }

  // Native constraints remain authoritative. Show feedback after a field is visited.
  let nextId = 0;
  const visited = new WeakSet();
  function validate(field) {
    if (!(field instanceof HTMLElement) || !field.matches('form input,form select,form textarea') ||
        !field.willValidate || field.type === 'hidden' || field.closest('.monaco-editor,.code-editor')) return;
    const existing = field.dataset.polishError;
    let message = existing && document.getElementById(existing);
    if (field.validity.valid) {
      if (message) {
        message.remove();
        const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== existing);
        if (ids.length) field.setAttribute('aria-describedby',ids.join(' ')); else field.removeAttribute('aria-describedby');
        if (field.dataset.polishOwnInvalid) field.removeAttribute('aria-invalid');
        delete field.dataset.polishOwnInvalid;
        delete field.dataset.polishError;
      }
      return;
    }
    if (!message) {
      const id = 'portal-field-error-' + ++nextId;
      message = document.createElement('span');
      message.id = id;
      message.className = 'portal-field-error';
      const anchor = field.closest('.password-input-wrap') || field;
      anchor.insertAdjacentElement('afterend',message);
      field.dataset.polishError = id;
      field.setAttribute('aria-describedby',[(field.getAttribute('aria-describedby') || '').trim(),id].filter(Boolean).join(' '));
      if (field.getAttribute('aria-invalid') !== 'true') {
        field.setAttribute('aria-invalid','true'); field.dataset.polishOwnInvalid = 'true';
      }
    }
    message.textContent = field.validationMessage;
  }
  document.addEventListener('focusout', event => { visited.add(event.target); validate(event.target); });
  document.addEventListener('input', event => { if (visited.has(event.target)) validate(event.target); });
  document.addEventListener('change', event => { if (visited.has(event.target)) validate(event.target); });
  window.portalPolish = {count, slide, reorder, empty};
})();
