(() => {
  const loader = document.querySelector('#siteLoader');
  if (!loader || !document.documentElement.classList.contains('landing-loading')) return;

  let skipped = false;
  const timers = [];
  function skipOpening() {
    skipped = true;
    timers.forEach(window.clearTimeout);
    loader.classList.add('is-dismissed');
    loader.classList.remove('is-opening');
    document.documentElement.classList.remove('landing-loading');
  }
  window.addEventListener('landing:skip-opening', skipOpening, { once: true });

  loader.classList.remove('is-dismissed');
  const finishOpening = () => {
    if (skipped || location.hash) return skipOpening();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      loader.classList.add('is-dismissed');
      document.documentElement.classList.remove('landing-loading');
      return;
    }
    timers.push(window.setTimeout(() => {
      loader.classList.add('is-opening');
      loader.dispatchEvent(new Event('landing:opening'));
    }, 220));
    timers.push(window.setTimeout(() => {
      loader.classList.add('is-dismissed');
      document.documentElement.classList.remove('landing-loading');
    }, 1280));
  };

  if (document.readyState === 'complete') finishOpening();
  else window.addEventListener('load', finishOpening, { once: true });
})();
