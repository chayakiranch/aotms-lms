document.querySelectorAll('[data-password-toggle]').forEach((button) => {
  const input = button.closest('.password-input-wrap')?.querySelector('input[type="password"], input[type="text"]');
  if (!input) return;

  button.addEventListener('click', () => {
    const showPassword = input.type === 'password';
    input.type = showPassword ? 'text' : 'password';
    button.classList.toggle('is-visible', showPassword);
    button.setAttribute('aria-pressed', String(showPassword));
    button.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
  });
});
