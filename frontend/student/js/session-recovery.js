(() => {
  const panel = document.querySelector('.session-recovery-error');
  const status = document.querySelector('#recoveryStatus');
  const retry = document.querySelector('#retryRecovery');
  const login = document.querySelector('#recoveryLogin');
  // FIX: SESSION-RESTORE — keep the requested admin URL while restoring its cookie.
  const onAdminPage = location.pathname === '/admin' || location.pathname.startsWith('/admin/html/');
  const requested = onAdminPage ? location.pathname + location.search : new URLSearchParams(location.search).get('returnTo') || '';
  const target = /^\/admin(?:\/html\/[a-z0-9-]+\.html)?(?:\?[^#]*)?$/i.test(requested)
    ? requested + location.hash : '/admin/html/index.html';
  const loginUrl = '/student/html/login.html?resume=admin&returnTo=' + encodeURIComponent(target);
  login.href = loginUrl;

  async function restore() {
    retry.hidden = true;
    login.hidden = true;
    panel.hidden = true;
    try {
      const client = await window.studentAuthClient;
      if (!client) throw new Error('Sign-in unavailable');
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (!data.session) { location.replace(loginUrl); return; }
      const restoreCookie = session => fetch('/api/v1/auth/session', {
        method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token },
        signal: AbortSignal.timeout(8000)
      });
      let response = await restoreCookie(data.session);
      if (response.status === 401) {
        const refreshed = await client.auth.refreshSession();
        if (refreshed.error && ![400, 401, 403].includes(refreshed.error.status)) throw refreshed.error;
        if (refreshed.error || !refreshed.data.session) { location.replace(loginUrl); return; }
        response = await restoreCookie(refreshed.data.session);
      }
      if (response.status === 401) { location.replace(loginUrl); return; }
      if (!response.ok) throw new Error('Session check unavailable');
      if ((await response.json()).portal !== 'admin') {
        status.textContent = 'Administrator access is required.';
        login.hidden = false;
        panel.hidden = false;
        return;
      }
      // Avoid a redirect loop if the browser refuses the admin cookie.
      const key = 'aotmsAdminRecoveryAttempt';
      try {
        const previous = JSON.parse(sessionStorage.getItem(key) || 'null');
        if (previous?.target === target && Date.now() - previous.at < 15000) {
          status.textContent = 'Your browser could not restore the admin session. Check that cookies are enabled.';
          retry.hidden = false;
          login.hidden = false;
          panel.hidden = false;
          return;
        }
        sessionStorage.setItem(key, JSON.stringify({ target, at: Date.now() }));
      } catch { /* Storage is optional. */ }
      if (onAdminPage) location.reload();
      else location.replace(target);
    } catch {
      status.textContent = 'Your session could not be checked. Please try again.';
      retry.hidden = false;
      login.hidden = false;
      panel.hidden = false;
    }
  }
  retry.addEventListener('click', () => {
    try { sessionStorage.removeItem('aotmsAdminRecoveryAttempt'); } catch { /* Optional storage. */ }
    restore();
  });
  restore();
})();
