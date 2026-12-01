const themeRoot = document.documentElement;
const themeButtons = [...document.querySelectorAll('[data-theme-toggle]')];
const themeMeta = document.querySelector('meta[name="theme-color"]');
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function syncThemeClass() {
  document.body.classList.toggle('dark-theme', themeRoot.dataset.theme === 'dark');
}

function updateThemeButtons() {
  const nextTheme = themeRoot.dataset.theme === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${nextTheme} theme`;
  themeButtons.forEach((button) => {
    button.setAttribute('aria-label', label);
    button.title = label;
  });
  if (themeMeta) themeMeta.content = themeRoot.dataset.theme === 'dark' ? '#0b1120' : '#f1f5f9';
}

function syncThemePreference(preference) {
  themeRoot.dataset.themePreference = preference;
  themeRoot.dataset.theme = preference === 'system' ? (systemTheme.matches ? 'dark' : 'light') : preference;
  syncThemeClass();
  updateThemeButtons();
}

function applyTheme(preference) {
  syncThemePreference(preference);
  let persisted = true;
  try {
    localStorage.setItem('aotmsTheme', preference);
  } catch {
    persisted = false;
  }
  document.dispatchEvent(new CustomEvent('theme-preference-change'));
  return persisted;
}

syncThemeClass();
updateThemeButtons();
systemTheme.addEventListener('change', () => {
  if (themeRoot.dataset.themePreference === 'system') syncThemePreference('system');
});
themeButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const nextTheme = themeRoot.dataset.theme === 'dark' ? 'light' : 'dark';
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      applyTheme(nextTheme);
      return;
    }

    const bounds = button.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2;
    const y = bounds.top + bounds.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    if (typeof document.startViewTransition === 'function') {
      themeRoot.style.setProperty('--theme-origin-x', `${x}px`);
      themeRoot.style.setProperty('--theme-origin-y', `${y}px`);
      themeRoot.style.setProperty('--theme-reveal-radius', `${radius}px`);
      const transition = document.startViewTransition(() => applyTheme(nextTheme));
      const clearOrigin = () => {
        themeRoot.style.removeProperty('--theme-origin-x');
        themeRoot.style.removeProperty('--theme-origin-y');
        themeRoot.style.removeProperty('--theme-reveal-radius');
      };
      transition.finished.then(clearOrigin, clearOrigin);
      return;
    }

    applyTheme(nextTheme);
    const ripple = document.createElement('span');
    ripple.className = 'theme-ripple';
    ripple.setAttribute('aria-hidden', 'true');
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    ripple.style.setProperty('--theme-ripple-scale', String(Math.ceil(radius / 12)));
    document.body.append(ripple);
    ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
  });
});
