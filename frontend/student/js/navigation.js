// The landing page defers both scripts. Mount before decorating the public menu.
if (document.body.classList.contains('landing')) PortalNavigation.mount();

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
