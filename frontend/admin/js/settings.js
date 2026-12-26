(() => {
  const Shell = window.AdminRebuildShell;
  const nav = document.getElementById('settingsNav');
  const sectionPicker = document.getElementById('settingsSectionPicker');
  const panelsHost = document.getElementById('settingsPanels');
  const skeleton = document.getElementById('settingsSkeleton');
  const taxDialog = document.getElementById('taxRuleDialog');
  const taxForm = document.getElementById('taxRuleForm');
  const taxError = document.getElementById('taxRuleError');
  const taxCancel = document.getElementById('taxRuleCancel');

  const SECTIONS = [
    'general', 'landing', 'profile', 'roles', 'security', 'payments', 'tax',
    'seller', 'learning', 'certificates', 'analytics', 'integrations'
  ];

  const TIMEZONES = [
    'Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London',
    'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Australia/Sydney'
  ];

  const el = (tag, className = '', text = '') => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  function setStatus(target, text, state = 'ready') {
    const save = target.parentElement?.querySelector('button.primary');
    if ((text === 'Saving…' || text === 'Verifying current password and updating…') && save) {
      save.setAttribute('aria-busy', 'true');
      target.textContent = '';
    } else {
      save?.removeAttribute('aria-busy');
      target.textContent = text;
    }
    target.dataset.state = state;
  }

  function initialSection() {
    const fromHash = location.hash.replace('#', '');
    const fromQuery = new URLSearchParams(location.search).get('section');
    const cand = SECTIONS.includes(fromQuery) ? fromQuery : fromHash;
    return SECTIONS.includes(cand) ? cand : 'general';
  }

  let activeSection = initialSection();
  const mounted = new Map();
  const state = {
    settings: null,
    profile: null,
    sessions: null,
    integrations: null,
    taxEditIndex: -1,
    taxOnUpdate: null
  };

  // FIX: SETTINGS-RESPONSIVE — mirror only the sections available to this account.
  function syncSectionPicker() {
    const buttons = [...nav.querySelectorAll('[data-settings-tab]')].filter(button => !button.hidden);
    const keys = buttons.map(button => button.dataset.settingsTab).join(',');
    if (sectionPicker.dataset.keys !== keys) {
      sectionPicker.replaceChildren(...buttons.map(button => {
        const option = document.createElement('option');
        option.value = button.dataset.settingsTab;
        option.textContent = button.textContent.trim();
        return option;
      }));
      sectionPicker.dataset.keys = keys;
    }
    sectionPicker.value = activeSection;
  }

  function selectSection(key, pushHash = true) {
    if (!SECTIONS.includes(key)) key = 'general';
    activeSection = key;
    syncSectionPicker();
    nav.querySelectorAll('[data-settings-tab]').forEach((btn) => {
      if (btn.dataset.settingsTab === key) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    for (const [secKey, secNode] of mounted) {
      secNode.hidden = secKey !== key;
    }
    if (pushHash && location.hash !== '#' + key) {
      history.replaceState(null, '', '#' + key);
    }
  }

  nav.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-settings-tab]');
    if (!btn) return;
    selectSection(btn.dataset.settingsTab, true);
  });
  sectionPicker.addEventListener('change', () => selectSection(sectionPicker.value));
  syncSectionPicker();

  window.addEventListener('hashchange', () => {
    selectSection(initialSection(), false);
  });

  const dirtySet = new Set();
  window.UnsavedChanges.register(() => dirtySet.size > 0);

  function makeCard(key, title, subtitle) {
    const section = el('section', 'settings-card');
    section.dataset.section = key;
    section.hidden = key !== activeSection;
    const head = el('div', 'settings-card-head');
    head.append(el('h2', '', title), el('p', 'section-help', subtitle));
    const body = el('div', 'settings-card-body');
    const foot = el('div', 'settings-card-foot');
    const feedback = el('p', 'settings-feedback');
    feedback.setAttribute('role', 'status');
    const discardBtn = el('button', 'quiet-action', 'Discard');
    discardBtn.type = 'button';
    discardBtn.disabled = true;
    const saveBtn = el('button', 'primary', 'Save changes');
    saveBtn.type = 'button';
    saveBtn.disabled = true;
    foot.append(feedback, discardBtn, saveBtn);
    section.append(head, body, foot);
    mounted.set(key, section);
    return { section, body, foot, feedback, discardBtn, saveBtn };
  }

  function makeField(labelText, inputNode, helpText = '') {
    const wrap = el('label', 'settings-field');
    wrap.append(el('span', 'settings-field-label', labelText), inputNode);
    if (helpText) wrap.append(el('small', '', helpText));
    return wrap;
  }

  function makeToggle(title, helpText, checked) {
    const label = el('label', 'course-toggle');
    const copy = el('span');
    copy.append(el('strong', '', title), el('small', '', helpText));
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(checked);
    label.append(copy, input);
    return { label, input };
  }

  function bindDirty(key, inputs, saveBtn, feedback, snapshotFn, discardBtn = null, resetFn = null) {
    let clean = JSON.stringify(snapshotFn());
    const refresh = () => {
      const dirty = JSON.stringify(snapshotFn()) !== clean;
      saveBtn.disabled = !dirty;
      if (discardBtn) discardBtn.disabled = !dirty;
      if (dirty) dirtySet.add(key);
      else dirtySet.delete(key);
      if (dirty && feedback.dataset.state === 'success') setStatus(feedback, '');
    };
    for (const inp of inputs) {
      let editing = false;
      const isChoice = inp.tagName === 'SELECT' || ['checkbox', 'radio', 'range'].includes(inp.type);
      const startEditing = event => { if (event.isTrusted) editing = true; };
      inp.addEventListener('beforeinput', event => {
        // Browsers can populate fields without a user editing them.
        if (/^(insertText|insertCompositionText|insertFrom|delete|historyUndo|historyRedo)/.test(event.inputType)) {
          startEditing(event);
        }
      });
      for (const type of ['paste', 'cut', 'drop']) inp.addEventListener(type, startEditing);
      inp.addEventListener('keydown', event => {
        if (isChoice || event.key === 'Backspace' || event.key === 'Delete' ||
            (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey)) startEditing(event);
      });
      if (isChoice) inp.addEventListener('pointerdown', startEditing);
      inp.addEventListener('blur', () => { editing = false; });
      const onEdit = event => {
        if (!event.isTrusted || !editing || inp.matches(':autofill')) return;
        refresh();
      };
      inp.addEventListener('input', onEdit);
      inp.addEventListener('change', onEdit);
    }
    if (discardBtn && resetFn) {
      discardBtn.addEventListener('click', () => {
        resetFn();
        refresh();
        setStatus(feedback, 'Changes discarded.');
      });
    }
    return {
      markClean() {
        clean = JSON.stringify(snapshotFn());
        saveBtn.disabled = true;
        if (discardBtn) discardBtn.disabled = true;
        dirtySet.delete(key);
      },
      refresh
    };
  }

  function readImageFile(file, maxBytes = 512 * 1024) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('No file selected.'));
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        return reject(new Error('Choose a PNG, JPEG, or WebP image.'));
      }
      if (file.size > maxBytes) {
        return reject(new Error('Image must be 512 KB or smaller.'));
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read the selected file.'));
      reader.readAsDataURL(file);
    });
  }

  /* 1. General Settings */
  function renderGeneral(data) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'general',
      'General Settings',
      'Manage learner registration availability and public support contact details.'
    );
    let saved = {
      registrationEnabled: (data.general || {}).registrationEnabled !== false,
      supportEmail: (data.general || {}).supportEmail || 'support@aotms.in',
      supportPhone: (data.general || {}).supportPhone || ''
    };
    const regToggle = makeToggle(
      'Allow new student registration',
      'Disable to pause public sign-ups on the registration page.',
      saved.registrationEnabled
    );
    const emailInput = document.createElement('input');
    emailInput.type = 'email';
    emailInput.required = true;
    emailInput.value = saved.supportEmail;
    const phoneInput = document.createElement('input');
    phoneInput.type = 'tel';
    phoneInput.maxLength = 25;
    phoneInput.placeholder = '+91 98765 43210';
    phoneInput.value = saved.supportPhone;

    const grid = el('div', 'form-grid');
    grid.append(
      makeField('Support email', emailInput),
      makeField('Support contact number', phoneInput, 'Optional phone number shown for learner support.')
    );
    body.append(regToggle.label, grid);

    const tracker = bindDirty(
      'general',
      [regToggle.input, emailInput, phoneInput],
      saveBtn,
      feedback,
      () => ({
        registrationEnabled: regToggle.input.checked,
        supportEmail: emailInput.value.trim(),
        supportPhone: phoneInput.value.trim()
      }),
      discardBtn,
      () => {
        regToggle.input.checked = saved.registrationEnabled;
        emailInput.value = saved.supportEmail;
        phoneInput.value = saved.supportPhone;
      }
    );

    saveBtn.addEventListener('click', async () => {
      if (!emailInput.checkValidity()) {
        setStatus(feedback, 'Enter a valid support email address.', 'error');
        return;
      }
      saveBtn.disabled = true;
      discardBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        const res = await Shell.api('admin/settings/general', {
          method: 'PUT',
          body: JSON.stringify({
            registrationEnabled: regToggle.input.checked,
            supportEmail: emailInput.value.trim(),
            supportPhone: phoneInput.value.trim()
          })
        });
        saved = {
          registrationEnabled: Boolean(res.registrationEnabled),
          supportEmail: res.supportEmail || '',
          supportPhone: res.supportPhone || ''
        };
        emailInput.value = saved.supportEmail;
        phoneInput.value = saved.supportPhone;
        regToggle.input.checked = saved.registrationEnabled;
        tracker.markClean();
        setStatus(feedback, 'General settings saved.', 'success');
      } catch (err) {
        setStatus(feedback, err.message, 'error');
        tracker.refresh();
      }
    });
    return section;
  }

  function renderLanding(data) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'landing', 'Landing Page',
      'Choose the courses and their order in the two landing page sections.'
    );
    const normalize = value => ['featured', 'explore'].flatMap(key =>
      Array.from({ length: 3 }, (_, index) => value?.[key]?.[index] || ''));
    let saved = normalize(data.landingCourses);
    let values = [...saved];
    let courses = [];
    let tracker;
    const selects = [];
    const moves = [];
    body.append(el('p', 'section-help', 'Each course can appear once. Empty positions are filled automatically from published courses.'));

    for (const [group, title] of [['featured', 'Featured courses'], ['explore', 'Explore courses']]) {
      const groupBox = el('fieldset', 'landing-course-group');
      groupBox.append(el('legend', '', title));
      for (let position = 0; position < 3; position++) {
        const index = selects.length;
        const row = el('div', 'landing-course-row');
        const select = document.createElement('select');
        select.setAttribute('aria-label', title + ', position ' + (position + 1));
        const field = makeField('Position ' + (position + 1), select);
        const actions = el('div', 'settings-inline-actions');
        const buttons = [-1, 1].map(direction => {
          const button = el('button', 'quiet-action', direction < 0 ? '↑' : '↓');
          button.type = 'button';
          button.setAttribute('aria-label', 'Move ' + title + ' position ' + (position + 1) + (direction < 0 ? ' up' : ' down'));
          button.addEventListener('click', () => {
            const next = index + direction;
            [values[index], values[next]] = [values[next], values[index]];
            paint();
            tracker?.refresh();
          });
          actions.append(button);
          return button;
        });
        select.addEventListener('change', () => {
          values[index] = select.value;
          paint();
          tracker?.refresh();
        });
        selects.push(select);
        moves.push(buttons);
        row.append(field, actions);
        groupBox.append(row);
      }
      body.append(groupBox);
    }

    function paint() {
      selects.forEach((select, index) => {
        select.replaceChildren(new Option('Automatic selection', ''));
        for (const course of courses) {
          const option = new Option(course.title, course.id);
          option.disabled = values.some((id, other) => other !== index && id === course.id);
          select.add(option);
        }
        if (values[index] && !courses.some(course => course.id === values[index])) {
          select.add(new Option('Unavailable: ' + values[index], values[index]));
        }
        select.value = values[index];
        moves[index][0].disabled = index % 3 === 0 || !values[index];
        moves[index][1].disabled = index % 3 === 2 || !values[index];
      });
    }

    paint();
    tracker = bindDirty('landing', [], saveBtn, feedback, () => values, discardBtn, () => {
      values = [...saved];
      paint();
    });
    async function loadCourses() {
      selects.forEach(select => { select.disabled = true; });
      moves.flat().forEach(button => { button.disabled = true; });
      setStatus(feedback, 'Loading published courses…');
      retry.hidden = true;
      try {
        const all = [];
        for (let offset = 0; ; offset += 100) {
          const page = await Shell.api('courses?limit=100&offset=' + offset);
          if (!Array.isArray(page)) throw new Error('Invalid course list.');
          all.push(...page);
          if (page.length < 100) break;
        }
        courses = all;
        selects.forEach(select => { select.disabled = false; });
        paint();
        setStatus(feedback, courses.length ? '' : 'No published courses available.');
      } catch (error) {
        setStatus(feedback, error.message || 'Could not load courses.', 'error');
        retry.hidden = false;
      }
    }
    const retry = el('button', 'quiet-action', 'Retry loading courses');
    retry.type = 'button';
    retry.hidden = true;
    retry.addEventListener('click', loadCourses);
    body.append(retry);
    loadCourses();
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = discardBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        const result = await Shell.api('admin/settings/landing-courses', {
          method: 'PUT', body: JSON.stringify({
            featured: values.slice(0, 3).map(id => id || null), explore: values.slice(3).map(id => id || null)
          })
        });
        saved = normalize(result);
        values = [...saved];
        paint();
        tracker.markClean();
        setStatus(feedback, 'Landing page courses saved.', 'success');
      } catch (error) {
        setStatus(feedback, error.message, 'error');
        tracker.refresh();
      }
    });
    return section;
  }

  /* 2. My Profile */
  function renderProfile(prof) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'profile',
      'My Profile',
      'Update your full name, profile photo, mobile number, and verified sign-in email.'
    );
    let saved = {
      name: prof.name || '',
      mobile: prof.mobile || '',
      photo: prof.photo || ''
    };
    let currentPhoto = saved.photo;
    const avatarWrap = el('div', 'settings-avatar-row');
    const avatarBox = el('div', 'settings-avatar-preview');
    function paintAvatar() {
      avatarBox.replaceChildren();
      if (currentPhoto) {
        const img = document.createElement('img');
        img.src = currentPhoto;
        img.alt = 'Admin profile preview';
        avatarBox.append(img);
      } else {
        avatarBox.textContent = (nameInput.value.trim().charAt(0) || 'A').toUpperCase();
      }
    }

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp';
    fileInput.hidden = true;
    const uploadBtn = el('button', '', currentPhoto ? 'Replace photo' : 'Upload photo');
    uploadBtn.type = 'button';
    const removeBtn = el('button', 'quiet-action', 'Remove');
    removeBtn.type = 'button';
    removeBtn.hidden = !currentPhoto;
    const photoBtns = el('div', 'settings-inline-actions');
    photoBtns.append(uploadBtn, removeBtn, fileInput);
    avatarWrap.append(avatarBox, photoBtns);

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.maxLength = 100;
    nameInput.required = true;
    nameInput.value = saved.name;
    const mobileInput = document.createElement('input');
    mobileInput.type = 'tel';
    mobileInput.maxLength = 25;
    mobileInput.placeholder = 'Optional';
    mobileInput.value = saved.mobile;

    const emailInput = document.createElement('input');
    emailInput.type = 'email';
    emailInput.value = prof.email || '';
    const emailCurrentPw = document.createElement('input');
    emailCurrentPw.type = 'password';
    emailCurrentPw.autocomplete = 'current-password';
    emailCurrentPw.placeholder = 'Current password (required to change email)';
    emailCurrentPw.hidden = true;
    const emailBtn = el('button', '', 'Update email');
    emailBtn.type = 'button';
    emailBtn.disabled = true;
    const emailStatus = el('small', 'settings-inline-status');
    const emailRow = el('div', 'settings-email-row');
    emailRow.append(emailInput, emailCurrentPw, emailBtn);

    const grid = el('div', 'form-grid');
    grid.append(
      makeField('Full name', nameInput),
      makeField('Mobile number (optional)', mobileInput)
    );
    const emailWrap = makeField('Registered email', emailRow, 'Reauthentication is required. A verification link will be sent to the new address.');
    emailWrap.append(emailStatus);

    body.append(avatarWrap, grid, emailWrap);
    paintAvatar();

    const tracker = bindDirty(
      'profile',
      [nameInput, mobileInput],
      saveBtn,
      feedback,
      () => ({
        name: nameInput.value.trim(),
        mobile: mobileInput.value.trim(),
        photo: currentPhoto
      }),
      discardBtn,
      () => {
        nameInput.value = saved.name;
        mobileInput.value = saved.mobile;
        currentPhoto = saved.photo;
        uploadBtn.textContent = currentPhoto ? 'Replace photo' : 'Upload photo';
        removeBtn.hidden = !currentPhoto;
        paintAvatar();
      }
    );

    uploadBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      try {
        currentPhoto = await readImageFile(file, 900 * 1024);
        paintAvatar();
        uploadBtn.textContent = 'Replace photo';
        removeBtn.hidden = false;
        tracker.refresh();
      } catch (err) {
        setStatus(feedback, err.message, 'error');
      }
    });
    removeBtn.addEventListener('click', () => {
      currentPhoto = '';
      paintAvatar();
      uploadBtn.textContent = 'Upload photo';
      removeBtn.hidden = true;
      tracker.refresh();
    });

    emailInput.addEventListener('input', () => {
      const next = emailInput.value.trim();
      const changed = Boolean(next && next !== (prof.email || '') && emailInput.checkValidity());
      emailCurrentPw.hidden = !changed;
      emailBtn.disabled = !changed;
      if (!changed) emailCurrentPw.value = '';
    });
    emailBtn.addEventListener('click', async () => {
      const nextEmail = emailInput.value.trim();
      if (!nextEmail || !emailInput.checkValidity()) return;
      if (!emailCurrentPw.value) {
        setStatus(emailStatus, 'Enter your current password to verify this email change.', 'error');
        emailCurrentPw.focus();
        return;
      }
      emailBtn.disabled = true; emailBtn.setAttribute('aria-busy', 'true');
      setStatus(emailStatus, 'Verifying password and sending verification email…');
      try {
        const client = await window.studentAuthClient;
        if (!client) throw new Error('Authentication client unavailable.');
        const { error: reauthErr } = await client.auth.signInWithPassword({
          email: prof.email,
          password: emailCurrentPw.value
        });
        if (reauthErr) throw new Error('Current password verification failed.');
        const { error } = await client.auth.updateUser({ email: nextEmail });
        if (error) throw error;
        Shell.api('admin/security-events', {
          method: 'POST',
          body: JSON.stringify({ eventType: 'email_change_requested', detail: 'Verification link sent to ' + nextEmail })
        }).catch(() => {});
        emailCurrentPw.value = '';
        emailCurrentPw.hidden = true;
        setStatus(emailStatus, 'Verification link sent to ' + nextEmail + '. Confirm it to complete the change.', 'success');
      } catch (err) {
        setStatus(emailStatus, err.message || 'Could not start email update.', 'error');
        emailBtn.disabled = false; emailBtn.removeAttribute('aria-busy');
      }
    });

    saveBtn.addEventListener('click', async () => {
      if (!nameInput.value.trim()) {
        setStatus(feedback, 'Enter your full name.', 'error');
        return;
      }
      saveBtn.disabled = true;
      discardBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        const updated = await Shell.api('me/account', {
          method: 'PATCH',
          body: JSON.stringify({
            name: nameInput.value.trim(),
            mobile: mobileInput.value.trim(),
            photo: currentPhoto
          })
        });
        saved = {
          name: updated.name || '',
          mobile: updated.mobile || '',
          photo: updated.photo || ''
        };
        prof.name = updated.name;
        prof.mobile = updated.mobile;
        prof.photo = updated.photo;
        currentPhoto = saved.photo;
        tracker.markClean();
        window.dispatchEvent(new CustomEvent('admin:profile-updated', { detail: updated }));
        setStatus(feedback, 'Profile saved and synced across navbar & sidebar.', 'success');
      } catch (err) {
        setStatus(feedback, err.message, 'error');
        tracker.refresh();
      }
    });

    return section;
  }

  /* 3. Account Security */
  function renderSecurity(sessionsData) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'security',
      'Account Security',
      'Change your password, configure two-factor authentication (TOTP), and manage active administrator sessions.'
    );
    saveBtn.textContent = 'Update password';

    const currentPw = document.createElement('input');
    currentPw.type = 'password';
    currentPw.autocomplete = 'current-password';
    currentPw.placeholder = 'Enter current password';
    const pw1 = document.createElement('input');
    pw1.type = 'password';
    pw1.minLength = 12;
    pw1.autocomplete = 'new-password';
    pw1.placeholder = 'Minimum 12 characters';
    const pw2 = document.createElement('input');
    pw2.type = 'password';
    pw2.minLength = 12;
    pw2.autocomplete = 'new-password';
    pw2.placeholder = 'Confirm new password';
    const pwGrid = el('div', 'form-grid');
    pwGrid.append(
      makeField('Current password', currentPw),
      makeField('New password', pw1),
      makeField('Confirm password', pw2)
    );

    const tracker = bindDirty(
      'security',
      [currentPw, pw1, pw2],
      saveBtn,
      feedback,
      // The current password may be filled automatically by the browser.
      () => ({ p1: pw1.value, p2: pw2.value }),
      discardBtn,
      () => {
        currentPw.value = '';
        pw1.value = '';
        pw2.value = '';
      }
    );
    saveBtn.addEventListener('click', async () => {
      if (!currentPw.value) {
        setStatus(feedback, 'Enter your current password to reauthenticate.', 'error');
        return;
      }
      if ([...pw1.value].length < 12 || !pw1.value.trim() || new TextEncoder().encode(pw1.value).length > 72) {
        setStatus(feedback, 'Use at least 12 characters and at most 72 bytes for your password.', 'error');
        return;
      }
      if (pw1.value !== pw2.value) {
        setStatus(feedback, 'Passwords do not match.', 'error');
        return;
      }
      saveBtn.disabled = true;
      discardBtn.disabled = true;
      setStatus(feedback, 'Verifying current password and updating…');
      try {
        const client = await window.studentAuthClient;
        if (!client) throw new Error('Authentication client unavailable.');
        const { error: reauthErr } = await client.auth.signInWithPassword({
          email: state.profile?.email || '',
          password: currentPw.value
        });
        if (reauthErr) throw new Error('Current password verification failed.');
        const { error } = await client.auth.updateUser({ password: pw1.value });
        if (error) throw error;
        Shell.api('admin/security-events', {
          method: 'POST',
          body: JSON.stringify({ eventType: 'password_changed' })
        }).catch(() => {});
        currentPw.value = pw1.value = pw2.value = '';
        tracker.markClean();
        setStatus(feedback, 'Password updated.', 'success');
      } catch (err) {
        setStatus(feedback, err.message || 'Password update failed.', 'error');
        tracker.refresh();
      }
    });

    // Two-Factor Authentication block
    const mfaBox = el('div', 'settings-subpanel');
    const mfaHead = el('div', 'settings-subhead');
    mfaHead.append(el('h3', '', 'Two-factor authentication (2FA)'), el('p', 'section-help', 'Protect admin access with an authenticator app (TOTP).'));
    const mfaBody = el('div', 'settings-mfa-body');
    const mfaStatus = el('p', 'section-help', 'Checking 2FA enrollment…');
    mfaBox.append(mfaHead, mfaBody, mfaStatus);

    async function loadMfa() {
      mfaBody.replaceChildren();
      try {
        const client = await window.studentAuthClient;
        if (!client?.auth?.mfa) {
          mfaStatus.textContent = 'MFA controls require an active Supabase session.';
          return;
        }
        const { data, error } = await client.auth.mfa.listFactors();
        if (error) throw error;
        const verified = (data?.totp || []).filter((f) => f.status === 'verified');
        if (verified.length) {
          mfaStatus.textContent = `${verified.length} authenticator factor active.`;
          for (const factor of verified) {
            const row = el('div', 'settings-session-row');
            row.append(el('span', '', factor.friendly_name || 'Authenticator app (TOTP)'));
            const rm = el('button', 'quiet-action danger', 'Disable 2FA');
            rm.type = 'button';
            rm.addEventListener('click', async () => {
              rm.disabled = true; rm.setAttribute('aria-busy', 'true');
              try {
                const { error: uErr } = await client.auth.mfa.unenroll({ factorId: factor.id });
                if (uErr) throw uErr;
                Shell.api('admin/security-events', {
                  method: 'POST',
                  body: JSON.stringify({ eventType: 'mfa_disabled' })
                }).catch(() => {});
                await loadMfa();
              } catch (e) {
                setStatus(mfaStatus, e.message || 'Could not disable 2FA.', 'error');
                rm.disabled = false; rm.removeAttribute('aria-busy');
              }
            });
            row.append(rm);
            mfaBody.append(row);
          }
        } else {
          mfaStatus.textContent = 'Two-factor authentication is not enabled yet.';
          const enrollBtn = el('button', '', 'Enable 2FA');
          enrollBtn.type = 'button';
          enrollBtn.addEventListener('click', async () => {
            enrollBtn.disabled = true; enrollBtn.setAttribute('aria-busy', 'true');
            try {
              const { data: enr, error: eErr } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'AOTMS Admin' });
              if (eErr) throw eErr;
              const verifyWrap = el('div', 'settings-mfa-enroll');
              if (enr?.totp?.qr_code) {
                const qr = document.createElement('img');
                qr.src = enr.totp.qr_code;
                qr.alt = 'Scan 2FA QR code';
                qr.width = 140;
                qr.height = 140;
                verifyWrap.append(qr);
              }
              const codeInput = document.createElement('input');
              codeInput.type = 'text';
              codeInput.inputMode = 'numeric';
              codeInput.maxLength = 6;
              codeInput.placeholder = '6-digit code';
              const confirmBtn = el('button', 'primary', 'Verify & activate');
              confirmBtn.type = 'button';
              confirmBtn.addEventListener('click', async () => {
                confirmBtn.disabled = true; confirmBtn.setAttribute('aria-busy', 'true');
                try {
                  const { error: vErr } = await client.auth.mfa.challengeAndVerify({
                    factorId: enr.id,
                    code: codeInput.value.trim()
                  });
                  if (vErr) throw vErr;
                  Shell.api('admin/security-events', {
                    method: 'POST',
                    body: JSON.stringify({ eventType: 'mfa_enabled' })
                  }).catch(() => {});
                  await loadMfa();
                } catch (err) {
                  setStatus(mfaStatus, err.message || 'Invalid verification code.', 'error');
                  confirmBtn.disabled = false; confirmBtn.removeAttribute('aria-busy');
                }
              });
              verifyWrap.append(el('small', '', 'Scan with your authenticator app, then enter the 6-digit code:'), codeInput, confirmBtn);
              mfaBody.replaceChildren(verifyWrap);
            } catch (err) {
              setStatus(mfaStatus, err.message || 'Two-factor enrollment is not enabled on this Supabase project.', 'error');
              enrollBtn.disabled = false; enrollBtn.removeAttribute('aria-busy');
            }
          });
          mfaBody.append(enrollBtn);
        }
      } catch (err) {
        mfaStatus.textContent = err.message || 'Unable to check 2FA status.';
      }
    }
    loadMfa();

    // Active Sessions block
    const sessBox = el('div', 'settings-subpanel');
    const sessHead = el('div', 'settings-subhead');
    const signOutOthersBtn = el('button', 'quiet-action danger', 'Sign out from other devices');
    signOutOthersBtn.type = 'button';
    sessHead.append(el('h3', '', 'Active sessions'), signOutOthersBtn);
    const sessList = el('div', 'settings-sessions-list');
    const sessMsg = el('p', 'section-help');

    function paintSessions(list) {
      sessList.replaceChildren();
      if (!list || !list.length) {
        sessList.append(el('p', 'section-help', 'No active session records found.'));
        signOutOthersBtn.disabled = true;
        return;
      }
      signOutOthersBtn.disabled = list.length <= 1;
      for (const s of list) {
        const row = el('div', 'settings-session-row');
        const info = el('div');
        const title = el('strong', '', s.userAgent ? s.userAgent.slice(0, 72) : 'Browser session');
        const sub = el('small', '', `${s.ip || 'IP hidden'} · Last active ${Shell.formatRelative(s.lastActiveAt || s.createdAt)}`);
        info.append(title, sub);
        const badge = el('span', 'settings-pill' + (s.isCurrent ? ' is-ok' : ''), s.isCurrent ? 'Current session' : 'Active');
        row.append(info, badge);
        sessList.append(row);
      }
    }

    paintSessions(sessionsData?.sessions || []);
    signOutOthersBtn.addEventListener('click', async () => {
      signOutOthersBtn.disabled = true; signOutOthersBtn.setAttribute('aria-busy', 'true');
      setStatus(sessMsg, 'Signing out other sessions…');
      try {
        const client = await window.studentAuthClient;
        if (client?.auth?.signOut) {
          await client.auth.signOut({ scope: 'others' }).catch(() => {});
        }
        const res = await Shell.api('admin/settings/security/sign-out-others', { method: 'POST' });
        const fresh = await Shell.api('admin/settings/security/sessions');
        paintSessions(fresh.sessions || []);
        setStatus(sessMsg, `Signed out ${res.signedOutCount || 0} other session(s).`, 'success');
      } catch (err) {
        setStatus(sessMsg, err.message, 'error');
        signOutOthersBtn.disabled = false; signOutOthersBtn.removeAttribute('aria-busy');
      }
    });

    sessBox.append(sessHead, sessList, sessMsg);
    body.append(pwGrid, mfaBox, sessBox);
    return section;
  }

  /* 4. Payments */
  function renderPayments(data) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'payments',
      'Payments',
      'Manage Razorpay payment mode, gateway connection testing, and unpaid order expiration for INR course checkout.'
    );
    const p = data.payments || {};
    let saved = {
      mode: p.mode || (p.providers && p.providers.INR && p.providers.INR.mode) || 'test',
      orderExpiryMinutes: Number(p.orderExpiryMinutes ?? data.learning?.orderExpiryMinutes ?? 30)
    };

    const modeSel = document.createElement('select');
    modeSel.append(
      new Option('Test mode (simulated / test keys)', 'test', false, saved.mode === 'test'),
      new Option('Live mode (Razorpay live keys)', 'live', false, saved.mode === 'live')
    );

    const expiryMin = document.createElement('input');
    expiryMin.type = 'number';
    expiryMin.min = 5;
    expiryMin.max = 10080;
    expiryMin.value = String(saved.orderExpiryMinutes);

    const statusBar = el('div', 'settings-status-row');
    const gatewayPill = el('span', 'settings-pill ' + (p.gatewayStatus === 'Connected' ? 'is-ok' : 'is-warn'), p.gatewayStatus || 'Not connected');
    const gatewayDesc = el('small', '', p.gatewayDescription || '');
    const testGatewayBtn = el('button', '', 'Test connection');
    testGatewayBtn.type = 'button';
    testGatewayBtn.addEventListener('click', async () => {
      testGatewayBtn.disabled = true; testGatewayBtn.setAttribute('aria-busy', 'true');
      
      try {
        const res = await Shell.api('admin/settings/integrations/payment_gateway/test', { method: 'POST' });
        gatewayPill.className = 'settings-pill ' + (res.status === 'Connected' ? 'is-ok' : 'is-warn');
        gatewayPill.textContent = res.status;
        gatewayDesc.textContent = res.description || '';
      } catch (err) {
        gatewayPill.className = 'settings-pill is-warn';
        gatewayPill.textContent = 'Error';
        gatewayDesc.textContent = err.message;
      } finally {
        testGatewayBtn.disabled = false; testGatewayBtn.removeAttribute('aria-busy');
        testGatewayBtn.textContent = 'Test connection';
      }
    });
    const statusLeft = el('div');
    statusLeft.append(el('span', 'settings-field-label', 'Razorpay gateway (INR) '), gatewayPill, gatewayDesc);
    statusBar.append(statusLeft, testGatewayBtn);

    const grid = el('div', 'form-grid');
    grid.append(
      makeField('Payment mode', modeSel, 'Live mode requires valid Razorpay live keys on the server.'),
      makeField('Unpaid order expiration (minutes)', expiryMin, 'Pending checkout orders expire after this window (5–10,080 min).')
    );
    body.append(statusBar, grid);

    const tracker = bindDirty(
      'payments',
      [modeSel, expiryMin],
      saveBtn,
      feedback,
      () => ({ mode: modeSel.value, exp: Number(expiryMin.value) }),
      discardBtn,
      () => {
        modeSel.value = saved.mode;
        expiryMin.value = String(saved.orderExpiryMinutes);
      }
    );

    saveBtn.addEventListener('click', async () => {
      const exp = Number(expiryMin.value);
      if (!Number.isFinite(exp) || exp < 5 || exp > 10080) {
        setStatus(feedback, 'Unpaid order expiration must be between 5 and 10,080 minutes.', 'error');
        return;
      }
      saveBtn.disabled = true;
      discardBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        const res = await Shell.api('admin/settings/payments', {
          method: 'PUT',
          body: JSON.stringify({
            mode: modeSel.value,
            orderExpiryMinutes: exp
          })
        });
        saved = { mode: res.mode || modeSel.value, orderExpiryMinutes: Number(res.orderExpiryMinutes ?? exp) };
        modeSel.value = saved.mode;
        expiryMin.value = String(saved.orderExpiryMinutes);
        gatewayPill.className = 'settings-pill ' + (res.gatewayStatus === 'Connected' ? 'is-ok' : 'is-warn');
        gatewayPill.textContent = res.gatewayStatus || 'Not connected';
        gatewayDesc.textContent = res.gatewayDescription || '';
        tracker.markClean();
        setStatus(feedback, `Payment settings saved (${res.gatewayStatus || saved.mode}).`, 'success');
      } catch (err) {
        setStatus(feedback, err.message, 'error');
        tracker.refresh();
      }
    });
    return section;
  }

  /* 5. Tax Settings */
  function renderTax(data) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'tax',
      'Tax Settings',
      'Configure tax collection, inclusive vs. exclusive pricing, and country-specific tax rules.'
    );
    const t = data.tax || { enabled: false, pricingMode: 'inclusive', rules: [] };
    let saved = structuredClone({
      enabled: Boolean(t.enabled),
      pricingMode: t.pricingMode === 'exclusive' ? 'exclusive' : 'inclusive',
      rules: t.rules || []
    });
    let rules = structuredClone(saved.rules);

    const enabledToggle = makeToggle('Enable tax collection', 'Apply tax rules to course checkout, invoices, and credit notes.', saved.enabled);
    const modeSel = document.createElement('select');
    modeSel.append(
      new Option('Tax-inclusive pricing (price includes tax)', 'inclusive', false, saved.pricingMode !== 'exclusive'),
      new Option('Tax-exclusive pricing (tax added at checkout)', 'exclusive', false, saved.pricingMode === 'exclusive')
    );

    const rulesHeader = el('div', 'settings-subhead');
    const addRuleBtn = el('button', '', '+ Add tax rule');
    addRuleBtn.type = 'button';
    rulesHeader.append(el('h3', '', 'Country-specific tax rules'), addRuleBtn);
    const rulesList = el('div', 'settings-rules-list');

    const tracker = bindDirty(
      'tax',
      [enabledToggle.input, modeSel],
      saveBtn,
      feedback,
      () => ({
        enabled: enabledToggle.input.checked,
        pricingMode: modeSel.value,
        rules
      }),
      discardBtn,
      () => {
        enabledToggle.input.checked = saved.enabled;
        modeSel.value = saved.pricingMode;
        rules = structuredClone(saved.rules);
        paintRules();
      }
    );

    function paintRules() {
      rulesList.replaceChildren();
      if (!rules.length) {
        rulesList.append(el('p', 'section-help', 'No country tax rules added yet.'));
        return;
      }
      rules.forEach((rule, idx) => {
        const row = el('div', 'settings-rule-row');
        const info = el('div');
        info.append(
          el('strong', '', `${rule.country} (${rule.countryCode}) · ${rule.label} ${rule.ratePercent}%`),
          el('small', '', rule.enabled ? 'Active' : 'Disabled')
        );
        const acts = el('div', 'row-actions');
        const toggleBtn = el('button', '', rule.enabled ? 'Disable' : 'Enable');
        toggleBtn.type = 'button';
        toggleBtn.addEventListener('click', () => {
          rules[idx] = { ...rules[idx], enabled: !rules[idx].enabled };
          paintRules();
          tracker.refresh();
        });
        const editBtn = el('button', '', 'Edit');
        editBtn.type = 'button';
        editBtn.addEventListener('click', () => openTaxModal(idx));
        const delBtn = el('button', 'quiet-action danger', 'Remove');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          rules.splice(idx, 1);
          paintRules();
          tracker.refresh();
        });
        acts.append(toggleBtn, editBtn, delBtn);
        row.append(info, acts);
        rulesList.append(row);
      });
    }

    function openTaxModal(idx = -1) {
      state.taxEditIndex = idx;
      state.taxOnUpdate = (nextRule) => {
        if (idx >= 0) rules[idx] = nextRule;
        else rules.push(nextRule);
        paintRules();
        tracker.refresh();
      };
      const existing = idx >= 0 ? rules[idx] : null;
      document.getElementById('taxRuleDialogTitle').textContent = existing ? 'Edit tax rule' : 'Add tax rule';
      taxForm.elements.country.value = existing?.country || '';
      taxForm.elements.countryCode.value = existing?.countryCode || '';
      taxForm.elements.label.value = existing?.label || '';
      taxForm.elements.ratePercent.value = existing != null ? String(existing.ratePercent) : '';
      taxForm.elements.enabled.checked = existing ? Boolean(existing.enabled) : true;
      setStatus(taxError, '');
      taxDialog.showModal();
    }

    addRuleBtn.addEventListener('click', () => openTaxModal(-1));
    paintRules();
    body.append(enabledToggle.label, makeField('Tax pricing mode', modeSel), rulesHeader, rulesList);

    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        const res = await Shell.api('admin/settings/tax', {
          method: 'PUT',
          body: JSON.stringify({
            enabled: enabledToggle.input.checked,
            pricingMode: modeSel.value,
            rules
          })
        });
        saved = structuredClone({
          enabled: Boolean(res.enabled),
          pricingMode: res.pricingMode === 'exclusive' ? 'exclusive' : 'inclusive',
          rules: res.rules || []
        });
        rules = structuredClone(saved.rules);
        paintRules();
        tracker.markClean();
        setStatus(feedback, 'Tax settings saved.', 'success');
      } catch (err) {
        setStatus(feedback, err.message, 'error');
        tracker.refresh();
      }
    });
    return section;
  }

  taxCancel.addEventListener('click', () => taxDialog.close());
  taxForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const country = taxForm.elements.country.value.trim();
    const countryCode = taxForm.elements.countryCode.value.trim().toUpperCase();
    const label = taxForm.elements.label.value.trim();
    const ratePercent = Number(taxForm.elements.ratePercent.value);
    if (!country || !/^[A-Z]{2,4}$/.test(countryCode) || !label || !Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100) {
      setStatus(taxError, 'Enter valid country, 2–4 letter code, label, and 0–100% rate.', 'error');
      return;
    }
    const existingId = state.taxEditIndex >= 0 ? `rule_${countryCode.toLowerCase()}` : `rule_${countryCode.toLowerCase()}_${Date.now()}`;
    state.taxOnUpdate?.({
      id: existingId,
      country,
      countryCode,
      label,
      ratePercent,
      enabled: taxForm.elements.enabled.checked
    });
    taxDialog.close();
  });

  /* 6. Billing Details */
  function renderSeller(data) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'seller',
      'Billing Details',
      'Company legal details printed on newly generated invoices and credit notes.'
    );
    const s = data.seller || {};
    let saved = {
      legalName: s.legalName || 'AOTMS',
      gstin: s.gstin || '',
      billingEmail: s.billingEmail || '',
      address: s.address || ''
    };
    const legal = document.createElement('input');
    legal.type = 'text';
    legal.required = true;
    legal.maxLength = 120;
    legal.value = saved.legalName;
    const gstin = document.createElement('input');
    gstin.type = 'text';
    gstin.maxLength = 32;
    gstin.placeholder = 'Optional (e.g. 29ABCDE1234F1Z5)';
    gstin.value = saved.gstin;
    const billingEmail = document.createElement('input');
    billingEmail.type = 'email';
    billingEmail.value = saved.billingEmail;
    const address = document.createElement('textarea');
    address.rows = 3;
    address.maxLength = 400;
    address.placeholder = 'Registered business address';
    address.value = saved.address;

    const grid = el('div', 'form-grid');
    grid.append(
      makeField('Company legal name', legal),
      makeField('GSTIN / Tax ID', gstin),
      makeField('Billing email', billingEmail)
    );
    body.append(grid, makeField('Registered business address', address));

    const tracker = bindDirty(
      'seller',
      [legal, gstin, billingEmail, address],
      saveBtn,
      feedback,
      () => ({
        legalName: legal.value.trim(),
        gstin: gstin.value.trim(),
        billingEmail: billingEmail.value.trim(),
        address: address.value.trim()
      }),
      discardBtn,
      () => {
        legal.value = saved.legalName;
        gstin.value = saved.gstin;
        billingEmail.value = saved.billingEmail;
        address.value = saved.address;
      }
    );

    saveBtn.addEventListener('click', async () => {
      if (!legal.value.trim()) {
        setStatus(feedback, 'Enter a company legal name.', 'error');
        return;
      }
      if (billingEmail.value.trim() && !billingEmail.checkValidity()) {
        setStatus(feedback, 'Enter a valid billing email.', 'error');
        return;
      }
      saveBtn.disabled = true;
      discardBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        const res = await Shell.api('admin/settings/seller', {
          method: 'PUT',
          body: JSON.stringify({
            legalName: legal.value.trim(),
            gstin: gstin.value.trim(),
            billingEmail: billingEmail.value.trim(),
            address: address.value.trim()
          })
        });
        saved = {
          legalName: res.legalName,
          gstin: res.gstin || '',
          billingEmail: res.billingEmail || '',
          address: res.address || ''
        };
        legal.value = saved.legalName;
        gstin.value = saved.gstin;
        billingEmail.value = saved.billingEmail;
        address.value = saved.address;
        tracker.markClean();
        setStatus(feedback, 'Billing details saved.', 'success');
      } catch (err) {
        setStatus(feedback, err.message, 'error');
        tracker.refresh();
      }
    });
    return section;
  }

  /* 7. Learning Settings */
  function renderLearning(data) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'learning',
      'Learning Settings',
      'Control minimum video watch percentage and course review eligibility.'
    );
    const l = data.learning || {};
    let saved = {
      v: Number(l.videoCompletionPercent ?? 90),
      r: Number(l.minReviewProgressPercent ?? 20)
    };
    const videoPct = document.createElement('input');
    videoPct.type = 'number';
    videoPct.min = 50;
    videoPct.max = 100;
    videoPct.value = String(saved.v);
    const reviewPct = document.createElement('input');
    reviewPct.type = 'number';
    reviewPct.min = 0;
    reviewPct.max = 100;
    reviewPct.value = String(saved.r);

    const grid = el('div', 'form-grid');
    grid.append(
      makeField('Minimum video watch percentage (%)', videoPct, 'Minimum watch threshold (50–100%) required for video lesson completion.'),
      makeField('Minimum progress to submit review (%)', reviewPct, 'Enforced when learners submit course reviews (0–100%).')
    );
    body.append(grid);

    const tracker = bindDirty(
      'learning',
      [videoPct, reviewPct],
      saveBtn,
      feedback,
      () => ({ v: Number(videoPct.value), r: Number(reviewPct.value) }),
      discardBtn,
      () => {
        videoPct.value = String(saved.v);
        reviewPct.value = String(saved.r);
      }
    );

    saveBtn.addEventListener('click', async () => {
      const v = Number(videoPct.value);
      const r = Number(reviewPct.value);
      if (v < 50 || v > 100 || r < 0 || r > 100) {
        setStatus(feedback, 'Check numeric bounds: Video 50–100%, Review 0–100%.', 'error');
        return;
      }
      saveBtn.disabled = true;
      discardBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        const res = await Shell.api('admin/settings/learning', {
          method: 'PUT',
          body: JSON.stringify({
            videoCompletionPercent: v,
            minReviewProgressPercent: r
          })
        });
        saved = { v: Number(res.videoCompletionPercent ?? v), r: Number(res.minReviewProgressPercent ?? r) };
        videoPct.value = String(saved.v);
        reviewPct.value = String(saved.r);
        tracker.markClean();
        setStatus(feedback, 'Learning settings saved.', 'success');
      } catch (err) {
        setStatus(feedback, err.message, 'error');
        tracker.refresh();
      }
    });
    return section;
  }

  /* 8. Certificate Settings */
  function renderCertificates(data) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'certificates',
      'Certificate Settings',
      'Set default signatory details, signature image, footer text, and default template for newly issued certificates.'
    );
    const c = data.certificates || {};
    let saved = {
      n: c.signatoryName || 'Academic Director',
      d: c.signatoryDesignation || 'AOTMS',
      t: c.defaultTemplate || 'classic-navy',
      f: c.footerText || '',
      s: c.signatureImage || null
    };
    let sigImage = saved.s;

    const sigName = document.createElement('input');
    sigName.type = 'text';
    sigName.maxLength = 80;
    sigName.required = true;
    sigName.value = saved.n;

    const sigDesig = document.createElement('input');
    sigDesig.type = 'text';
    sigDesig.maxLength = 80;
    sigDesig.required = true;
    sigDesig.value = saved.d;

    const tplSel = document.createElement('select');
    tplSel.append(
      new Option('Classic Navy', 'classic-navy', false, saved.t === 'classic-navy'),
      new Option('Modern Slate', 'modern-slate', false, saved.t === 'modern-slate'),
      new Option('Gold Crest', 'gold-crest', false, saved.t === 'gold-crest')
    );

    const footerInput = document.createElement('input');
    footerInput.type = 'text';
    footerInput.maxLength = 240;
    footerInput.value = saved.f;

    const sigFile = document.createElement('input');
    sigFile.type = 'file';
    sigFile.accept = 'image/png,image/jpeg,image/webp';
    sigFile.hidden = true;
    const uploadSigBtn = el('button', '', sigImage ? 'Replace signature' : 'Upload signature');
    uploadSigBtn.type = 'button';
    const clearSigBtn = el('button', 'quiet-action', 'Remove');
    clearSigBtn.type = 'button';
    clearSigBtn.hidden = !sigImage;
    const sigControls = el('div', 'settings-inline-actions');
    sigControls.append(uploadSigBtn, clearSigBtn, sigFile);

    // Live Certificate Preview
    const preview = el('div', 'settings-cert-preview');
    const previewSignImg = document.createElement('img');
    previewSignImg.alt = 'Signatory signature';
    previewSignImg.className = 'cert-preview-sig';
    const previewSignName = el('strong');
    const previewSignDesig = el('small');
    const previewFooter = el('p', 'cert-preview-footer');
    const sigBlock = el('div', 'cert-preview-sigblock');
    sigBlock.append(previewSignImg, previewSignName, previewSignDesig);
    preview.append(
      el('small', 'cert-preview-brand', 'AOTMS · CERTIFICATE PREVIEW'),
      el('h3', '', 'Certificate of Completion'),
      el('p', '', 'Presented to Priya Sharma for completing Python Essentials'),
      sigBlock,
      previewFooter
    );

    function refreshPreview() {
      preview.dataset.template = tplSel.value;
      previewSignName.textContent = sigName.value.trim() || 'Academic Director';
      previewSignDesig.textContent = sigDesig.value.trim() || 'AOTMS';
      previewFooter.textContent = footerInput.value.trim() || 'Verify online using Certificate ID.';
      previewSignImg.hidden = !sigImage;
      if (sigImage) previewSignImg.src = sigImage;
    }

    const grid = el('div', 'form-grid');
    grid.append(
      makeField('Default signatory name', sigName),
      makeField('Signatory designation', sigDesig),
      makeField('Default certificate template', tplSel),
      makeField('Signature image (PNG/WebP)', sigControls)
    );
    body.append(grid, makeField('Certificate footer text', footerInput), preview);
    refreshPreview();

    const tracker = bindDirty(
      'certificates',
      [sigName, sigDesig, tplSel, footerInput],
      saveBtn,
      feedback,
      () => ({
        n: sigName.value.trim(), d: sigDesig.value.trim(), t: tplSel.value, f: footerInput.value.trim(), s: sigImage || ''
      }),
      discardBtn,
      () => {
        sigName.value = saved.n;
        sigDesig.value = saved.d;
        tplSel.value = saved.t;
        footerInput.value = saved.f;
        sigImage = saved.s;
        uploadSigBtn.textContent = sigImage ? 'Replace signature' : 'Upload signature';
        clearSigBtn.hidden = !sigImage;
        refreshPreview();
      }
    );

    for (const inp of [sigName, sigDesig, tplSel, footerInput]) {
      inp.addEventListener('input', refreshPreview);
      inp.addEventListener('change', refreshPreview);
    }

    uploadSigBtn.addEventListener('click', () => sigFile.click());
    sigFile.addEventListener('change', async () => {
      const file = sigFile.files?.[0];
      sigFile.value = '';
      if (!file) return;
      try {
        sigImage = await readImageFile(file, 512 * 1024);
        uploadSigBtn.textContent = 'Replace signature';
        clearSigBtn.hidden = false;
        refreshPreview();
        tracker.refresh();
      } catch (err) {
        setStatus(feedback, err.message, 'error');
      }
    });
    clearSigBtn.addEventListener('click', () => {
      sigImage = null;
      uploadSigBtn.textContent = 'Upload signature';
      clearSigBtn.hidden = true;
      refreshPreview();
      tracker.refresh();
    });

    saveBtn.addEventListener('click', async () => {
      if (!sigName.value.trim() || !sigDesig.value.trim()) {
        setStatus(feedback, 'Enter signatory name and designation.', 'error');
        return;
      }
      saveBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        await Shell.api('admin/settings/certificates', {
          method: 'PUT',
          body: JSON.stringify({
            signatoryName: sigName.value.trim(),
            signatoryDesignation: sigDesig.value.trim(),
            signatureImage: sigImage,
            footerText: footerInput.value.trim(),
            defaultTemplate: tplSel.value
          })
        });
        saved = {
          n: sigName.value.trim(),
          d: sigDesig.value.trim(),
          t: tplSel.value,
          f: footerInput.value.trim(),
          s: sigImage
        };
        tracker.markClean();
        setStatus(feedback, 'Certificate defaults saved.', 'success');
      } catch (err) {
        setStatus(feedback, err.message, 'error');
        tracker.refresh();
      }
    });
    return section;
  }

  /* 9. Analytics Settings */
  function renderAnalytics(data) {
    const { section, body, feedback, discardBtn, saveBtn } = makeCard(
      'analytics',
      'Analytics Settings',
      'Set the reporting time zone and default date range applied across Admin Dashboard metrics.'
    );
    const a = data.analytics || {};
    let saved = {
      tz: a.timezone || 'Asia/Kolkata',
      r: a.defaultRange || '30d'
    };
    const tzSel = document.createElement('select');
    const tzList = TIMEZONES.includes(saved.tz) ? TIMEZONES : [saved.tz, ...TIMEZONES].filter(Boolean);
    for (const tz of tzList) {
      tzSel.append(new Option(tz, tz, false, tz === saved.tz));
    }
    const rangeSel = document.createElement('select');
    rangeSel.append(
      new Option('Today', 'today', false, saved.r === 'today'),
      new Option('Last 7 days', '7d', false, saved.r === '7d'),
      new Option('Last 30 days', '30d', false, saved.r === '30d')
    );

    const grid = el('div', 'form-grid');
    grid.append(
      makeField('Reporting time zone', tzSel, 'Used by dashboard date presets and daily/hourly boundaries.'),
      makeField('Default dashboard date range', rangeSel)
    );
    body.append(grid);

    const tracker = bindDirty(
      'analytics',
      [tzSel, rangeSel],
      saveBtn,
      feedback,
      () => ({ tz: tzSel.value, r: rangeSel.value }),
      discardBtn,
      () => {
        tzSel.value = saved.tz;
        rangeSel.value = saved.r;
      }
    );

    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      discardBtn.disabled = true;
      setStatus(feedback, 'Saving…');
      try {
        const res = await Shell.api('admin/settings/analytics', {
          method: 'PUT',
          body: JSON.stringify({ timezone: tzSel.value, defaultRange: rangeSel.value })
        });
        saved = { tz: res.timezone || tzSel.value, r: res.defaultRange || rangeSel.value };
        tzSel.value = saved.tz;
        rangeSel.value = saved.r;
        tracker.markClean();
        setStatus(feedback, 'Analytics settings saved.', 'success');
      } catch (err) {
        setStatus(feedback, err.message, 'error');
        tracker.refresh();
      }
    });
    return section;
  }

  /* 10. Integrations */
  function renderIntegrations(items) {
    const section = el('section', 'settings-card');
    section.dataset.section = 'integrations';
    section.hidden = activeSection !== 'integrations';
    const head = el('div', 'settings-card-head');
    head.append(
      el('h2', '', 'Integrations'),
      el('p', 'section-help', 'Live status of connected platform services. Server keys and credentials are never exposed.')
    );
    const list = el('div', 'settings-integrations-list');

    function statusClass(status) {
      const s = String(status || '').toLowerCase();
      if (s.includes('connect') || s.includes('configur') || s.includes('local') || s.includes('auth')) return 'is-ok';
      if (s.includes('test') || s.includes('degraded')) return 'is-warn';
      return 'is-muted';
    }

    function paintItem(item) {
      const row = el('div', 'settings-integration-row');
      const info = el('div');
      info.append(el('strong', '', item.name), el('small', '', item.description || ''));
      const right = el('div', 'settings-inline-actions');
      const badge = el('span', 'settings-pill ' + statusClass(item.status), item.status);
      right.append(badge);
      if (item.testable) {
        const testBtn = el('button', '', 'Test connection');
        testBtn.type = 'button';
        testBtn.addEventListener('click', async () => {
          testBtn.disabled = true; testBtn.setAttribute('aria-busy', 'true');
          
          try {
            const res = await Shell.api('admin/settings/integrations/' + encodeURIComponent(item.key) + '/test', { method: 'POST' });
            badge.className = 'settings-pill ' + statusClass(res.status);
            badge.textContent = res.status;
            info.querySelector('small').textContent = res.description || '';
          } catch (err) {
            badge.className = 'settings-pill is-warn';
            badge.textContent = 'Error';
            info.querySelector('small').textContent = err.message;
          } finally {
            testBtn.disabled = false; testBtn.removeAttribute('aria-busy');
            testBtn.textContent = 'Test connection';
          }
        });
        right.append(testBtn);
      }
      row.append(info, right);
      return row;
    }

    if (!items || !items.length) {
      list.append(el('p', 'section-help', 'Integration status unavailable.'));
    } else {
      for (const item of items) list.append(paintItem(item));
    }

    section.append(head, list);
    mounted.set('integrations', section);
    return section;
  }

  // FIX: USER-ROLES — the server decides who can see and use this section.
  function renderUserRoles() {
    const section = el('section', 'settings-card role-management');
    section.dataset.section = 'roles';
    section.hidden = activeSection !== 'roles';
    const head = el('div', 'settings-card-head');
    head.append(el('h2', '', 'User roles'), el('p', 'section-help',
      'New accounts start as students. The owner can grant or remove administrator access.'));
    const search = document.createElement('input');
    search.type = 'search'; search.placeholder = 'Search by name or email';
    search.setAttribute('aria-label', 'Search users');
    const filter = document.createElement('select');
    filter.setAttribute('aria-label', 'Filter by role');
    for (const [value, label] of [['all','All roles'],['owner','Owner'],['admin','Administrators'],['student','Students']]) {
      const opt = el('option', '', label); opt.value = value; filter.append(opt);
    }
    const controls = el('div', 'role-controls'); controls.append(search, filter);
    const list = el('div', 'role-list');
    const status = el('p', 'settings-feedback'); status.setAttribute('role', 'status');
    const pager = el('div', 'role-pager'); pager.hidden = true;
    const prev = el('button', 'quiet-action', 'Previous'); prev.type = 'button';
    const next = el('button', 'quiet-action', 'Next'); next.type = 'button';
    const pageLabel = el('span', 'section-help'); pager.append(prev, pageLabel, next);
    const dialog = document.createElement('dialog'); dialog.className = 'role-confirm';
    const title = el('h2', '', 'Confirm role change');
    const description = el('p', 'section-help');
    const actions = el('div', 'role-dialog-actions');
    const cancel = el('button', 'quiet-action', 'Cancel'); cancel.type = 'button';
    const confirm = el('button', 'primary', 'Confirm'); confirm.type = 'button';
    actions.append(cancel, confirm); dialog.append(title, description, actions);
    section.append(head, controls, status, list, pager, dialog);
    const roleLabels = {owner:'Owner', admin:'Administrators', student:'Students'};
    function protectedLabel() {
      const label = el('span', 'role-protected');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M7 10V7a5 5 0 0 1 10 0v3M6 10h12v10H6z');
      svg.append(path); label.append(svg, document.createTextNode('Protected'));
      return label;
    }
    let page = 1, total = 0, generation = 0, timer, feedbackTimer, pending = null;
    async function load() {
      const request = ++generation;
      clearTimeout(feedbackTimer);
      status.removeAttribute('data-state');
      status.textContent = 'Loading users…';
      prev.disabled = next.disabled = true;
      try {
        const params = new URLSearchParams({q:search.value.trim(), role:filter.value, page:String(page)});
        const data = await Shell.api('admin/user-roles?' + params);
        if (request !== generation) return;
        total = data.total; list.replaceChildren();
        let group = null, groupRole = '';
        for (const user of data.users) {
          if (groupRole !== user.role) {
            groupRole = user.role;
            group = el('div', 'role-group'); group.dataset.role = user.role;
            group.append(el('h3', 'role-group-title', roleLabels[user.role]));
            list.append(group);
          }
          const row = el('div', 'role-row');
          row.dataset.role = user.role;
          const words = (user.name || user.email || 'User').trim().split(/\s+/).filter(Boolean);
          const initials = (words.length > 1 ? [words[0], words[words.length - 1]] : words)
            .map(word => Array.from(word)[0] || '').join('').toUpperCase();
          const avatar = el('span', 'role-avatar', initials); avatar.setAttribute('aria-hidden', 'true');
          const identity = el('div', 'role-identity');
          identity.append(el('strong', '', user.name || 'User'), el('small', '', user.email));
          if (!user.active) identity.append(el('small', 'role-inactive', 'Inactive or unverified'));
          const end = el('div', 'role-row-end');
          const badge = el('span', 'role-badge', user.role[0].toUpperCase() + user.role.slice(1));
          end.append(badge);
          row.append(avatar, identity, end);
          if (user.role === 'owner') end.append(protectedLabel());
          else {
            const button = el('button', 'quiet-action role-action', user.role === 'admin' ? 'Remove admin' : 'Make admin');
            button.type = 'button'; button.disabled = user.role === 'student' && !user.active;
            button.setAttribute('aria-label', `${button.textContent} for ${user.name || user.email}`);
            button.addEventListener('click', () => {
              pending = {user, role:user.role === 'admin' ? 'student' : 'admin'};
              description.textContent = `Change ${user.email} to ${pending.role}? This changes their access immediately.`;
              dialog.showModal(); cancel.focus();
            });
            end.append(button);
          }
          group.append(row);
        }
        status.textContent = total ? '' : 'No matching users.';
        pageLabel.textContent = `Page ${page} of ${Math.max(1, Math.ceil(total / data.pageSize))}`;
        pager.hidden = total <= data.pageSize;
        prev.disabled = page <= 1; next.disabled = page * data.pageSize >= total;
        return true;
      } catch (error) {
        if (request === generation) { list.replaceChildren(); status.textContent = error.message || 'Could not load users.'; }
      }
      return false;
    }
    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', async () => {
      if (!pending) return;
      confirm.disabled = true;
      try {
        await Shell.api('admin/user-roles/' + encodeURIComponent(pending.user.id), {
          method:'PATCH', body:JSON.stringify({role:pending.role})
        });
        dialog.close(); pending = null;
        if (await load()) {
          status.textContent = 'Role updated.';
          status.dataset.state = 'success';
          feedbackTimer = setTimeout(() => { status.textContent = ''; status.removeAttribute('data-state'); }, 5000);
        }
      } catch (error) { dialog.close(); status.textContent = error.message || 'Could not update role.'; }
      finally { confirm.disabled = false; }
    });
    search.addEventListener('input', () => { clearTimeout(timer); page = 1; timer = setTimeout(load, 250); });
    filter.addEventListener('change', () => { page = 1; load(); });
    prev.addEventListener('click', () => { if (page > 1) { page--; load(); } });
    next.addEventListener('click', () => { if (page * 30 < total) { page++; load(); } });
    mounted.set('roles', section);
    load();
    return section;
  }

  async function bootstrap() {
    const [settingsRes, profileRes, sessionsRes, integrationsRes, rolesAccess] = await Promise.allSettled([
      Shell.api('admin/settings'),
      Shell.api('me/account'),
      Shell.api('admin/settings/security/sessions'),
      Shell.api('admin/settings/integrations'),
      Shell.api('admin/user-roles/access')
    ]);

    skeleton.hidden = true;

    if (settingsRes.status === 'rejected') {
      const errCard = el('section', 'settings-card');
      const errMsg = el('p', 'settings-feedback', settingsRes.reason?.message || 'Unable to load settings.');
      errMsg.dataset.state = 'error';
      const retryBtn = el('button', 'primary', 'Retry');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => {
        errCard.remove();
        skeleton.hidden = false;
        bootstrap();
      });
      errCard.append(el('h2', '', 'Settings unavailable'), errMsg, retryBtn);
      panelsHost.append(errCard);
      return;
    }

    const settingsData = settingsRes.value;
    const profileData = profileRes.status === 'fulfilled' ? profileRes.value : { name: 'Administrator', email: '', mobile: '', photo: '' };
    const sessionsData = sessionsRes.status === 'fulfilled' ? sessionsRes.value : { sessions: [] };
    const integrationsData = integrationsRes.status === 'fulfilled' ? integrationsRes.value : [];

    state.settings = settingsData;
    state.profile = profileData;
    state.sessions = sessionsData;
    state.integrations = integrationsData;

    panelsHost.append(
      renderGeneral(settingsData),
      renderLanding(settingsData),
      renderProfile(profileData),
      renderSecurity(sessionsData),
      renderPayments(settingsData),
      renderTax(settingsData),
      renderSeller(settingsData),
      renderLearning(settingsData),
      renderCertificates(settingsData),
      renderAnalytics(settingsData),
      renderIntegrations(integrationsData)
    );

    if (rolesAccess.status === 'fulfilled' && rolesAccess.value.canManage) {
      document.getElementById('userRolesTab').hidden = false;
      panelsHost.append(renderUserRoles());
    } else if (activeSection === 'roles') activeSection = 'general';

    selectSection(activeSection, false);
  }

  bootstrap().catch((err) => {
    skeleton.hidden = true;
    panelsHost.append(el('p', 'settings-feedback', err.message || 'Could not load settings.'));
  });
})();
