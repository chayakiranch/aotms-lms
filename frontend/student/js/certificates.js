const gallery = document.querySelector('#certificateGrid');
const preview = document.querySelector('#certificatePreview');
const previewImage = document.querySelector('#previewImage');
const download = document.querySelector('#certificateDownload');
const search = document.querySelector('#certificateSearch');
const typeFilter = document.querySelector('#certificateType');
const empty = document.querySelector('#certificateEmpty');
const results = document.querySelector('#certificateResults');
const status = document.querySelector('#certificateActionStatus');
const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const formatDate = date => dateFormat.format(new Date(date + 'T00:00:00Z'));
let active;
let imageUrl;

async function certificateFile(record, format) {
  const session = await courseApi.session();
  if (!session) throw new Error('Log in to access your certificate.');
  const response = await fetch('/api/v1/me/certificates/' + record.id + '/' + format, {
    headers: { Authorization: 'Bearer ' + session.access_token },
    cache: 'no-store', signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('The certificate file could not be opened.');
  return URL.createObjectURL(await response.blob());
}

const celebratedCertificates = new Set();
function celebrateCertificate(record) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const age = Date.now() - Date.parse(record.completed);
  if (!Number.isFinite(age) || age < 0 || age > 7 * 86400000 || celebratedCertificates.has(record.id)) return;
  const key = 'aotmsCertificateCelebrated:' + record.id;
  try { if (localStorage.getItem(key)) return; } catch {}
  celebratedCertificates.add(record.id);
  try { localStorage.setItem(key, '1'); } catch {}
  const burst = document.createElement('div');
  burst.className = 'certificate-celebration';
  burst.setAttribute('aria-hidden','true');
  for (let i=0; i<16; i++) {
    const piece = document.createElement('i');
    piece.style.setProperty('--piece-x', (6 + (i * 37 % 88)) + '%');
    piece.style.setProperty('--piece-delay', (i % 5 * 35) + 'ms');
    piece.style.setProperty('--piece-turn', (i % 2 ? 220 : -220) + 'deg');
    burst.append(piece);
  }
  preview.append(burst);
  setTimeout(() => burst.remove(), 1400);
}

async function openCertificate(record) {
  active = record;
  document.querySelector('#previewTitle').textContent = record.course;
  document.querySelector('#previewId').textContent = record.id;
  document.querySelector('#previewDate').textContent = formatDate(record.completed);
  document.querySelector('#verifyIssuedCertificate').href = 'verify.html?code=' + encodeURIComponent(record.id);
  download.open = false;
  previewImage.hidden = true;
  status.textContent = 'Loading certificate preview…';
  preview.showModal();
  try {
    const url = await certificateFile(record, 'png');
    if (active !== record || !preview.open) {
      URL.revokeObjectURL(url);
      return;
    }
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = url;
    previewImage.src = url;
    previewImage.alt = 'Certificate awarded to ' + record.recipient + ' for completing ' + record.course;
    previewImage.hidden = false;
    status.textContent = '';
    previewImage.decode().then(() => {
      if (active === record && preview.open) celebrateCertificate(record);
    }).catch(() => {});
  } catch (error) {
    if (active === record) status.textContent = error.message;
  }
}

preview.addEventListener('close', () => {
  preview.querySelectorAll('.certificate-celebration').forEach(node => node.remove());
  active = null;
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = null;
  previewImage.removeAttribute('src');
});
download.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !download.open) return;
  event.preventDefault();
  download.open = false;
  download.querySelector('summary').focus();
});
for (const button of download.querySelectorAll('[data-download-format]')) {
  button.addEventListener('click', async () => {
    const record = active;
    if (!record) return;
    const format = button.dataset.downloadFormat;
    download.open = false;
    download.querySelector('summary').focus();
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try {
      const url = await certificateFile(record, format);
      Object.assign(document.createElement('a'), { href: url, download: record.id + '.' + format }).click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (error) {
      if (active === record) status.textContent = error.message;
    } finally {
      button.disabled = false; button.removeAttribute('aria-busy');
    }
  });
}

async function loadCertificates() {
  empty.textContent = 'Loading your certificates…';
  try {
    const records = await courseApi.request('me/certificates/sync', { signedIn: true, method: 'POST' });
    const types = [...new Set(records.map(record => record.type))].sort();
    document.querySelector('#certificateCount').textContent = records.length;
    document.querySelector('#certificateTypes').textContent = types.length;
    document.querySelector('#certificateLatest').textContent = records.length ? formatDate(records[0].completed) : '—';
    for (const type of types) typeFilter.add(new Option(type, type));
    const thumbnails = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        thumbnails.unobserve(target);
        const record = recordsById.get(target.closest('.certificate-card').id);
        const image = target.querySelector('img');
        certificateFile(record, 'png').then(url => {
          image.addEventListener('load', () => {
            image.hidden = false;
            URL.revokeObjectURL(url);
          }, { once: true });
          image.addEventListener('error', () => URL.revokeObjectURL(url), { once: true });
          image.src = url;
        }).catch(() => { /* Keep the card artwork if the preview is unavailable. */ });
      }
    }, { rootMargin: '120px' });
    const recordsById = new Map(records.map(record => [record.id, record]));
    const cards = records.map(record => {
      const card = document.createElement('article');
      card.id = record.id;
      card.className = 'certificate-card';
      const open = Object.assign(document.createElement('button'), { type: 'button', className: 'certificate-card-open' });
      open.setAttribute('aria-haspopup', 'dialog');
      open.setAttribute('aria-label', 'Preview certificate for ' + record.course);
      const artwork = Object.assign(document.createElement('span'), { className: 'certificate-card-artwork' });
      artwork.setAttribute('aria-hidden', 'true');
      const emblem = Object.assign(document.createElement('span'), { className: 'certificate-card-emblem', textContent: '✦' });
      const thumbnail = Object.assign(document.createElement('img'), { alt: '', hidden: true, decoding: 'async' });
      artwork.append(emblem, thumbnail);
      const title = Object.assign(document.createElement('strong'), { className: 'certificate-card-title', textContent: record.course });
      open.append(artwork, title);
      const issued = Object.assign(document.createElement('time'), {
        dateTime: record.completed, textContent: 'Issued ' + formatDate(record.completed)
      });
      const details = Object.assign(document.createElement('span'), { className: 'certificate-card-details' });
      details.append(issued);
      const verify = Object.assign(document.createElement('a'), {
        className: 'certificate-card-verify', href: 'verify.html?code=' + encodeURIComponent(record.id),
        textContent: 'Verify certificate'
      });
      const arrow = Object.assign(document.createElement('span'), { textContent: ' ↗' });
      arrow.setAttribute('aria-hidden', 'true');
      verify.append(arrow);
      card.append(open, details, verify);
      open.addEventListener('click', () => openCertificate(record));
      gallery.append(card);
      thumbnails.observe(artwork);
      return { card, record, open };
    });
    function filter() {
      const query = search.value.trim().toLowerCase();
      let visible = 0;
      for (const { card, record } of cards) {
        const match = record.course.toLowerCase().includes(query) || record.id.toLowerCase().includes(query);
        card.hidden = !match || Boolean(typeFilter.value && typeFilter.value !== record.type);
        if (!card.hidden) visible++;
      }
      empty.hidden = visible > 0;
      empty.textContent = records.length ? 'No certificates match your search or filter.' : 'No completed course certificates yet.';
      results.textContent = visible + ' ' + (visible === 1 ? 'certificate' : 'certificates') + ' shown';
    }
    const form = search.form;
    const action = form.querySelector('[type="submit"]');
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'btn btn-outline btn-sm';
    clear.textContent = 'Clear filters';
    clear.hidden = true;
    action.after(clear);
    action.disabled = false;
    form.addEventListener('submit', event => {
      event.preventDefault();
      clear.hidden = !(search.value.trim() || typeFilter.value);
      filter();
    });
    clear.addEventListener('click', () => {
      form.reset();
      clear.hidden = true;
      filter();
      search.focus();
    });
    filter();
    const linkedCard = cards.find(({ record }) => '#' + record.id === location.hash);
    linkedCard?.open.click();
  } catch {
    empty.textContent = 'Your certificates could not be loaded. Refresh to try again.';
  }
}

document.addEventListener('DOMContentLoaded', loadCertificates);
