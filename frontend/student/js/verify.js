const form = document.querySelector('#certificateForm');
const certificateId = document.querySelector('#certificateId');
const result = document.querySelector('#certificateResult');
const submit = form.querySelector('[type="submit"]');
const preview = document.querySelector('#verifiedCertificate');
const previewImage = document.querySelector('#certificatePreview');
const previewStatus = document.querySelector('#certificatePreviewStatus');
const download = document.querySelector('#certificateDownload');
const backToVerification = document.querySelector('#backToVerification');

function hideCertificate() {
  document.body.classList.remove('verification-showing');
  preview.hidden = true;
  previewImage.removeAttribute('src');
  download.removeAttribute('href');
  previewStatus.textContent = '';
}

function showCertificate(id, demo = false) {
  const base = '/api/v1/certificates/' + encodeURIComponent(id);
  preview.hidden = false;
  previewImage.alt = demo ? 'Demo certificate sample' : 'Verified student certificate';
  previewStatus.textContent = 'Loading certificate…';
  previewImage.onload = () => { previewStatus.textContent = ''; };
  previewImage.onerror = () => { previewStatus.textContent = 'Certificate preview could not be loaded.'; };
  previewImage.src = base + '/png';
  download.href = base + '/pdf';
  download.download = id + '.pdf';
  document.body.classList.add('verification-showing');
  const url = new URL(location.href);
  if (url.searchParams.get('code') !== id) {
    url.searchParams.set('code', id);
    history.pushState({ certificateView: true }, '', url);
  }
  document.querySelector('#certificatePreviewTitle').focus();
  window.scrollTo(0, 0);
}

function returnToVerification() {
  hideCertificate();
  result.textContent = '';
  delete result.dataset.state;
  certificateId.focus();
}

backToVerification.addEventListener('click', () => {
  if (history.state?.certificateView) {
    history.back();
  } else {
    const url = new URL(location.href);
    url.searchParams.delete('code');
    history.replaceState(null, '', url);
    returnToVerification();
  }
});

window.addEventListener('popstate', () => {
  const id = new URLSearchParams(location.search).get('code');
  returnToVerification();
  if (id) {
    certificateId.value = id;
    form.requestSubmit();
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  hideCertificate();
  const id = certificateId.value.trim().toUpperCase();
  certificateId.value = id;
  if (!/^AOTMS-\d{4}-[A-F0-9]{24}$/.test(id)) {
    result.dataset.state = 'error';
    result.textContent = 'Enter the complete certificate ID printed on the certificate.';
    certificateId.focus();
    return;
  }

  submit.disabled = true; submit.setAttribute('aria-busy', 'true');
  certificateId.readOnly = true;
  result.dataset.state = 'notice';
  result.textContent = 'Checking the certificate…';
  try {
    const record = await courseApi.request('certificates/' + id);
    if (record?.id !== id) throw new Error('Unexpected certificate ID');
    if (record.demo === true) {
      result.dataset.state = 'verified';
      result.textContent = 'Demo verified. Sample certificate for ' + record.recipient + ' — ' + record.course + '. This is a test record.';
      showCertificate(id, true);
      return;
    }
    if (record.status === 'revoked') {
      result.dataset.state = 'error';
      result.textContent = 'This certificate was revoked and is no longer valid.';
      return;
    }
    // The public route omits status for issued certificates. Fail closed on new states.
    if ('status' in record || !record.recipient?.trim() || !record.course?.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(record.completed)) throw new Error('Incomplete certificate');
    const completed = new Date(record.completed + 'T00:00:00Z');
    if (completed.toISOString().slice(0, 10) !== record.completed) throw new Error('Invalid completion date');
    const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })
      .format(completed);
    result.dataset.state = 'verified';
    result.textContent = 'Verified. AOTMS issued this certificate to ' + record.recipient +
      ' for completing ' + record.course + ' on ' + date + '.';
    showCertificate(id);
  } catch (error) {
    result.dataset.state = 'error';
    result.textContent = error.status === 404 ? 'No certificate matches this ID.' :
      'Verification is temporarily unavailable. Try again in a moment.';
  } finally {
    submit.disabled = false; submit.removeAttribute('aria-busy');
    certificateId.readOnly = false;
  }
});

certificateId.addEventListener('input', () => {
  hideCertificate();
  result.textContent = '';
  delete result.dataset.state;
});
submit.disabled = false; submit.removeAttribute('aria-busy');
const demoButton = document.querySelector('#verifyDemo');
demoButton?.addEventListener('click', () => {
  certificateId.value = 'AOTMS-2026-000000000000000000000001';
  form.requestSubmit();
});
if (demoButton) demoButton.disabled = false;
const linkedId = new URLSearchParams(location.search).get('code');
if (linkedId) {
  certificateId.value = linkedId;
  if (certificateId.value) form.requestSubmit();
}
