// Warm the classroom shell on intent. Protected lesson data is still fetched
// and authorized on entry.
(() => {
  const warmed = new Set();
  const requested = new Set();
  function warm(event) {
    if (navigator.connection?.saveData) return;
    const link = event.target.closest?.('a[href]');
    if (!link || (event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || !url.pathname.endsWith('/student/html/learning.html') ||
        url.searchParams.has('adminPreview') || url.searchParams.has('portalPreview')) return;
    if (warmed.has(url.href) || warmed.size >= 4) return;
    warmed.add(url.href);
    const assets = [url.href, '/shared/js/course-learning.js?v=classroom-speed-1',
      '/student/js/course-learning-page.js?v=classroom-speed-3',
      '/shared/css/course-learning-layout.css?v=classroom-layout-8'];
    for (const href of assets) {
      if (requested.has(href)) continue;
      requested.add(href);
      const hint = document.createElement('link');
      hint.rel = 'prefetch';
      hint.href = href;
      hint.dataset.classroomPrefetch = '';
      document.head.append(hint);
    }
  }
  document.addEventListener('pointerover', warm);
  document.addEventListener('focusin', warm);
})();
