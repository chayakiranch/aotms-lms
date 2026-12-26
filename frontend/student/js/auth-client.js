async function createStudentAuthClient(recovery = false) {
  if (!window.supabase) return null;
  try {
    // The server reads its environment and returns only public browser settings.
    const response = await fetch('/api/v1/auth/config', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return null;

    const { supabaseUrl, supabasePublishableKey } = await response.json();
    if (!supabaseUrl || !supabasePublishableKey?.startsWith('sb_publishable_')) return null;
    const landing = new URLSearchParams(window.location.hash.slice(1));
    const detectSessionInUrl = !recovery && landing.get('type') !== 'recovery';
    return window.supabase.createClient(supabaseUrl, supabasePublishableKey, {
      auth: { detectSessionInUrl, persistSession: !recovery, autoRefreshToken: !recovery }
    });
  } catch {
    return null;
  }
}

window.studentAuthClient = createStudentAuthClient(document.documentElement.hasAttribute('data-password-recovery'));

// A refresh can race with token renewal. Retry a rejected token once through
// Supabase, and keep transport failures distinct from a signed-out session.
async function verifyStudentSession(client, session) {
  const check = token => fetch('/api/v1/auth/session', {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(8000),
    cache: 'no-store'
  });
  let response = await check(session.access_token);
  if (response.status === 401) {
    const { data, error } = await client.auth.refreshSession();
    if (error && ![400, 401, 403].includes(error.status)) throw error;
    if (error || !data.session) throw Object.assign(new Error('Sign-in required.'), { status: 401 });
    response = await check(data.session.access_token);
  }
  if (!response.ok) throw Object.assign(new Error('Unable to verify portal role.'), { status: response.status });
  return response.json();
}

// Portal role and preview are derived from an authenticated server session.
(() => {
  const eligible = /\/student\/html\/(dashboard|courses|course|my-courses|study-planner|certificates|my-purchases|settings|compiler|course-discussion|learning|checkout|support)\.html$/.test(location.pathname);
  if (!eligible) return;
  const query = new URLSearchParams(location.search);
  const coursePreview = query.get('adminPreview') === '1';
  const portalPreview = query.get('portalPreview') === '1' || coursePreview ||
    (window.top === window && sessionStorage.getItem('aotmsAdminStudentPreview') === '1');
  const demoProfile = { id: 'admin-preview', name: 'Preview Student', email: 'preview@student.invalid', mobile: '', photo: '' };
  // The classroom response already verifies the user and their role.
  // Reuse that result so opening a lesson needs no separate session request.
  if (location.pathname.endsWith('/learning.html') && !coursePreview && !portalPreview && window.classroomVerifiedSession) {
    window.studentPortalContext = window.classroomVerifiedSession.then(({user}) => {
      const admin = user?.role === 'admin';
      if (admin) {
        location.replace('/admin/html/index.html');
        return {admin: true, preview: false, redirecting: true};
      }
      if (user) sessionStorage.removeItem('aotmsAdminStudentPreview');
      return {admin: false, preview: false};
    });
    return;
  }
  window.studentPortalContext = (async () => {
    const client = await window.studentAuthClient;
    const result = client && await client.auth.getSession();
    if (result?.error) throw result.error;
    const session = result?.data.session;
    if (!session) return { admin: false, preview: false };
    const user = await verifyStudentSession(client, session);
    const admin = user.role === 'admin';
    if (admin && !portalPreview && !coursePreview) {
      location.replace('/admin/html/index.html');
      return { admin: true, preview: false, redirecting: true };
    }
    const preview = admin && (portalPreview || coursePreview);
    if (admin && portalPreview && window.top === window) sessionStorage.setItem('aotmsAdminStudentPreview', '1');
    if (!admin) sessionStorage.removeItem('aotmsAdminStudentPreview');
    if (preview && location.pathname.endsWith('/checkout.html')) {
      location.replace('/student/html/courses.html?portalPreview=1');
      return {admin, preview, redirecting:true, demoProfile};
    }
    if (preview) {
      if (!location.pathname.endsWith('/learning.html')) {
        document.documentElement.dataset.adminStudentPreview = 'true';
      }
      if (location.pathname.endsWith('/courses.html') && typeof mountCataloguePortal === 'function') {
        const catalogue = document.querySelector('#view.catalogue');
        if (catalogue && !document.querySelector('#studentShell')) mountCataloguePortal(catalogue);
      }
      const mountBanner = () => {
        if (location.pathname.endsWith('/learning.html')) return;
        const root = document.querySelector('#view') || document.querySelector('.student-main > main');
        if (!root) return;
        const existing = document.querySelector('[data-admin-preview-banner]');
        if (existing) { if (existing.parentElement !== root) root.prepend(existing); return; }
        const banner = document.createElement('div');
        banner.dataset.adminPreviewBanner = '';
        banner.setAttribute('role', 'status');
        banner.className = 'admin-preview-banner';
        const copy = document.createElement('div');
        const label = document.createElement('strong');
        label.textContent = coursePreview ? 'Student preview · Saved draft' : 'Student preview · Read only';
        const description = document.createElement('small');
        description.textContent = 'Changes and enrollments are disabled.';
        copy.append(label, description);
        const actions = document.createElement('div');
        actions.className = 'admin-preview-actions';
        if (coursePreview && query.get('course') && location.pathname.endsWith('/course.html')) {
          const classroom = document.createElement('a');
          classroom.href = '/student/html/learning.html?course=' + encodeURIComponent(query.get('course')) + '&adminPreview=1&portalPreview=1';
          classroom.textContent = 'Preview classroom';
          actions.append(classroom);
        }
        const back = document.createElement('a');
        back.href = '/admin/html/index.html';
        back.target = '_top';
        back.textContent = 'Return to admin';
        back.addEventListener('click', () => sessionStorage.removeItem('aotmsAdminStudentPreview'));
        actions.append(back);
        banner.append(copy, actions);
        root.prepend(banner);
      };
      const decorateLinks = () => {
        if (!portalPreview) return;
        for (const link of document.querySelectorAll('a[href]')) {
          const url = new URL(link.href, location.href);
          if (url.origin !== location.origin || !url.pathname.includes('/student/html/')) continue;
          if (url.pathname.endsWith('/checkout.html')) {
            link.setAttribute('aria-disabled', 'true');
            link.title = 'Checkout is disabled in administrator preview.';
            link.hidden = true;
            continue;
          }
          if (/\/(login|signup|reset-password|index|verify)\.html$/.test(url.pathname)) continue;
          if (url.pathname === location.pathname && url.search === location.search && url.hash) continue;
          url.searchParams.set('portalPreview', '1');
          if (url.pathname.endsWith('/learning.html')) url.searchParams.set('adminPreview', '1');
          if (link.href !== url.href) link.href = url.href;
        }
      };
      const refreshPreview = () => {
        mountBanner();
        decorateLinks();
        if (location.pathname.endsWith('/settings.html')) {
          for (const control of document.querySelectorAll('#view form input, #view form textarea, #view form select, #view form button, #view #savePhoto, #view input[type=file]')) {
            control.disabled = true;
          }
        }
      };
      const observer = new MutationObserver(refreshPreview);
      observer.observe(document.body, {childList: true, subtree: true});
      refreshPreview();
      document.addEventListener('click', event => {
        const link = event.target.closest('a[href]');
        if (!link) return;
        const url = new URL(link.href, location.href);
        if (url.origin !== location.origin || !url.pathname.includes('/student/html/')) return;
        if (/\/(checkout|login|signup|reset-password)\.html$/.test(url.pathname)) {
          event.preventDefault(); event.stopImmediatePropagation(); return;
        }
        if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
        if (url.pathname.endsWith('/learning.html')) {
          url.searchParams.set('adminPreview', '1');
          if (portalPreview) url.searchParams.set('portalPreview', '1');
        } else if (portalPreview || !coursePreview) {
          url.searchParams.set('portalPreview', '1');
        } else if (url.pathname !== location.pathname) {
          event.preventDefault(); event.stopImmediatePropagation(); return;
        }
        link.href = url.href;
        // Keep native keyboard, pointer and open-in-new-tab navigation.

      }, true);
      if (location.pathname.endsWith('/settings.html')) document.addEventListener('submit', event => {
        event.preventDefault(); event.stopImmediatePropagation();
      }, true);
    }
    return { admin, preview, portalPreview: admin && portalPreview, demoProfile, user };
  })();
  window.studentPortalContext.catch(() => {});
})();
