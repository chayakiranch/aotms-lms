// The landing page defers both scripts. Mount before decorating the public menu.
if (document.body.classList.contains('landing')) PortalNavigation.mount();

if (document.body.classList.contains('landing')) {
  const about = document.querySelector('#about');
  const header = document.querySelector('.site-header');
  const navLinks = [...document.querySelectorAll('.public-nav a, .mobile-menu nav a')];
  const aboutLinks = navLinks.filter(link => new URL(link.href).hash === '#about');
  let frame = 0;

  function showAbout(updateHistory) {
    if (!about) return;
    window.dispatchEvent(new Event('landing:skip-opening'));
    if (updateHistory && location.hash !== '#about') history.pushState(null, '', '#about');
    const offset = header?.getBoundingClientRect().height || 0;
    window.scrollTo({ top: Math.max(0, window.scrollY + about.getBoundingClientRect().top - offset), behavior: 'instant' });
    if (updateHistory) about.focus({ preventScroll: true });
    updateCurrent();
  }

  function updateCurrent() {
    frame = 0;
    if (!about) return;
    const marker = (header?.getBoundingClientRect().height || 0) + 16;
    const active = about.getBoundingClientRect().top <= marker && about.getBoundingClientRect().bottom > marker;
    for (const link of navLinks) {
      if (aboutLinks.includes(link)) {
        if (active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      } else if (new URL(link.href).pathname.endsWith('/index.html')) {
        if (active) link.removeAttribute('aria-current');
        else link.setAttribute('aria-current', 'page');
      }
    }
  }

  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.hash !== '#about' ||
        (url.pathname !== location.pathname && !url.pathname.endsWith('/student/html/index.html'))) return;
    event.preventDefault();
    showAbout(true);
  });
  window.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(updateCurrent); }, { passive: true });
  window.addEventListener('resize', updateCurrent);
  window.addEventListener('hashchange', () => { if (location.hash === '#about') showAbout(false); });
  if (location.hash === '#about') {
    let interacted = false;
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
      window.addEventListener(type, () => { interacted = true; }, { once: true, passive: true });
    }
    const align = () => { if (!interacted && location.hash === '#about') requestAnimationFrame(() => showAbout(false)); };
    if (document.readyState === 'complete') align();
    else window.addEventListener('load', align, { once: true });
  }
  updateCurrent();
}

const menu = document.querySelector('.mobile-menu');

window.navigateWithTransition = (destination) => window.location.assign(destination);

document.querySelectorAll('.public-nav a').forEach((link) => {
  const label = link.textContent.trim();
  if (!label) return;

  link.setAttribute('aria-label', label);
  link.replaceChildren(...Array.from(label, (character, index) => {
    const letter = document.createElement('span');
    letter.className = 'variable-font-char';
    letter.setAttribute('aria-hidden', 'true');
    letter.textContent = character === ' ' ? '\u00a0' : character;
    letter.style.setProperty('--stagger-delay', `${Math.abs(index - (label.length - 1) / 2) * 0.03}s`);
    return letter;
  }));
});

if (menu) {
  const mobileNav = menu.querySelector('nav');
  mobileNav?.addEventListener('click', (event) => {
    if (event.target.closest('a')) menu.open = false;
  });

  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.open) {
      menu.open = false;
      menu.querySelector('summary')?.focus();
    }
  });
}
