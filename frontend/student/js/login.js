const form = document.querySelector('#loginForm');
const loginStatus = document.querySelector('#loginStatus');
const loginButton = form.querySelector('[type="submit"]');
const params = new URLSearchParams(window.location.search);
let authClient;

function adminReturnTarget() {
  const target = params.get('returnTo') || '';
  return /^\/admin(?:\/html\/[a-z0-9-]+\.html)?(?:\?[^#]*)?(?:#[a-z0-9_-]+)?$/i.test(target)
    ? target : '/admin';
}

// Re-establish the server's admin cookie from an existing, verified session.
if (params.get('resume') === 'admin') {
  (async () => {
    try {
      const client = await window.studentAuthClient;
      const session = client && (await client.auth.getSession()).data.session;
      if (!session) return;
      const response = await fetch('/api/v1/auth/session', {
        method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token },
        signal: AbortSignal.timeout(8000)
      });
      if (response.ok && (await response.json()).portal === 'admin') location.replace(adminReturnTarget());
    } catch {
      // The normal sign-in form remains available.
    }
  })();
}

function showLoginStatus(message, isError = false) {
  loginStatus.classList.toggle('is-error', isError);
  loginStatus.textContent = message;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!authClient || loginButton.disabled) return;

  loginButton.disabled = true; loginButton.setAttribute('aria-busy', 'true');
  showLoginStatus('');
  let session;
  try {
    const { data, error } = await authClient.auth.signInWithPassword({
      email: form.elements.email.value.trim(),
      password: form.elements.password.value
    });
    session = data?.session;
    if (error || !session) {
      if (params.get('resume') === 'admin') {
        fetch('/api/v1/auth/admin-failed-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: form.elements.email.value.trim(),
            reason: error?.code || 'invalid_credentials'
          })
        }).catch(() => {});
      }
      const message = {
        invalid_credentials: 'Check your email and password and try again.',
        email_not_confirmed: 'Verify your email before signing in.',
        over_request_rate_limit: 'Too many attempts. Wait a moment and try again.'
      }[error?.code];
      showLoginStatus(message || 'Sign-in is unavailable right now. Please try again.', true);
      loginButton.disabled = false; loginButton.removeAttribute('aria-busy');
      return;
    }
    const response = await fetch('/api/v1/auth/session', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
      signal: AbortSignal.timeout(8000)
    });
    // FIX: QA-006 — distinguish a rejected session from a service outage.
    if (response.status === 401) {
      showLoginStatus('Your sign-in could not be verified. Please try again.', true);
      loginButton.disabled = false; loginButton.removeAttribute('aria-busy');
      return;
    }
    if (!response.ok) throw new Error('Portal selection unavailable');
    const { portal } = await response.json();
    form.elements.password.value = '';
    if (portal === 'admin') {
      window.location.replace(params.get('resume') === 'admin' ? adminReturnTarget() : '/admin');
      return;
    }
    if (portal !== 'student') throw new Error('Unexpected portal');
  } catch {
    showLoginStatus('Sign-in is unavailable right now. Please try again.', true);
    loginButton.disabled = false; loginButton.removeAttribute('aria-busy');
    return;
  }

  form.elements.password.value = '';
  const emailName = (session.user.email || '').split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  try {
    sessionStorage.removeItem('aotmsDemoSettings');
    sessionStorage.removeItem('aotmsStudentPhoto');
    sessionStorage.setItem('aotmsStudentName', emailName || 'Student');
    sessionStorage.setItem('aotmsStudentId', session.user.id);
  } catch {
    // The dashboard can display a fallback name.
  }
  const course = params.get('course');
  const destination = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(course || '')
    ? (params.get('next') === 'checkout' ? 'checkout.html' : 'course.html') + '?course=' + encodeURIComponent(course)
    : params.get('next') === 'compiler' ? 'compiler.html' : 'dashboard.html';
  if (window.navigateWithTransition) window.navigateWithTransition(destination);
  else window.location.href = destination;
});


const passwordDialog = document.querySelector('#passwordDialog');
const forgotPassword = document.querySelector('#forgotPassword');
const resetEmailForm = document.querySelector('#resetEmailForm');
const resetEmail = resetEmailForm.elements.email;
const resetEmailError = document.querySelector('#resetEmailError');
const resetFeedback = document.querySelector('#resetFeedback');
const resetEmailSent = document.querySelector('#resetEmailSent');
const sendButton = resetEmailForm.querySelector('[type="submit"]');
const resendButton = document.querySelector('#resendResetLink');
const cooldown = document.querySelector('#resetCooldown');
let resendAt = 0;
let timer;
let sending = false;
let lastEmail = '';

function showEmailError(message) {
  resetEmailError.textContent = message;
  resetEmail.setAttribute('aria-invalid', String(Boolean(message)));
}

function showRecoveryRequest() {
  resetEmailForm.hidden = false;
  resetEmailSent.hidden = true;
  document.querySelector('#recoveryLock').hidden = false;
  document.querySelector('#recoveryMail').hidden = true;
  document.querySelector('#passwordDialogTitle').textContent = 'Forgot password?';
  document.querySelector('#passwordDialogDescription').textContent =
    "No worries! Enter your registered email address and we'll send you a link to reset your password.";
}

function updateCooldown() {
  const seconds = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
  resendButton.disabled = sending || seconds > 0;
  cooldown.textContent = seconds ? `(${seconds}s)` : '';
  if (!seconds) window.clearInterval(timer);
}

function showRecoverySent(email, seconds) {
  resetEmailForm.hidden = true;
  resetEmailSent.hidden = false;
  document.querySelector('#recoveryLock').hidden = true;
  document.querySelector('#recoveryMail').hidden = false;
  document.querySelector('#passwordDialogTitle').textContent = 'Check your email';
  document.querySelector('#passwordDialogDescription').textContent =
    "If an account exists with this email address, you'll receive a password reset link shortly.";
  document.querySelector('#resetDestination').textContent = email;
  resetFeedback.textContent = 'Check your email for the reset link.';
  resendAt = Date.now() + seconds * 1000;
  window.clearInterval(timer);
  updateCooldown();
  timer = window.setInterval(updateCooldown, 1000);
  if (passwordDialog.open) document.querySelector('#returnFromRecovery').focus();
}

function openResetDialog() {
  showEmailError('');
  if (lastEmail && Date.now() < resendAt) {
    resetEmailSent.hidden = false;
  } else {
    showRecoveryRequest();
    resetEmail.value = form.elements.email.value.trim();
    resetFeedback.textContent = '';
  }
  passwordDialog.showModal();
  if (resetEmailForm.hidden) document.querySelector('#returnFromRecovery').focus();
  else resetEmail.focus();
}

async function sendResetLink(email, resending = false) {
  if (sending) return;
  sending = true;
  sendButton.disabled = true; sendButton.setAttribute('aria-busy', 'true');
  resendButton.disabled = true;
  resetFeedback.textContent = '';
  try {
    const client = authClient || await window.studentAuthClient;
    if (!client) throw new Error('Recovery unavailable');
    const redirectTo = new URL('reset-password.html', location.href).href;
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error?.status === 429) {
      const seconds = 60;
      resendAt = Date.now() + seconds * 1000;
      if (resending) {
        window.clearInterval(timer);
        timer = window.setInterval(updateCooldown, 1000);
      }
      resetFeedback.textContent = 'Too many requests. Wait a few minutes before trying again.';
      return;
    }
    if (error) throw error;
    lastEmail = email;
    showRecoverySent(email, 60);
  } catch {
    resetFeedback.textContent = 'Could not request a reset link. Please try again in a moment.';
  } finally {
    sending = false;
    sendButton.disabled = false; sendButton.removeAttribute('aria-busy');
    sendButton.querySelector('.recovery-spinner').hidden = true;
    document.querySelector('#resetSendLabel').textContent = 'Send reset link';
    updateCooldown();
  }
}

forgotPassword.addEventListener('click', openResetDialog);
if (params.get('recover') === '1') openResetDialog();
['#passwordDialogClose', '#cancelReset', '#returnFromRecovery'].forEach((selector) => {
  document.querySelector(selector).addEventListener('click', () => passwordDialog.close());
});
let startedOutside = false;
passwordDialog.addEventListener('pointerdown', (event) => {
  startedOutside = event.target === passwordDialog;
});
passwordDialog.addEventListener('click', (event) => {
  if (!startedOutside || event.target !== passwordDialog) return;
  const bounds = passwordDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) passwordDialog.close();
});
passwordDialog.addEventListener('close', () => forgotPassword.focus());
resetEmail.addEventListener('input', () => showEmailError(''));
resetEmailForm.addEventListener('submit', (event) => {
  event.preventDefault();
  resetEmail.value = resetEmail.value.trim();
  if (!resetEmail.value || !resetEmail.validity.valid) {
    showEmailError(resetEmail.value ? 'Enter a valid email address.' : 'Enter your email address.');
    resetEmail.focus();
    return;
  }
  sendResetLink(resetEmail.value);
});
resendButton.addEventListener('click', () => {
  if (Date.now() >= resendAt && lastEmail) sendResetLink(lastEmail, true);
});

if (params.has('reset')) openResetDialog();
showLoginStatus('Connecting to sign-in…');
window.studentAuthClient.then((client) => {
  authClient = client;
  if (!client) {
    showLoginStatus('Sign-in is currently unavailable.', true);
    return;
  }
  const tokens = new URLSearchParams(window.location.hash.slice(1));
  if (params.has('recovery') || tokens.get('type') === 'recovery') {
    history.replaceState(null, '', window.location.pathname);
    showLoginStatus('Request a new password reset link to continue.', true);
  } else if (params.get('session') === 'unavailable') {
    showLoginStatus('Could not check your session. Please log in again.', true);
  } else if (params.has('error') || tokens.has('error')) {
    showLoginStatus('This email link is invalid or expired.', true);
  } else {
    showLoginStatus('');
  }
  loginButton.disabled = false; loginButton.removeAttribute('aria-busy');
});
