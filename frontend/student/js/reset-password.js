const resetForm = document.querySelector('#resetPasswordForm');
const passwordField = resetForm.elements.password;
const confirmField = resetForm.elements.confirmPassword;
const resetButton = resetForm.querySelector('[type="submit"]');
const resetStatus = document.querySelector('#resetPageStatus');
const resetActions = document.querySelector('#resetActions');
const requestAnother = document.querySelector('#requestAnotherLink');
const retryButton = document.querySelector('#retryResetLink');
const strength = document.querySelector('#passwordStrength');
const strengthLabel = document.querySelector('#passwordStrengthLabel');
const mismatch = document.querySelector('#passwordMismatch');
const formMessage = document.querySelector('#resetPasswordMessage');
const fragment = new URLSearchParams(location.hash.slice(1));
let credentials = fragment.get('type') === 'recovery' &&
  fragment.get('access_token') && fragment.get('refresh_token') ? {
    access_token: fragment.get('access_token'),
    refresh_token: fragment.get('refresh_token')
  } : null;
history.replaceState(null, '', location.pathname);
window.addEventListener('hashchange', () => {
  if (location.hash) location.reload();
});
let recoveryClient;

function setStatus(element, message, error = false) {
  element.classList.toggle('is-error', error);
  element.textContent = message;
}

function showLinkProblem(message, retryable = false) {
  resetForm.hidden = true;
  resetActions.hidden = false;
  retryButton.hidden = !retryable;
  requestAnother.classList.toggle('btn-primary', !retryable);
  setStatus(resetStatus, message, true);
}

async function verifyLink() {
  if (!credentials) {
    showLinkProblem('This reset link is invalid, expired or already used.');
    return;
  }
  retryButton.disabled = true; retryButton.setAttribute('aria-busy', 'true');
  setStatus(resetStatus, 'Checking your reset link…');
  try {
    recoveryClient = await window.studentAuthClient;
    if (!recoveryClient) throw new Error('Recovery unavailable');
    const { data, error } = await recoveryClient.auth.setSession(credentials);
    if (error?.status >= 500 || error?.name === 'AuthRetryableFetchError') throw error;
    credentials = null;
    if (error || !data.session) {
      showLinkProblem('This reset link is invalid, expired or already used.');
      return;
    }
    resetActions.hidden = true;
    resetForm.hidden = false;
    setStatus(resetStatus, '');
    passwordField.focus();
  } catch {
    showLinkProblem('Could not check this link. Try again in a moment or request a new link.', true);
  } finally {
    retryButton.disabled = false; retryButton.removeAttribute('aria-busy');
  }
}

function updatePasswordRules() {
  const password = passwordField.value;
  const length = [...password].length;
  const longEnough = length >= 12;
  const sizeAllowed = new TextEncoder().encode(password).length <= 72;
  const categories = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^\p{L}\p{N}\s]/u]
    .filter((pattern) => pattern.test(password)).length;
  strength.value = !password ? 0
    : !longEnough || !sizeAllowed || !password.trim() ? 1
    : length >= 20 || (length >= 14 && categories >= 3) ? 3 : 2;
  strengthLabel.textContent = ['', 'Weak', 'Fair', 'Strong'][strength.value];
  document.querySelector('#passwordLengthRule').textContent = longEnough
    ? '✓ At least 12 characters' : 'At least 12 characters';
  document.querySelector('#passwordSizeRule').textContent = !sizeAllowed
    ? 'Too long. Use at most 72 bytes.' : 'At most 72 bytes';
  return longEnough && sizeAllowed && Boolean(password.trim());
}

function updateMismatch() {
  const different = passwordField.value !== confirmField.value;
  const showMismatch = different && Boolean(confirmField.value);
  mismatch.textContent = showMismatch ? 'The passwords must match.' : '';
  confirmField.setAttribute('aria-invalid', String(showMismatch));
  return different;
}

[passwordField, confirmField].forEach((field) => field.addEventListener('input', () => {
  updatePasswordRules();
  updateMismatch();
  setStatus(formMessage, '');
}));
retryButton.addEventListener('click', verifyLink);

resetForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (resetForm.hidden || resetButton.disabled) return;
  if (!updatePasswordRules()) {
    setStatus(formMessage, 'Use at least 12 characters and at most 72 bytes for your password.', true);
    passwordField.focus();
    return;
  }
  if (updateMismatch()) {
    mismatch.textContent = 'The passwords must match.';
    confirmField.setAttribute('aria-invalid', 'true');
    confirmField.focus();
    return;
  }
  resetButton.disabled = true; resetButton.setAttribute('aria-busy', 'true');
  
  setStatus(formMessage, '');
  try {
    const { error } = await recoveryClient.auth.updateUser({ password: passwordField.value });
    if (error?.status === 401 || error?.code === 'session_not_found') {
      resetForm.reset();
      showLinkProblem('This reset link is invalid, expired or already used.');
      return;
    }
    if (error) {
      setStatus(formMessage, error.status >= 500 ? 'Password reset is temporarily unavailable.' : error.message, true);
      return;
    }
    await recoveryClient.auth.signOut({ scope: 'local' }).catch(() => {});
    resetForm.reset();
    resetForm.hidden = true;
    requestAnother.hidden = true;
    retryButton.hidden = true;
    document.querySelector('#returnToLogin').hidden = false;
    resetActions.hidden = false;
    document.querySelector('#resetLock').hidden = true;
    document.querySelector('#resetSuccessIcon').hidden = false;
    const title = document.querySelector('#resetTitle');
    title.textContent = 'Password successfully changed';
    document.querySelector('#resetDescription').textContent = 'You can now log in with your new password.';
    title.focus();
  } catch {
    setStatus(formMessage, 'The request could not be completed. Try again or request a new reset link.', true);
  } finally {
    resetButton.textContent = 'Reset password';
    resetButton.disabled = false; resetButton.removeAttribute('aria-busy');
  }
});

verifyLink();
