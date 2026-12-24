const platformInfo = fetch('/api/v1/platform/settings')
  .then(response => response.ok ? response.json() : null)
  .catch(() => null);

function showPlatformInfo() {
  platformInfo.then(info => {
    if (!info) return;
    for (const brand of document.querySelectorAll('.brand[aria-label="AOTMS home"], .student-brand, .admin-brand')) {
      const label = brand.getAttribute('aria-label');
      if (label) brand.setAttribute('aria-label', label.replace(/^AOTMS/, () => info.siteName));
    }
    for (const link of document.querySelectorAll('a[data-platform-support]')) {
      link.href = 'mailto:' + info.supportEmail;
      link.textContent = info.supportEmail;
    }
    document.title = document.title.replace(/\bAOTMS(?=\s*$|\s+Admin$)/, () => info.siteName);
  });
}

document.addEventListener('DOMContentLoaded', showPlatformInfo);
document.addEventListener('student:portal-mounted', showPlatformInfo);
