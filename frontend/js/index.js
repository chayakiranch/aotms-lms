function openLegacyVerificationLink() {
  if (location.hash === '#verify') location.replace('verify.html');
}

openLegacyVerificationLink();
window.addEventListener('hashchange', openLegacyVerificationLink);
