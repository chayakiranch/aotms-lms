(() => {
  const loader = document.querySelector('#siteLoader');
  if (!loader || !document.documentElement.classList.contains('landing-loading')) return;

  loader.classList.remove('is-dismissed');
  const finishOpening = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      loader.classList.add('is-dismissed');
      document.documentElement.classList.remove('landing-loading');
      return;
    }
    window.setTimeout(() => {
      loader.classList.add('is-opening');
      loader.dispatchEvent(new Event('landing:opening'));
    }, 220);
    window.setTimeout(() => {
      loader.classList.add('is-dismissed');
      document.documentElement.classList.remove('landing-loading');
    }, 1280);
  };

  if (document.readyState === 'complete') finishOpening();
  else window.addEventListener('load', finishOpening, { once: true });
})();
