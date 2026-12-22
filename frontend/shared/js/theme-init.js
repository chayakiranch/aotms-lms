(() => {
  const root = document.documentElement;
  const admin = location.pathname.startsWith('/admin');
  try {
    root.dataset.portalSidebarPinned = String(localStorage.getItem(admin ?
      'aotmsRebuiltAdminSidebarPinned' : 'aotmsSidebarPinned') === '1');
  } catch { root.dataset.portalSidebarPinned = 'false'; }
  let preference = 'dark';
  try {
    const saved = localStorage.getItem('aotmsTheme');
    if (['light', 'dark', 'system'].includes(saved)) preference = saved;
  } catch {
    // The preview still works without browser storage.
  }
  root.dataset.themePreference = preference;
  root.dataset.theme = preference === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : preference;
})();
