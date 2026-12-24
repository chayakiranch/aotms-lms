(() => {
  const id = name => document.getElementById(name);
  const nav = document.querySelector('.settings-nav');
  const buttons = [...nav.querySelectorAll('[data-settings-section]')];
  const sections = buttons.map(button => button.dataset.settingsSection);
  const value = name => id(name).value.trim();
  const status = (name, message, state = '') => {
    id(name).textContent = message;
    id(name).dataset.state = state;
  };
  let saved = { name: '', mobile: '', email: '', photo: '' };
  let photo = '';
  let loaded = false;
  let preview = false;
  let saving = false;
  let updatingPassword = false;
  let updatingEmail = false;
  let photoRead = 0;
  let sessionRequest = 0;
  let canSignOutOthers = false;
  let signingOutOthers = false;

  function selectSection(section, updateHash = true) {
    const normalized = section.replace(/^settings-/, '');
    const key = sections.includes(normalized) ? normalized : 'profile';
    for (const button of buttons) {
      const active = button.dataset.settingsSection === key;
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
      id(button.getAttribute('aria-controls')).hidden = !active;
    }
    if (updateHash && location.hash !== '#' + key) history.replaceState(null, '', '#' + key);
    if (key === 'security' && loaded) loadSessions();
  }
  nav.addEventListener('click', event => {
    const button = event.target.closest('[data-settings-section]');
    if (button) selectSection(button.dataset.settingsSection);
  });
  window.addEventListener('hashchange', () => selectSection(location.hash.slice(1), false));
  selectSection(location.hash.slice(1), false);

  function paintPhoto() {
    const image = id('photoPreview');
    if (photo) image.src = photo;
    else image.removeAttribute('src');
    image.hidden = !photo;
    id('photoInitial').hidden = Boolean(photo);
    id('photoInitial').textContent = (value('fullName').charAt(0) || 'S').toUpperCase();
    id('uploadPhoto').textContent = photo ? 'Replace photo' : 'Upload photo';
    id('removePhoto').hidden = !photo;
  }
  function profileDirty() {
    return loaded && (value('fullName') !== (saved.name || '') ||
      value('mobileNumber') !== (saved.mobile || '') || photo !== (saved.photo || ''));
  }
  function passwordDirty() {
    return ['currentPassword', 'newPassword', 'confirmPassword'].some(name => id(name).value.length > 0);
  }
  function emailDirty() {
    return loaded && value('emailAddress').toLowerCase() !== (saved.email || '').toLowerCase();
  }
  function refresh() {
    const dirty = profileDirty();
    id('saveProfile').disabled = !dirty || saving || preview;
    id('discardProfile').disabled = !(dirty || emailDirty()) || saving || updatingEmail || preview;
    id('updateEmail').hidden = !emailDirty();
    id('emailPassword').hidden = !emailDirty();
    id('updateEmail').disabled = !emailDirty() || updatingEmail || preview;
    if (!emailDirty()) id('emailPassword').value = '';
    id('savePassword').disabled = !passwordDirty() || updatingPassword || !loaded || preview;
    id('discardPassword').disabled = !passwordDirty() || updatingPassword || preview;
    paintPhoto();
  }
  function fillProfile(preserveEmail = false) {
    id('fullName').value = saved.name || '';
    id('mobileNumber').value = saved.mobile || '';
    if (!preserveEmail) id('emailAddress').value = saved.email || '';
    photo = saved.photo || '';
    id('photoInput').value = '';
    refresh();
  }
  id('personalForm').addEventListener('input', () => { status('personalFeedback', ''); refresh(); });
  id('discardProfile').addEventListener('click', () => {
    photoRead++;
    fillProfile();
    status('personalFeedback', 'Changes discarded.');
  });
  id('uploadPhoto').addEventListener('click', () => id('photoInput').click());
  id('removePhoto').addEventListener('click', () => {
    photoRead++;
    photo = '';
    id('photoInput').value = '';
    status('personalFeedback', '');
    refresh();
  });
  id('photoInput').addEventListener('change', () => {
    const file = id('photoInput').files[0];
    const request = ++photoRead;
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1024 * 1024) {
      status('personalFeedback', 'Choose a JPG, PNG or WebP image up to 1 MB.', 'error');
      id('photoInput').value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const image = new Image();
        image.src = reader.result;
        await image.decode();
        if (request !== photoRead) return;
        photo = String(reader.result);
        status('personalFeedback', '');
        refresh();
      } catch {
        if (request === photoRead) status('personalFeedback', 'That image could not be opened.', 'error');
      }
    };
    reader.onerror = () => status('personalFeedback', 'Could not read that image.', 'error');
    reader.readAsDataURL(file);
  });
  id('personalForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!profileDirty() || saving || preview) return;
    const name = value('fullName');
    const mobile = value('mobileNumber');
    if (!name) { status('personalFeedback', 'Enter your full name.', 'error'); return; }
    if (mobile && (!/^\+?[\d ().-]+$/.test(mobile) || !/^\d{7,15}$/.test(mobile.replace(/\D/g, '')))) {
      status('personalFeedback', 'Enter a valid mobile number with 7 to 15 digits.', 'error'); return;
    }
    saving = true;
    id('saveProfile').setAttribute('aria-busy', 'true');
    const controls = [...id('personalForm').querySelectorAll('input, button')];
    controls.forEach(control => { control.disabled = true; });
    try {
      saved = await courseApi.request('me/account', { method: 'PATCH', signedIn: true, body: { name, mobile, photo } });
      showStudentAccount(saved);
      fillProfile(true);
      status('personalFeedback', 'Profile saved.', 'success');
    } catch (error) {
      status('personalFeedback', error.message || 'Could not save your profile.', 'error');
    } finally {
      saving = false;
      controls.forEach(control => { control.disabled = false; });
      id('saveProfile').removeAttribute('aria-busy');
      refresh();
    }
  });
  id('updateEmail').addEventListener('click', async () => {
    const email = value('emailAddress');
    const password = id('emailPassword').value;
    if (!emailDirty() || updatingEmail || preview) return;
    if (!id('emailAddress').checkValidity() || !email || !password) {
      status('personalFeedback', 'Enter a valid email and your current password.', 'error');
      return;
    }
    updatingEmail = true;
    id('updateEmail').disabled = true;
    id('updateEmail').setAttribute('aria-busy', 'true');
    try {
      const client = await window.studentAuthClient;
      if (!client) throw new Error('Authentication is unavailable.');
      const { error: authError } = await client.auth.signInWithPassword({ email: saved.email, password });
      if (authError) throw new Error('Current password verification failed.');
      const { error } = await client.auth.updateUser({ email });
      if (error) throw error;
      id('emailAddress').value = saved.email || '';
      id('emailPassword').value = '';
      status('personalFeedback', 'Email change requested. Confirm the verification email to finish.', 'success');
    } catch (error) {
      status('personalFeedback', error.message || 'Could not request the email change.', 'error');
    } finally {
      updatingEmail = false;
      id('updateEmail').removeAttribute('aria-busy');
      refresh();
    }
  });
  function clearPasswords() {
    id('passwordForm').reset();
    id('passwordForm').querySelectorAll('[data-password-toggle]').forEach(button => {
      const input = button.closest('.password-input-wrap').querySelector('input');
      input.type = 'password';
      button.classList.remove('is-visible');
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', 'Show ' + (input.id === 'currentPassword' ? 'current password' : input.id === 'newPassword' ? 'new password' : 'confirm new password'));
    });
    status('securityFeedback', '');
    refresh();
  }
  id('passwordForm').addEventListener('input', () => { status('securityFeedback', ''); refresh(); });
  id('discardPassword').addEventListener('click', clearPasswords);
  function deviceName(agent) {
    if (!agent) return 'Browser session';
    const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\/|FxiOS\//.test(agent) ? 'Firefox' :
      /Chrome\/|CriOS\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser';
    const device = /iPhone|iPad|iPod/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' :
      /Windows/.test(agent) ? 'Windows' : /Macintosh|Mac OS X/.test(agent) ? 'macOS' :
      /Linux/.test(agent) ? 'Linux' : '';
    return device ? browser + ' on ' + device : browser;
  }
  function lastActive(date) {
    const time = Date.parse(date);
    if (!Number.isFinite(time)) return 'Unknown activity time';
    const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
    if (seconds < 60) return 'Just now';
    const [amount, unit] = seconds < 3600 ? [Math.floor(seconds / 60), 'minute'] :
      seconds < 86400 ? [Math.floor(seconds / 3600), 'hour'] : [Math.floor(seconds / 86400), 'day'];
    return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-amount, unit);
  }
  async function loadSessions(message = '') {
    const request = ++sessionRequest;
    const list = id('sessionList');
    const button = id('signOutOthers');
    canSignOutOthers = false;
    button.disabled = true;
    if (preview) {
      list.replaceChildren();
      status('sessionFeedback', 'Sessions are unavailable in administrator preview.');
      return;
    }
    status('sessionFeedback', 'Loading sessions…');
    try {
      const data = await courseApi.request('me/security/sessions', { signedIn: true });
      if (request !== sessionRequest) return;
      const sessions = Array.isArray(data.sessions) ? data.sessions : [];
      list.replaceChildren();
      for (const session of sessions) {
        const row = document.createElement('li');
        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = deviceName(session.userAgent);
        if (session.userAgent) title.title = session.userAgent;
        const detail = document.createElement('small');
        detail.textContent = [session.ip, 'Last active ' + lastActive(session.lastActiveAt || session.createdAt)].filter(Boolean).join(' · ');
        info.append(title, detail);
        const badge = document.createElement('span');
        badge.className = 'security-session-badge' + (session.isCurrent ? ' is-current' : '');
        badge.textContent = session.isCurrent ? 'Current session' : 'Active';
        row.append(info, badge);
        list.append(row);
      }
      canSignOutOthers = Boolean(data.currentSessionId && sessions.some(s => s.isCurrent) && sessions.some(s => !s.isCurrent));
      button.disabled = !canSignOutOthers || signingOutOthers;
      status('sessionFeedback', message || (!sessions.length ? 'No active sessions found.' :
        !sessions.some(s => s.isCurrent) ? 'The current session could not be identified.' :
        sessions.length === 20 ? 'Showing up to 20 recent sessions.' : ''), message ? 'success' : '');
    } catch (error) {
      if (request !== sessionRequest) return;
      list.replaceChildren();
      status('sessionFeedback', error.message || 'Could not load active sessions.', 'error');
    }
  }
  id('signOutOthers').addEventListener('click', () => {
    if (!canSignOutOthers || signingOutOthers || preview) return;
    const dialog = id('signOutOthersDialog');
    dialog.returnValue = 'cancel';
    dialog.showModal();
  });
  id('signOutOthersDialog').addEventListener('close', async () => {
    if (id('signOutOthersDialog').returnValue !== 'confirm' || !canSignOutOthers || signingOutOthers || preview) return;
    signingOutOthers = true;
    const button = id('signOutOthers');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    status('sessionFeedback', 'Signing out other devices…');
    try {
      const client = await window.studentAuthClient;
      if (!client) throw new Error('Authentication is unavailable.');
      const { error } = await client.auth.signOut({ scope: 'others' });
      if (error) throw error;
      await loadSessions('Other sessions have been signed out.');
    } catch (error) {
      status('sessionFeedback', error.message || 'Could not sign out other devices.', 'error');
    } finally {
      signingOutOthers = false;
      button.removeAttribute('aria-busy');
      button.disabled = !canSignOutOthers;
    }
  });
  id('passwordForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!loaded || preview || updatingPassword) return;
    const current = id('currentPassword').value;
    const next = id('newPassword').value;
    if (!current || [...next].length < 12 || !next.trim() || new TextEncoder().encode(next).length > 72) {
      status('securityFeedback', 'Use at least 12 characters and at most 72 bytes for your new password.', 'error'); return;
    }
    if (next !== id('confirmPassword').value) {
      status('securityFeedback', 'Passwords do not match.', 'error'); return;
    }
    updatingPassword = true;
    const controls = [...id('passwordForm').querySelectorAll('input, button')];
    controls.forEach(control => { control.disabled = true; });
    id('savePassword').setAttribute('aria-busy', 'true');
    try {
      const client = await window.studentAuthClient;
      if (!client || !saved.email) throw new Error('Authentication is unavailable.');
      const { error: authError } = await client.auth.signInWithPassword({ email: saved.email, password: current });
      if (authError) throw new Error('Current password verification failed.');
      const { error } = await client.auth.updateUser({ password: next });
      if (error) throw error;
      clearPasswords();
      status('securityFeedback', 'Password updated.', 'success');
    } catch (error) {
      status('securityFeedback', error.message || 'Could not update your password.', 'error');
    } finally {
      updatingPassword = false;
      controls.forEach(control => { control.disabled = false; });
      id('savePassword').removeAttribute('aria-busy');
      refresh();
      if (!id('settings-security').hidden) loadSessions();
    }
  });
  const themeChoices = [...document.querySelectorAll('[name="themePreference"]')];
  function syncTheme() {
    const preference = document.documentElement.dataset.themePreference || 'light';
    themeChoices.forEach(choice => { choice.checked = choice.value === preference; });
  }
  syncTheme();
  document.addEventListener('theme-preference-change', syncTheme);
  themeChoices.forEach(choice => choice.addEventListener('change', () => {
    if (!choice.checked) return;
    const persisted = applyTheme(choice.value);
    status('themeFeedback', persisted ? 'Theme preference saved.' : 'Theme applied for this page; browser storage is unavailable.', persisted ? 'success' : 'error');
  }));

  window.UnsavedChanges.register(() => profileDirty() || emailDirty() ||
    ['newPassword', 'confirmPassword'].some(name => id(name).value.length > 0));
  async function load() {
    const controls = [...document.querySelectorAll('.settings-card :is(input, button)')];
    controls.forEach(control => { control.disabled = true; });
    try {
      const context = await window.studentPortalContext;
      preview = Boolean(context?.preview);
      saved = await loadStudentAccount();
      loaded = true;
      fillProfile();
      if (!preview) controls.forEach(control => { control.disabled = false; });
      refresh();
      if (!id('settings-security').hidden) loadSessions();
      if (preview) {
        status('emailStatus', 'Verification status is unavailable in administrator preview.');
        return;
      }
      try {
        const client = await window.studentAuthClient;
        const result = client && await client.auth.getUser();
        const user = result?.data?.user;
        status('emailStatus', user?.email_confirmed_at ? 'Verified' : user ? 'Not verified' : 'Verification status unavailable',
          user?.email_confirmed_at ? 'success' : user ? 'error' : '');
      } catch {
        status('emailStatus', 'Verification status unavailable');
      }
    } catch {
      status('personalFeedback', 'Could not load your profile. Refresh to try again.', 'error');
    }
  }
  document.addEventListener('DOMContentLoaded', load, { once: true });
})();
