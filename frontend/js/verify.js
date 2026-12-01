const form = document.querySelector('#certificateForm');
const certificateId = document.querySelector('#certificateId');
const result = document.querySelector('#certificateResult');
const sample = document.querySelector('#sampleCertificate');
const sampleCertificate = courseCertificates[0];

form.addEventListener('submit', event => {
  event.preventDefault();
  const id = certificateId.value.trim().toUpperCase();
  certificateId.value = id;

  if (!/^AOTMS-\d{4}-\d{4}$/.test(id)) {
    result.dataset.state = 'error';
    result.textContent = 'Enter a certificate ID in the format AOTMS-YYYY-NNNN.';
    certificateId.focus();
    return;
  }

  const match = courseCertificates.find((record) => record.id === id);
  if (match) {
    result.dataset.state = 'sample';
    result.textContent = 'Sample certificate found: ' + match.course + ', issued to ' + match.recipient + '. This is a demonstration record.';
  } else {
    result.dataset.state = 'notice';
    result.textContent = 'This ID does not match a sample certificate. Live verification is currently unavailable.';
  }
});

certificateId.addEventListener('input', () => { result.textContent = ''; });
sample.addEventListener('click', () => {
  certificateId.value = sampleCertificate.id;
  form.requestSubmit();
});
sample.disabled = false;
form.querySelector('[type="submit"]').disabled = false;
