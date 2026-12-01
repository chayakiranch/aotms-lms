const form = document.querySelector('#loginForm');
try {
  if (sessionStorage.getItem('aotmsDemoAccountDeleted') === 'yes') {
    sessionStorage.removeItem('aotmsDemoAccountDeleted');
    document.querySelector('#demoDeletionStatus').textContent = 'Demo account data cleared.';
  }
} catch {
  // The login form still works without browser storage.
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const emailName = form.elements.email.value.split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  try {
    sessionStorage.removeItem('aotmsDemoSettings');
    sessionStorage.setItem('aotmsStudentName', emailName || 'Student');
  } catch {
    // The static preview can still open the dashboard without browser storage.
  }
  if (window.navigateWithTransition) window.navigateWithTransition('dashboard.html');
  else window.location.href = 'dashboard.html';
});

form.querySelector('[type="submit"]').disabled = false;

const passwordDialog = document.querySelector('#passwordDialog');
const forgotPassword = document.querySelector('#forgotPassword');
const resetEmailForm = document.querySelector('#resetEmailForm');
const resetCodeForm = document.querySelector('#resetCodeForm');
const resetPasswordForm = document.querySelector('#resetPasswordForm');
const resetComplete = document.querySelector('#resetComplete');
const resetTitle = document.querySelector('#passwordDialogTitle');

function clearResetMessages() {
  document.querySelectorAll('.reset-message').forEach((message) => {
    message.textContent = '';
    message.classList.remove('is-error', 'is-success');
  });
}

function showResetStep(step) {
  resetEmailForm.hidden = step !== 'email';
  resetCodeForm.hidden = step !== 'code';
  resetPasswordForm.hidden = step !== 'password';
  resetComplete.hidden = step !== 'complete';
  resetTitle.textContent = step === 'complete' ? 'Password reset' : 'Reset your password';
  const nextField = step === 'email' ? '#resetEmail' : step === 'code' ? '#resetCode' : step === 'password' ? '#newPassword' : '#resetDone';
  window.requestAnimationFrame(() => document.querySelector(nextField)?.focus());
}

function openResetDialog() {
  clearResetMessages();
  showResetStep('email');
  resetEmailForm.reset();
  resetCodeForm.reset();
  resetPasswordForm.reset();
  document.querySelector('#resetEmail').value = form.elements.email.value.trim();
  passwordDialog.showModal();
}

forgotPassword.addEventListener('click', openResetDialog);
document.querySelector('#passwordDialogClose').addEventListener('click', () => passwordDialog.close());
document.querySelector('#resetDone').addEventListener('click', () => {
  passwordDialog.close();
  forgotPassword.focus();
});
document.querySelector('#resetBackToEmail').addEventListener('click', () => {
  clearResetMessages();
  showResetStep('email');
});

resetEmailForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const email = resetEmailForm.elements.email.value.trim().toLowerCase();
  resetEmailForm.elements.email.value = email;
  document.querySelector('#resetEmailDisplay').textContent = email;
  const message = document.querySelector('#resetCodeMessage');
  message.classList.add('is-success');
  message.textContent = 'Email delivery is not connected in this preview. Use demo code 482913 to continue.';
  showResetStep('code');
});

resetCodeForm.elements.code.addEventListener('input', (event) => event.currentTarget.setCustomValidity(''));
resetCodeForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const codeInput = resetCodeForm.elements.code;
  const message = document.querySelector('#resetCodeMessage');
  if (codeInput.value !== '482913') {
    message.classList.add('is-error');
    message.textContent = 'That code doesn’t match. Check the preview code and try again.';
    codeInput.setCustomValidity('Enter the 6-digit preview verification code.');
    codeInput.reportValidity();
    return;
  }
  clearResetMessages();
  showResetStep('password');
});

resetPasswordForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const password = resetPasswordForm.elements.password;
  const confirmPassword = resetPasswordForm.elements.confirmPassword;
  const message = document.querySelector('#resetPasswordMessage');
  if (password.value !== confirmPassword.value) {
    message.classList.add('is-error');
    message.textContent = 'Those passwords don’t match yet.';
    confirmPassword.focus();
    return;
  }
  clearResetMessages();
  document.querySelector('#resetComplete p').textContent = 'The reset flow is complete. This preview does not save passwords to an account or send email.';
  showResetStep('complete');
});

const googleStatus = document.querySelector('#googleStatus');
document.querySelector('#googleSignIn').addEventListener('click', () => {
  googleStatus.textContent = 'Google sign-in is not configured for this preview.';
});
