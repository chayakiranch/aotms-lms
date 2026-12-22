(() => {
  // Browser-managed navigation prefetch. It downloads documents without executing page scripts.
  const current = new URL(location.href);
  const isAdmin = current.pathname.startsWith('/admin/html/');
  const root = isAdmin ? '/admin/html/' : '/student/html/';
  const excluded = /\/(?:login|signup|reset-password|checkout|404|verify|index)\.html$/;
  const requested = new Set();
  function eligible(anchor) {
    if (!anchor || anchor.target && anchor.target !== '_self' || anchor.hasAttribute('download')) return null;
    const url = new URL(anchor.href, current);
    if (url.origin !== current.origin || !url.pathname.startsWith(root) || !url.pathname.endsWith('.html')) return null;
    if (!isAdmin && excluded.test(url.pathname)) return null;
    if (url.pathname === current.pathname && url.search === current.search) return null;
    if (url.searchParams.has('adminPreview')) return null;
    url.hash = '';
    return url.href;
  }
  function prefetch(anchor) {
    const url = eligible(anchor);
    if (!url || requested.has(url) || requested.size >= 16) return;
    requested.add(url);
    const hint = document.createElement('link');
    hint.rel = 'prefetch';
    hint.as = 'document';
    hint.href = url;
    document.head.append(hint);
  }
  function intent(event) {
    const element = event.target instanceof Element ? event.target.closest('a[href]') : null;
    prefetch(element);
  }
  document.addEventListener('pointerover', intent, {passive:true});
  document.addEventListener('focusin', intent);
  // Warm a bounded set of navigation entries after the active page has rendered.
  function warmSidebar() {
    if (navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType || '')) return;
    const links = [...document.querySelectorAll('.student-nav-link[href]')];
    for (const link of links) prefetch(link);
  }
  window.addEventListener('load', () => {
    if ('requestIdleCallback' in window) requestIdleCallback(warmSidebar,{timeout:1800});
    else setTimeout(warmSidebar, 900);
  }, {once:true});
})();