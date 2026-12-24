(() => {
  const root = document.documentElement;
  const admin = location.pathname.startsWith('/admin');
  try {
    const saved = localStorage.getItem(admin ? 'aotmsRebuiltAdminSidebarPinned' : 'aotmsStudentSidebarPinnedV2');
    root.dataset.portalSidebarPinned = String(saved === null ? !admin : saved === '1');
  } catch { root.dataset.portalSidebarPinned = String(!admin); }
  let preference = 'light';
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
