const form = document.querySelector('#registerForm');
form.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    const emailName = form.elements.email.value.split('@')[0]
      .replace(/[._+-]+/g, ' ').trim().replace(/\b\w/g, (letter) => letter.toUpperCase());
    sessionStorage.removeItem('aotmsDemoSettings');
    sessionStorage.setItem('aotmsStudentName', emailName || 'Student');
  } catch {
    // The static preview can still open the dashboard without browser storage.
  }
  if (window.navigateWithTransition) window.navigateWithTransition('dashboard.html');
  else window.location.href = 'dashboard.html';
});

form.querySelector('[type="submit"]').disabled = false;

const googleStatus = document.querySelector('#googleStatus');
document.querySelector('#googleSignIn').addEventListener('click', () => {
  googleStatus.textContent = 'Google sign-in is not configured for this preview.';
});
