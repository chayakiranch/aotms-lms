function openLegacyVerificationLink() {
  if (location.hash === '#verify') location.replace('verify.html');
}

openLegacyVerificationLink();
window.addEventListener('hashchange', openLegacyVerificationLink);

// Keep the public page independent of the availability of the account service.
// Load the same Supabase client as the student portal after the opening page loads.
function loadAccountScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

async function connectAccountLinks() {
  if (!window.studentAuthClient) {
    if (!window.supabase) await loadAccountScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2');
    await loadAccountScript('../js/auth-client.js?v=3');
  }
  const client = await window.studentAuthClient;
  if (!client) return;

  // Preserve existing SVGs, mobile menu handlers and guest destinations on sign-out.
  const links = [];
  function register(selector, destination, label) {
    for (const link of document.querySelectorAll(selector)) {
      const text = Array.from(link.childNodes).find(node => node.nodeType === Node.TEXT_NODE && node.data.trim());
      if (!text) continue;
      const original = text.data;
      const href = link.getAttribute('href');
      links.push(active => {
        link.setAttribute('href', active ? destination : href);
        text.data = active ? original.replace(original.trim(), label) : original;
      });
    }
  }
  register('.site-header a[href="login.html"], footer a[href="login.html"]', 'my-courses.html', 'My courses');
  register('.site-header a[href="signup.html"], footer a[href="signup.html"]', 'dashboard.html', 'Dashboard');
  register('.opening a[href="signup.html"]', 'dashboard.html', 'Continue learning');
  register('.closing a[href="signup.html"]', 'dashboard.html', 'Open dashboard');
  register('[data-student-link="compiler.html"]', 'compiler.html', 'Open compiler');
  register('[data-student-link="dashboard.html"]', 'dashboard.html', 'Open dashboard');

  let revision = 0;
  let currentUser;
  function update(active) {
    links.forEach(apply => apply(active));
    document.querySelector('.signin').hidden = active;
  }
  function check(session) {
    const id = session?.user?.id;
    if (id === currentUser) return;
    currentUser = id;
    const request = ++revision;
    update(false);
    if (!id) return;
    // Let the Supabase auth callback release its lock before requesting a session.
    setTimeout(async () => {
      if (request !== revision) return;
      try {
        const user = await courseApi.request('auth/session', { signedIn: true, timeout: 8000 });
        if (request === revision) update(user.id === id);
      } catch {
        if (request === revision) currentUser = undefined;
      }
    }, 0);
  }
  client.auth.onAuthStateChange((event, session) => check(session));
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    currentUser = undefined;
    ++revision;
    update(false);
    client.auth.getSession().then(({ data }) => check(data.session)).catch(() => {});
  });
}

window.addEventListener('load', () => {
  if (location.hash !== '#verify') connectAccountLinks().catch(() => {});
}, { once: true });
