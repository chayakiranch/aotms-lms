const registerForm = document.querySelector('#registerForm');
const registerButton = registerForm.querySelector('[type="submit"]');
const registerMessage = document.querySelector('#registerError');
let registrationEnabled = true;

fetch('/api/v1/platform/settings')
  .then((r) => (r.ok ? r.json() : null))
  .then((cfg) => {
    if (cfg && cfg.registrationEnabled === false) {
      registrationEnabled = false;
      registerButton.disabled = true;
      registerMessage.textContent = 'New student registrations are currently disabled by the administrator.';
    }
  })
  .catch(() => {});

window.studentAuthClient.then((client) => {
  if (!client) {
    registerMessage.textContent = 'Registration is currently unavailable.';
    return;
  }
  if (!registrationEnabled) return;
  registerButton.disabled = false;
  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (registerButton.disabled) return;
    registerButton.disabled = true;
    registerMessage.textContent = '';
    registerButton.setAttribute('aria-busy', 'true');
    try {
      const { data, error } = await client.auth.signUp({
        email: registerForm.elements.email.value.trim(),
        password: registerForm.elements.password.value,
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
      registerButton.disabled = false;
    }
  });
});
