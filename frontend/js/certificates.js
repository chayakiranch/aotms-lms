const gallery = document.querySelector('#certificateGrid');
const preview = document.querySelector('#certificatePreview');
const previewImage = document.querySelector('#previewImage');
const download = document.querySelector('#certificateDownload');
const formats = download.querySelectorAll('[data-download-format]');
const search = document.querySelector('#certificateSearch');
const typeFilter = document.querySelector('#certificateType');
const empty = document.querySelector('#certificateEmpty');
const results = document.querySelector('#certificateResults');
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'
});
const formatDate = (date) => dateFormat.format(new Date(date + 'T00:00:00Z'));
const records = [...courseCertificates].sort((a, b) => b.completed.localeCompare(a.completed));
const types = [...new Set(records.map((record) => record.type))].sort();

document.querySelector('#certificateCount').textContent = records.length;
document.querySelector('#certificateTypes').textContent = types.length;
document.querySelector('#certificateLatest').textContent = records.length ? formatDate(records[0].completed) : '—';
for (const type of types) {
  const option = document.createElement('option');
  option.value = type;
  option.textContent = type;
  typeFilter.append(option);
}

const cards = records.map((record) => {
  const date = formatDate(record.completed);
  const image = '../assets/certificates/' + record.id + '.png';
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'certificate-card';
  card.id = record.id;
  card.setAttribute('aria-haspopup', 'dialog');

  const thumbnail = document.createElement('img');
  thumbnail.src = image;
  thumbnail.alt = '';
  thumbnail.width = 1200;
  thumbnail.height = 840;
  const title = document.createElement('strong');
  title.textContent = record.course;
  const issued = document.createElement('time');
  issued.dateTime = record.completed;
  issued.textContent = 'Issued ' + date;
  const id = document.createElement('span');
  id.textContent = record.id;
  const details = document.createElement('span');
  details.className = 'certificate-card-details';
  details.append(issued, id);
  card.append(thumbnail, title, details);

  card.addEventListener('click', () => {
    document.querySelector('#previewTitle').textContent = record.course;
    document.querySelector('#previewId').textContent = record.id;
    document.querySelector('#previewDate').textContent = date;
    document.querySelector('#previewSample').hidden = !record.sample;
    previewImage.src = image;
    previewImage.alt = 'Certificate of completion for ' + record.course + ', awarded to ' + record.recipient;
    download.open = false;
    for (const link of formats) {
      link.download = record.id + '.' + link.dataset.downloadFormat;
      link.href = '../assets/certificates/' + link.download;
    }
    preview.showModal();
  });
  gallery.append(card);
  return { card, record };
});

download.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !download.open) return;
  event.preventDefault();
  download.open = false;
  download.querySelector('summary').focus();
});
for (const link of formats) {
  link.addEventListener('click', () => {
    download.open = false;
    download.querySelector('summary').focus();
  });
}

function filterCertificates() {
  const query = search.value.trim().toLowerCase();
  let visible = 0;
  for (const { card, record } of cards) {
    const matchesQuery = record.course.toLowerCase().includes(query) || record.id.toLowerCase().includes(query);
    card.hidden = !matchesQuery || Boolean(typeFilter.value && typeFilter.value !== record.type);
    if (!card.hidden) visible++;
  }
  empty.hidden = visible > 0;
  empty.textContent = records.length ? 'No certificates match your search or filter.' : 'No completed course certificates yet.';
  results.textContent = visible + ' ' + (visible === 1 ? 'certificate' : 'certificates') + ' shown';
}

search.addEventListener('input', filterCertificates);
typeFilter.addEventListener('change', filterCertificates);
filterCertificates();
const linkedCard = document.getElementById(location.hash.slice(1));
if (linkedCard?.classList.contains('certificate-card')) {
  linkedCard.focus();
  linkedCard.click();
}
