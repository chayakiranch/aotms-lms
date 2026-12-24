(() => {
  const enabled = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const stage = document.querySelector('.landing .stage');
  const landing = document.querySelector('.landing #view');
  if (!landing || !stage) return;
  let frame = 0, pending = null, glow = null, magnet = null;
  const actions = [...landing.querySelectorAll('.actions a.action')];
  actions.forEach(action => action.classList.add('landing-magnetic'));

  function clear() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0; pending = null;
    glow?.classList.remove('spotlight-active');
    if (magnet) {
      magnet.style.removeProperty('--mag-x');
      magnet.style.removeProperty('--mag-y');
    }
    glow = magnet = null;
  }
  function update() {
    frame = 0;
    if (!enabled.matches || !pending) return clear();
    const {x,y,target} = pending;
    const surface = target.closest('.study-card,.showcase,.stage');
    if (glow !== surface) glow?.classList.remove('spotlight-active');
    glow = surface;
    if (glow) {
      const r = glow.getBoundingClientRect();
      glow.style.setProperty('--spot-x', (x-r.left)+'px');
      glow.style.setProperty('--spot-y', (y-r.top)+'px');
      glow.classList.add('spotlight-active');
    }
    let nearest = null, distance = 42;
    for (const action of actions) {
      const r = action.getBoundingClientRect();
      const dx = Math.max(r.left-x,0,x-r.right), dy = Math.max(r.top-y,0,y-r.bottom);
      const d = Math.hypot(dx,dy);
      if (d < distance) { nearest = action; distance = d; }
    }
    if (magnet !== nearest && magnet) {
      magnet.style.removeProperty('--mag-x'); magnet.style.removeProperty('--mag-y');
    }
    magnet = nearest;
    if (magnet) {
      const r = magnet.getBoundingClientRect();
      const strength = 1-distance/42;
      const clamp = value => Math.max(-5,Math.min(5,value));
      magnet.style.setProperty('--mag-x',clamp((x-r.left-r.width/2)*.10*strength)+'px');
      magnet.style.setProperty('--mag-y',clamp((y-r.top-r.height/2)*.14*strength)+'px');
    }
  }
  landing.addEventListener('pointermove', event => {
    if (!enabled.matches || event.pointerType !== 'mouse' || !(event.target instanceof Element)) return;
    pending = {x:event.clientX,y:event.clientY,target:event.target};
    if (!frame) frame = requestAnimationFrame(update);
  }, {passive:true});
  landing.addEventListener('pointerleave',clear);
  landing.addEventListener('pointercancel',clear);
  landing.addEventListener('focusin',clear);
  enabled.addEventListener('change',clear);
  window.addEventListener('pagehide',clear);
})();
