// Mount the landing header before wiring its links.
if (document.body.classList.contains('landing')) {
  PortalNavigation.mount();
  const header = document.querySelector('.site-header');
  const links = [...document.querySelectorAll('.public-nav a, .mobile-menu nav a')];
  const sections = {
    home: document.querySelector('main'),
    courses: document.querySelector('#courses'),
    about: document.querySelector('#about')
  };

  for (const link of links) {
    const url = new URL(link.href);
    let key;
    if (url.hash === '#about') key = 'about';
    else if (url.pathname.endsWith('/courses.html')) {
      key = 'courses';
      link.setAttribute('href', 'index.html#courses');
    } else if (url.pathname.endsWith('/index.html') && !url.hash) key = 'home';
    if (key) {
      link.dataset.landingSection = key;
      link.classList.remove('active');
    }
  }
  for (const section of Object.values(sections)) {
    if (section && !section.hasAttribute('tabindex')) section.tabIndex = -1;
  }

  let frame = 0;
  function updateCurrent() {
    frame = 0;
    const marker = (header?.getBoundingClientRect().height || 0) + 20;
    const containsMarker = section => {
      if (!section) return false;
      const rect = section.getBoundingClientRect();
      return rect.top <= marker && rect.bottom > marker;
    };
    const active = containsMarker(sections.about) ? 'about' :
      containsMarker(sections.courses) ? 'courses' : 'home';
    header?.classList.toggle('scrolled', window.scrollY > 8);
    for (const link of links) {
      if (link.dataset.landingSection === active) {
        link.setAttribute('aria-current', active === 'home' ? 'page' : 'location');
      } else if (link.dataset.landingSection) link.removeAttribute('aria-current');
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(updateCurrent);
  }
  function showSection(key, push, focus) {
    const section = sections[key];
    if (!section) return;
    window.dispatchEvent(new Event('landing:skip-opening'));
    const hash = key === 'home' ? '' : '#' + key;
    if (push && location.hash !== hash) history.pushState(null, '', location.pathname + location.search + hash);
    const offset = header?.getBoundingClientRect().height || 0;
    const top = key === 'home' ? 0 : window.scrollY + section.getBoundingClientRect().top - offset - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    if (focus) section.focus({ preventScroll: true });
    updateCurrent();
  }

  document.addEventListener('click', event => {
    const link = event.target.closest('[data-landing-section]');
    if (!link || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    showSection(link.dataset.landingSection, true, true);
  });
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('hashchange', () => {
    const key = location.hash.slice(1);
    if (key === 'about' || key === 'courses') showSection(key, false, false);
    else schedule();
  });
  if (location.hash === '#about' || location.hash === '#courses') {
    let interacted = false;
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
      window.addEventListener(type, () => { interacted = true; }, { once: true, passive: true });
    }
    const align = () => {
      const key = location.hash.slice(1);
      if (!interacted && (key === 'about' || key === 'courses')) {
        requestAnimationFrame(() => showSection(key, false, false));
      }
    };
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
  document.addEventListener('pointerdown', event => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  menu.addEventListener('focusout', event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
  const desktopMenu = window.matchMedia(document.body.classList.contains('landing')
    ? '(min-width: 851px)' : '(min-width: 721px)');
  desktopMenu.addEventListener('change', () => { if (desktopMenu.matches) menu.open = false; });
}
