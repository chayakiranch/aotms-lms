const form = document.querySelector('#certificateForm');
const certificateId = document.querySelector('#certificateId');
const result = document.querySelector('#certificateResult');
const submit = form.querySelector('[type="submit"]');

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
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
  result.textContent = '';
  delete result.dataset.state;
});
submit.disabled = false; submit.removeAttribute('aria-busy');
const linkedId = new URLSearchParams(location.search).get('code');
if (linkedId) {
  certificateId.value = linkedId;
  if (certificateId.value) form.requestSubmit();
}
