const settingsStorageKey = 'aotmsDemoSettings';
const byId = (id) => document.getElementById(id);
let savedSettings = {};
let demoPassword = 'DemoPass123!';
try {
  savedSettings = JSON.parse(sessionStorage.getItem(settingsStorageKey)) || {};
  byId('fullName').value = savedSettings.name || sessionStorage.getItem('aotmsStudentName') || 'Student';
} catch {
  // Settings can still be edited when browser storage is unavailable.
}
byId('emailAddress').value = savedSettings.email || 'student@example.com';
byId('mobileNumber').value = savedSettings.mobile || '';

function feedback(id, message, state = 'success') {
  const element = byId(id);
  element.dataset.state = state;
  element.textContent = message;
}

function saveSettings(changes, feedbackId, message) {
  const next = { ...savedSettings, ...changes };
  try {
    sessionStorage.setItem(settingsStorageKey, JSON.stringify(next));
  } catch {
    feedback(feedbackId, 'Could not save changes. Browser storage may be unavailable or full.', 'error');
    return false;
  }
  savedSettings = next;
  feedback(feedbackId, message);
  return true;
}

function setFieldError(input, message) {
  input.setAttribute('aria-invalid', 'true');
  input.focus();
  return message;
}

for (const field of document.querySelectorAll('.settings-content input, .settings-dialog input')) {
  field.addEventListener('input', () => field.removeAttribute('aria-invalid'));
  field.addEventListener('invalid', () => field.setAttribute('aria-invalid', 'true'));
}

const initial = byId('photoInitial');
function updateInitial() {
  const name = byId('fullName').value.trim() || 'Student';
  initial.textContent = name.charAt(0).toUpperCase();
}
updateInitial();

const personalForm = byId('personalForm');
const savePersonal = personalForm.querySelector('button[type="submit"]');
const personalFields = [...personalForm.querySelectorAll('input')];
let savedPersonalValues = personalFields.map((field) => field.value.trim());

function personalHasChanges() {
  return personalFields.some((field, index) => field.value.trim() !== savedPersonalValues[index]);
}

function updatePersonalSave() {
  savePersonal.disabled = !personalHasChanges();
}

personalForm.addEventListener('input', updatePersonalSave);
personalForm.addEventListener('change', updatePersonalSave);
updatePersonalSave();

personalForm.addEventListener('submit', (event) => {
  event.preventDefault();
  updatePersonalSave();
  if (savePersonal.disabled) return;
  const name = byId('fullName').value.trim();
  const mobile = byId('mobileNumber').value.trim();
  if (!name) {
    feedback('personalFeedback', setFieldError(byId('fullName'), 'Enter your full name.'), 'error');
    return;
  }
  if (mobile && (!/^\+?[\d ().-]+$/.test(mobile) || !/^\d{7,15}$/.test(mobile.replace(/\D/g, '')))) {
    feedback('personalFeedback', setFieldError(byId('mobileNumber'), 'Enter a valid mobile number with 7 to 15 digits.'), 'error');
    return;
  }
  if (saveSettings({ name, email: byId('emailAddress').value.trim(), mobile }, 'personalFeedback', 'Personal information saved.')) {
    savedPersonalValues = personalFields.map((field) => field.value.trim());
    updatePersonalSave();
    updateInitial();
    document.querySelectorAll('#sidebarName, #topbarName, #profilePanelTitle').forEach((element) => {
      element.textContent = name;
    });
  }
});

const photoInput = byId('photoInput');
const photoPreview = byId('photoPreview');
const savePhoto = byId('savePhoto');
let pendingPhoto = '';

function showPhoto(url) {
  if (url) photoPreview.src = url;
  else photoPreview.removeAttribute('src');
  photoPreview.hidden = !url;
  initial.hidden = Boolean(url);
}

showPhoto(savedSettings.photo);
byId('uploadPhoto').addEventListener('click', () => photoInput.click());
photoInput.addEventListener('change', async () => {
  const file = photoInput.files[0];
  if (!file) return;
  pendingPhoto = '';
  savePhoto.disabled = true;
  showPhoto(savedSettings.photo);
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1024 * 1024) {
    feedback('photoFeedback', 'Choose a JPG, PNG, or WebP image under 1 MB.', 'error');
    photoInput.value = '';
    return;
  }
  const reader = new FileReader();
  reader.addEventListener('load', async () => {
    const image = new Image();
    image.src = reader.result;
    try {
      await image.decode();
      if (photoInput.files[0] !== file) return;
      pendingPhoto = reader.result;
      showPhoto(pendingPhoto);
      savePhoto.disabled = false;
      feedback('photoFeedback', 'Image ready. Save changes to keep it.');
    } catch {
      if (photoInput.files[0] === file) feedback('photoFeedback', 'That image could not be opened.', 'error');
    }
  });
  reader.addEventListener('error', () => {
    if (photoInput.files[0] === file) feedback('photoFeedback', 'That file could not be read.', 'error');
  });
  reader.readAsDataURL(file);
});
byId('photoForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (pendingPhoto && saveSettings({ photo: pendingPhoto }, 'photoFeedback', 'Profile photo saved.')) {
    pendingPhoto = '';
    photoInput.value = '';
    savePhoto.disabled = true;
    document.querySelectorAll('#sidebarAvatar, #topbarAvatar, #panelAvatar').forEach((avatar) => {
      const image = new Image();
      image.alt = '';
      image.src = savedSettings.photo;
      avatar.replaceChildren(image);
    });
  }
});

const theme = byId('themePreference');
function syncThemeSelect() {
  theme.value = document.documentElement.dataset.themePreference || 'light';
}
syncThemeSelect();
document.addEventListener('theme-preference-change', syncThemeSelect);
theme.addEventListener('change', () => {
  const persisted = applyTheme(theme.value);
  feedback('themeFeedback', persisted ? 'Theme preference saved.' : 'Theme applied for this page. Browser storage is unavailable.', persisted ? 'success' : 'error');
});

byId('passwordForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const current = byId('currentPassword');
  const next = byId('newPassword');
  const confirm = byId('confirmPassword');
  let invalidField;
  let message;
  if (current.value !== demoPassword) {
    invalidField = current;
    message = 'The current password is incorrect.';
  } else if (next.value.length < 8 || next.value.length > 72) {
    invalidField = next;
    message = 'Your new password must be between 8 and 72 characters.';
  } else if (next.value !== confirm.value) {
    invalidField = confirm;
    message = 'The new passwords do not match.';
  }
  if (invalidField) {
    feedback('passwordFeedback', setFieldError(invalidField, message), 'error');
    return;
  }
  demoPassword = next.value;
  event.currentTarget.reset();
  event.currentTarget.querySelectorAll('[data-password-toggle].is-visible').forEach((toggle) => toggle.click());
  feedback('passwordFeedback', 'Demo password changed for this page. It resets when you reload.');
});

const twoFactorSwitch = byId('twoFactorSwitch');
const deliveryMethod = byId('deliveryMethod');
const twoFactorDialog = byId('twoFactorDialog');
const twoFactorPassword = byId('twoFactorPassword');
function syncTwoFactor() {
  twoFactorSwitch.setAttribute('aria-checked', String(Boolean(savedSettings.twoFactor)));
  const state = savedSettings.twoFactor ? 'On' : 'Off';
  byId('twoFactorState').textContent = 'Two-factor is ' + state;
  deliveryMethod.disabled = !savedSettings.twoFactor;
  deliveryMethod.value = savedSettings.delivery || 'email';
}
syncTwoFactor();

twoFactorSwitch.addEventListener('click', () => {
  if (savedSettings.twoFactor) {
    saveSettings({ twoFactor: false }, 'twoFactorFeedback', 'Demo two-factor authentication disabled.');
    syncTwoFactor();
  } else {
    twoFactorDialog.showModal();
  }
});
byId('twoFactorForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (twoFactorPassword.value !== demoPassword) {
    feedback('twoFactorError', setFieldError(twoFactorPassword, 'Incorrect password. Try again.'), 'error');
    return;
  }
  if (!saveSettings({ twoFactor: true }, 'twoFactorError', '')) return;
  syncTwoFactor();
  twoFactorDialog.close();
  feedback('twoFactorFeedback', 'Demo two-factor authentication enabled. No messages are sent.');
});
deliveryMethod.addEventListener('change', () => {
  saveSettings({ delivery: deliveryMethod.value }, 'twoFactorFeedback', 'Demo delivery method saved.');
  syncTwoFactor();
});

const deleteDialog = byId('deleteDialog');
byId('deleteAccount').addEventListener('click', () => deleteDialog.showModal());
byId('deleteForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const confirmation = byId('deleteConfirm');
  if (confirmation.value.trim() !== 'DELETE') {
    feedback('deleteError', setFieldError(confirmation, 'Type DELETE to confirm.'), 'error');
    return;
  }
  try {
    sessionStorage.removeItem(settingsStorageKey);
    sessionStorage.removeItem('aotmsStudentName');
    sessionStorage.setItem('aotmsDemoAccountDeleted', 'yes');
  } catch {
    feedback('deleteError', 'Could not clear this demo account. Browser storage is unavailable.', 'error');
    return;
  }
  skipUnsavedWarning = true;
  window.location.replace('login.html');
});

for (const [dialog, field, statusId] of [
  [twoFactorDialog, twoFactorPassword, 'twoFactorError'],
  [deleteDialog, byId('deleteConfirm'), 'deleteError']
]) {
  dialog.querySelector('[data-close-dialog]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    dialog.querySelector('form').reset();
    field.removeAttribute('aria-invalid');
    feedback(statusId, '');
  });
}

const sectionButtons = [...document.querySelectorAll('[data-settings-section]')];
for (const button of sectionButtons) {
  button.addEventListener('click', () => {
    for (const sectionButton of sectionButtons) {
      const active = sectionButton === button;
      if (active) sectionButton.setAttribute('aria-current', 'true');
      else sectionButton.removeAttribute('aria-current');
      byId(sectionButton.getAttribute('aria-controls')).hidden = !active;
    }
  });
}

const passwordFields = [...byId('passwordForm').querySelectorAll('input')];
const unsavedDialog = byId('unsavedDialog');
let skipUnsavedWarning = false;
let pendingNavigation = null;

function hasUnsavedChanges() {
  return personalHasChanges() || Boolean(pendingPhoto) || passwordFields.some((field) => field.value !== '');
}

window.addEventListener('beforeunload', (event) => {
  if (skipUnsavedWarning || !hasUnsavedChanges()) return;
  event.preventDefault();
  event.returnValue = '';
});

window.addEventListener('pageshow', () => { skipUnsavedWarning = false; });

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link || skipUnsavedWarning || !hasUnsavedChanges() || event.defaultPrevented || event.button !== 0
      || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
      || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;

  const destination = new URL(link.href);
  if (destination.origin !== location.origin) return;
  if (destination.pathname === location.pathname && destination.search === location.search && destination.hash) return;

  event.preventDefault();
  event.stopImmediatePropagation();
  pendingNavigation = link;
  unsavedDialog.returnValue = 'stay';
  unsavedDialog.showModal();
}, true);

unsavedDialog.addEventListener('close', () => {
  const link = pendingNavigation;
  pendingNavigation = null;
  if (!link || unsavedDialog.returnValue !== 'leave') return;
  skipUnsavedWarning = true;
  link.click();
  // Clear the bypass if another handler cancels the navigation.
  window.setTimeout(() => { skipUnsavedWarning = false; }, 1000);
});
