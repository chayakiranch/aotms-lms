(() => {
  const root = document.documentElement;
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
