let studentAccountRequest;
function loadStudentAccount() {
  studentAccountRequest ??= Promise.resolve(window.studentPortalContext).then(context =>
    context?.preview ? context.demoProfile : courseApi.request('me/account', { signedIn: true })
  ).catch(error => {
    studentAccountRequest = undefined;
    throw error;
  });
  return studentAccountRequest;
}

function showStudentAccount(account) {
  if (!account?.name) return;
  if (account.id !== 'admin-preview') try {
    sessionStorage.setItem('aotmsStudentName', account.name);
    if (account.id) sessionStorage.setItem('aotmsStudentId', account.id);
  } catch { /* Optional cache. */ }
  if (account.id !== 'admin-preview') try {
    if (/^data:image\/(png|jpeg|webp);base64,/i.test(account.photo || '') && account.photo.length <= 1400000) {
      sessionStorage.setItem('aotmsStudentPhoto', account.photo);
    } else sessionStorage.removeItem('aotmsStudentPhoto');
  } catch {
    try { sessionStorage.removeItem('aotmsStudentPhoto'); } catch { /* Storage can be blocked. */ }
  }
  document.querySelectorAll('#welcomeName, #sidebarName, #topbarName, #profilePanelTitle').forEach(node => {
    if (node.textContent !== account.name) node.textContent = account.name;
  });
  document.querySelectorAll('#sidebarAvatar, #topbarAvatar, #panelAvatar').forEach(node => {
    if (account.photo) {
      const image = new Image();
      image.alt = '';
      image.src = account.photo;
      node.replaceChildren(image);
    } else {
      node.textContent = account.name.charAt(0).toUpperCase();
    }
  });
}

(() => {
  const loginUrl = new URL('login.html', window.location.href);
  const protectedPage = document.documentElement.hasAttribute('data-requires-student');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  let signingOut = false;

  function leave() {
    for (const key of ['aotmsStudentName', 'aotmsStudentId', 'aotmsStudentPhoto', 'aotmsDemoSettings']) {
      try { sessionStorage.removeItem(key); } catch { /* Storage can be blocked. */ }
    }
    window.location.replace(loginUrl.href);
  }

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('#signOutLink, #profileSignout');
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (signingOut) return;
    signingOut = true;
    button.setAttribute('aria-busy', 'true');
    button.setAttribute('aria-disabled', 'true');
    status.textContent = '';
    status.remove();
    const context = window.studentPortalContext ? await window.studentPortalContext.catch(() => null) : null;
    if (context?.preview) { sessionStorage.removeItem('aotmsAdminStudentPreview'); location.assign('/admin/html/index.html'); return; }
    try {
      const response = await fetch('/api/v1/admin/session', { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not end admin session');
      const client = await window.studentAuthClient;
      if (!client) throw new Error('Authentication unavailable');
      // Record the explicit sign-out request when the API is reachable.
      try {
        const { data } = await client.auth.getSession();
        if (data.session) await fetch('/api/v1/me/activity/sign-out', {
          method: 'POST', headers: { Authorization: 'Bearer ' + data.session.access_token },
          signal: AbortSignal.timeout(2000)
        });
      } catch { /* Signing out must still work offline. */ }
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      leave();
    } catch {
      status.textContent = 'Sign-out could not be completed. Please try again.';
      button.after(status);
      button.removeAttribute('aria-busy');
      button.removeAttribute('aria-disabled');
      signingOut = false;
    }
  }, true);

  let profileScheduled = false;
  const updateProfile = () => {
    const load = () => loadStudentAccount().then(showStudentAccount).catch(() => {});
    if (!window.classroomVerifiedSession) return load();
    if (profileScheduled) return;
    profileScheduled = true;
    // Let the lesson media start before fetching secondary account details.
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      load();
    };
    document.addEventListener('loadeddata', event => {
      if (event.target instanceof HTMLVideoElement) start();
    }, {capture: true, once: true});
    setTimeout(start, 3500);
  };
  document.addEventListener('student:portal-mounted', updateProfile);
  if (!protectedPage && document.querySelector('#studentShell')) updateProfile();

  if (!protectedPage) return;
  const loadingScreen = document.querySelector('.student-session-loading');
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      window.UnsavedChanges?.allowNavigation();
      window.location.reload();
    }
  });

  async function checkSession() {
    try {
      const client = await window.studentAuthClient;
      if (!client) throw new Error('Sign-in unavailable');
      const context = window.studentPortalContext ? await window.studentPortalContext : null;
      if (context?.redirecting) return;
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (!data.session) return leave();
      let user;
      {
        if (window.classroomVerifiedSession) {
          const verified = await window.classroomVerifiedSession;
          if (!verified.user) {
            if (verified.status === 401) return leave();
            throw new Error('Classroom session check unavailable');
          }
          user = verified.user;
        } else {
          // The portal context already verified this session on this page.
          user = context?.user || await verifyStudentSession(client, data.session);
        }
        if (context?.preview) {
          user = {...context.demoProfile, email:'preview@student.invalid', account:context.demoProfile};
          studentAccountRequest = Promise.resolve(context.demoProfile);
        } else if (user.account) studentAccountRequest = Promise.resolve(user.account);
      }
      const name = user.email.split('@')[0].replace(/[._+-]+/g, ' ')
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
      try {
        const sameStudent = sessionStorage.getItem('aotmsStudentId') === user.id;
        const displayName = user.account?.name || (sameStudent && sessionStorage.getItem('aotmsStudentName')) || name || 'Student';
        if (!context?.preview) {
          sessionStorage.setItem('aotmsStudentName', displayName);
          sessionStorage.setItem('aotmsStudentId', user.id);
        }
        // [NEW] Discard the retired browser-only planner entries.
        for (let index = sessionStorage.length - 1; index >= 0; index--) {
          const key = sessionStorage.key(index);
          if (key === 'aotmsStudyPlanner' || key?.startsWith('aotmsStudyPlanner:')) sessionStorage.removeItem(key);
        }
      } catch { /* The page can display a fallback name. */ }
      const welcome = document.querySelector('#studentName');
      if (welcome) {
        let displayName = name || 'Student';
        if (context?.preview) displayName = context.demoProfile.name;
        else try { displayName = sessionStorage.getItem('aotmsStudentName') || displayName; } catch { /* Optional cache. */ }
        if (welcome.textContent !== displayName) welcome.textContent = displayName;
      }
      client.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT' && !signingOut) leave();
      });
      if (loadingScreen) loadingScreen.hidden = true;
      document.documentElement.removeAttribute('data-session-pending');
      document.documentElement.hidden = false;
      updateProfile();
    } catch (error) {
      if (error.status === 401) return leave();
      // A network outage is not evidence that the user signed out.
      document.documentElement.setAttribute('data-session-error', '');
      if (loadingScreen) {
        loadingScreen.hidden = false;
        const message = loadingScreen.querySelector('[role="status"]');
        if (message) message.textContent = 'Your session could not be checked. Please try again.';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-primary';
        retry.textContent = 'Try again';
        retry.addEventListener('click', () => location.reload());
        loadingScreen.append(retry);
      }
    }
  }

  checkSession();
})();
