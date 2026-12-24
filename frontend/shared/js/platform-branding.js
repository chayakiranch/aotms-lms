const platformBranding = (() => {
  const defaults = { accentColor: null, logoUrl: null, faviconUrl: null };
  const root = document.documentElement;
  let current = defaults;
  const ready = fetch('/api/v1/platform/branding')
    .then(response => response.ok ? response.json() : defaults)
    .catch(() => defaults)
    .then(branding => { current = branding; return branding; });

  function ink(hex) {
    const rgb = hex.slice(1).match(/../g).map(channel => {
      const value = parseInt(channel, 16) / 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    });
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] > .179 ? '#000' : '#fff';
  }

  function replace(element, attr, url) {
    if (!url && !element.hasAttribute('data-default-brand-url')) return;
    if (!element.hasAttribute('data-default-brand-url')) {
      element.dataset.defaultBrandUrl = element.getAttribute(attr) || '';
    }
    const next = url || element.dataset.defaultBrandUrl;
    if (element.getAttribute(attr) !== next) element.setAttribute(attr, next);
  }

  function render() {
    const { accentColor, logoUrl, faviconUrl } = current;
    root.toggleAttribute('data-custom-accent', Boolean(accentColor));
    if (accentColor) {
      root.style.setProperty('--brand-fill', accentColor);
      root.style.setProperty('--brand-fill-hover', 'color-mix(in srgb, ' + accentColor + ' 94%, ' + ink(accentColor) + ')');
      root.style.setProperty('--custom-accent-ink', ink(accentColor));
    }
    for (const logo of document.querySelectorAll('.brand img.brand-wordmark, .student-brand img, .admin-brand img, .checkout-header img')) {
      replace(logo, 'src', logoUrl);
    }
    for (const icon of document.querySelectorAll('link[rel~="icon"]')) replace(icon, 'href', faviconUrl);
  }

  for (const eventName of ['DOMContentLoaded', 'student:portal-mounted', 'admin:editor-mounted']) {
    document.addEventListener(eventName, () => ready.then(render));
  }
  return { ready, ink, apply(branding) { current = branding; render(); } };
})();
