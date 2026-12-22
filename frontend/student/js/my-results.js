/* [NEW] Student assessment history. */
PortalNavigation.mount(document);
PortalNavigation.connectStudent();

const resultList = document.querySelector('#resultList');
async function loadResults() {
  const status = document.querySelector('#resultsStatus');
  status.textContent = 'Loading results…';
  try {
    const results = await courseApi.request('me/results', { signedIn: true });
    for (const result of results) showResult(result);
    document.querySelector('#noResults').hidden = results.length > 0;
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
    const retry = document.createElement('button');
    retry.className = 'btn btn-outline btn-sm';
    retry.textContent = 'Retry';
    retry.addEventListener('click', loadResults);
    status.append(' ', retry);
  }
}

function showResult(result) {
  const card = document.createElement('article');
  card.className = 'learning-item';
  const info = document.createElement('div');
  info.className = 'learning-info';
  const title = document.createElement('h3');
  title.textContent = result.lesson;
  const course = document.createElement('p');
  course.textContent = result.courseTitle;
  const score = document.createElement('p');
  const label = result.type === 'exam' ? 'Exam' : 'Quiz';
  score.textContent = [label, result.state,
    Number.isFinite(result.percent) ? result.percent + '%' : '',
    new Date(result.date).toLocaleString()].filter(Boolean).join(' · ');
  const retries = document.createElement('p');
  retries.textContent = result.remaining === null ? 'Unlimited attempts'
    : result.remaining + ' attempts remaining after this attempt';
  info.append(title, course, score, retries);
  if (result.reason) {
    const reason = document.createElement('p');
    reason.textContent = result.reason;
    info.append(reason);
  }
  card.append(info);
  resultList.append(card);
}

document.addEventListener('DOMContentLoaded', loadResults);
