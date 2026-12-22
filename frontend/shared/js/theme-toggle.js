const themeRoot = document.documentElement;
const themeMeta = document.querySelector('meta[name="theme-color"]');
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function syncThemeClass() {
  document.body.classList.toggle('dark-theme', themeRoot.dataset.theme === 'dark');
}

function updateThemeButtons() {
  const nextTheme = themeRoot.dataset.theme === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${nextTheme} theme`;
  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    button.setAttribute('aria-label', label);
    button.title = label;
  });
  if (themeMeta) themeMeta.content = themeRoot.dataset.theme === 'dark' ? '#080b12' : '#f1f5f9';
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
document.addEventListener('student:portal-mounted', updateThemeButtons);
document.addEventListener('admin:editor-mounted', updateThemeButtons);
let themeTransition = null;
let themeTarget = null;
let themeRequest = 0;
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-theme-toggle]');
  if (!button) return;
  const current = themeTarget || themeRoot.dataset.theme;
  const nextTheme = current === 'dark' ? 'light' : 'dark';
  const request = ++themeRequest;
  themeTarget = nextTheme;
  if (themeTransition) themeTransition.skipTransition();
  const clean = () => {
    if (request !== themeRequest) return;
    themeTransition = null;
    themeTarget = null;
    themeRoot.classList.remove('theme-wave-active');
    for (const property of ['--theme-origin-x', '--theme-origin-y', '--theme-reveal-radius']) {
      themeRoot.style.removeProperty(property);
    }
  };
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    applyTheme(nextTheme);
    clean();
    return;
  }

  const bounds = button.getBoundingClientRect();
  const x = bounds.left + bounds.width / 2;
  const y = bounds.top + bounds.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  if (typeof document.startViewTransition === 'function') {
    try {
      themeRoot.style.setProperty('--theme-origin-x', `${x}px`);
      themeRoot.style.setProperty('--theme-origin-y', `${y}px`);
      themeRoot.style.setProperty('--theme-reveal-radius', `${radius}px`);
      themeRoot.classList.add('theme-wave-active');
      themeTransition = document.startViewTransition(() => {
        if (request === themeRequest) applyTheme(nextTheme);
      });
      // A skipped transition may reject ready; its finished promise still cleans up.
      themeTransition.ready.catch(() => {});
      themeTransition.finished.then(clean, clean);
      return;
    } catch { clean(); }
  }

  applyTheme(nextTheme);
  clean();
  const ripple = document.createElement('span');
  ripple.className = 'theme-ripple';
  ripple.setAttribute('aria-hidden', 'true');
  ripple.style.left = `${x}px`;
  ripple.style.top = `${y}px`;
  ripple.style.setProperty('--theme-ripple-scale', String(Math.ceil(radius / 12)));
  document.body.append(ripple);
  ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
});
