const byId = (id) => document.getElementById(id);
let savedSettings = {};
function feedback(id, message, state = 'success') {
  const element = byId(id);
  element.dataset.state = state;
  element.textContent = message;
}

async function saveSettings(changes, feedbackId, message) {
  try {
    savedSettings = await courseApi.request('me/account', { method: 'PATCH', body: changes, signedIn: true });
    showStudentAccount(savedSettings);
    feedback(feedbackId, message);
    return true;
  } catch (error) {
    feedback(feedbackId, error.message || 'Could not save your profile.', 'error');
    return false;
  }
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
  savePersonal.disabled = savePersonal.getAttribute('aria-busy') === 'true' || !personalHasChanges();
}

personalForm.addEventListener('input', updatePersonalSave);
personalForm.addEventListener('change', updatePersonalSave);
updatePersonalSave();

personalForm.addEventListener('submit', async (event) => {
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
  savePersonal.disabled = true;
  savePersonal.setAttribute('aria-busy', 'true');
  if (await saveSettings({ name, mobile }, 'personalFeedback', 'Personal information saved.')) {
    savedPersonalValues = personalFields.map((field) => field.value.trim());
    updateInitial();
  }
  savePersonal.removeAttribute('aria-busy');
  updatePersonalSave();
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
byId('photoForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const photo = pendingPhoto;
  if (!photo) return;
  savePhoto.disabled = true;
  savePhoto.setAttribute('aria-busy', 'true');
  if (await saveSettings({ photo }, 'photoFeedback', 'Profile photo saved.')) {
    pendingPhoto = '';
    photoInput.value = '';
    savePhoto.disabled = true;
  } else { savePhoto.disabled = false; }
  savePhoto.removeAttribute('aria-busy');
});

document.addEventListener('DOMContentLoaded', async () => {
  const fields = [...personalFields, byId('uploadPhoto')];
  fields.forEach(field => { field.disabled = true; });
  try {
    savedSettings = await loadStudentAccount();
    byId('fullName').value = savedSettings.name;
    byId('emailAddress').value = savedSettings.email;
    byId('mobileNumber').value = savedSettings.mobile;
    savedPersonalValues = personalFields.map(field => field.value.trim());
    updateInitial();
    showPhoto(savedSettings.photo);
    fields.forEach(field => { field.disabled = false; });
    updatePersonalSave();
  } catch (error) {
    feedback('personalFeedback', 'Could not load your profile. Refresh to try again.', 'error');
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

const unsavedDialog = byId('unsavedDialog');
let skipUnsavedWarning = false;
let pendingNavigation = null;

function hasUnsavedChanges() {
  return personalHasChanges() || Boolean(pendingPhoto);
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
