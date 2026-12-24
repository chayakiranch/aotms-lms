const registerForm = document.querySelector('#registerForm');
const registerButton = registerForm.querySelector('[type="submit"]');
const registerMessage = document.querySelector('#registerError');
const registrationRetry = document.querySelector('#registrationRetry');
let registrationClient = null;
let registrationEnabled = false;

async function prepareRegistration() {
  registrationEnabled = false;
  registerButton.disabled = true;
  registrationRetry.hidden = true;
  registerMessage.textContent = 'Checking registration availability…';
  try {
    const [client, response] = await Promise.all([
      window.studentAuthClient,
      fetch('/api/v1/platform/settings', { signal: AbortSignal.timeout(8000) })
    ]);
    if (!client || !response.ok) throw new Error('Registration unavailable');
    const settings = await response.json();
    if (settings.registrationEnabled !== true) {
      registerMessage.textContent = 'New student registrations are currently disabled by the administrator.';
      registrationRetry.hidden = false;
      return;
    }
    registrationClient = client;
    registrationEnabled = true;
    registerButton.disabled = false;
    registerMessage.textContent = '';
  } catch {
    registerMessage.textContent = 'Registration is currently unavailable. Please try again.';
    registrationRetry.hidden = false;
  }
}

registrationRetry.addEventListener('click', prepareRegistration);
registerForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!registrationEnabled || registerButton.disabled) return;
  const password = registerForm.elements.password.value;
  if ([...password].length < 12 || !password.trim() || new TextEncoder().encode(password).length > 72) {
    registerMessage.textContent = 'Use at least 12 characters and at most 72 bytes for your password.';
    registerForm.elements.password.focus();
    return;
  }
  registerButton.disabled = true;
  registerMessage.textContent = '';
  registerButton.setAttribute('aria-busy', 'true');
  try {
    const { data, error } = await registrationClient.auth.signUp({
      email: registerForm.elements.email.value.trim(),
      password,
      options: { emailRedirectTo: new URL('login.html', window.location.href).href }
    });
    if (error) {
      registerMessage.textContent = error.code === 'weak_password'
        ? 'Choose a stronger password and try again.'
        : 'Registration could not be completed. Please try again in a moment.';
      return;
    }
    if (!data?.session) {
      registerMessage.textContent = 'Email confirmation is required by this site before you can sign in.';
      return;
    }
    registerForm.reset();
    window.location.replace('dashboard.html');
  } catch {
    registerMessage.textContent = 'Registration could not be completed. Please try again in a moment.';
  } finally {
    registerButton.removeAttribute('aria-busy');
    registerButton.disabled = !registrationEnabled;
  }
});
prepareRegistration();
