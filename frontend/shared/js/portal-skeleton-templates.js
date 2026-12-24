/* Shared, responsive loading layouts. Dimensions follow the corresponding portal components. */
(() => {
  const bar = (width, height = 12, shape = '') =>
    '<i class="sk-bar ' + shape + '" style="--sk-w:' + width + ';--sk-h:' + height + 'px"></i>';
  const repeat = (count, make) => Array.from({ length: count }, (_, i) => make(i)).join('');
  const lines = () => bar('68%', 18) + bar('94%') + bar('76%');
  const cover = () => '<div class="sk-cover"></div>';
  const panel = html => '<div class="sk-panel">' + html + '</div>';
  const field = () => '<div class="sk-field">' + bar('30%') + bar('100%', 42, 'sk-input') + '</div>';
  const tabs = () => '<div class="sk-tabs">' + repeat(5, () => bar('72px', 20)) + '</div>';
  const list = () => '<div class="sk-list">' + repeat(3, () =>
    '<div class="sk-list-item">' + cover() + '<div class="sk-copy">' + lines() +
    bar('85%', 6) + '</div>' + bar('100%', 36, 'sk-input sk-action') + '</div>') + '</div>';
  const cards = () => '<div class="sk-cards">' + repeat(4, () =>
    panel(cover() + '<div class="sk-copy">' + lines() + bar('40%', 28) + '</div>')) + '</div>';
  const table = (columns, identity) => '<div class="sk-table" style="--sk-columns:' +
    columns.join(' ') + '">' + repeat(5, () => '<div class="sk-row">' +
      columns.map((_, i) => i === 0 && identity
        ? '<div class="sk-identity">' + bar('36px', 36, 'sk-avatar') + '<div class="sk-copy">' + bar('85%', 15) + bar('55%') + '</div></div>'
        : bar(i ? '78%' : '85%', i ? 13 : 16)).join('') + '</div>') + '</div>';
  const audit = () => '<div class="sk-feed">' + repeat(5, () =>
    '<div class="sk-feed-row">' + bar('36px', 36, 'sk-avatar') + '<div class="sk-copy">' +
      bar('65%', 16) + bar('90%') + '</div>' + bar('60px') + '</div>') + '</div>';
  const editor = () => tabs() + '<div class="sk-editor">' +
    panel(bar('32%', 22) + repeat(3, field) + bar('100%', 120, 'sk-input') + field()) +
    panel(bar('50%', 20) + repeat(4, field)) + '</div>';
  const courseInfo = () => '<div class="sk-course-info"><div>' + bar('65%', 30) +
    bar('90%') + bar('76%') + bar('46%', 24) + '</div>' +
    panel(cover() + bar('55%', 22) + bar('100%', 38, 'sk-input')) + '</div>' +
    panel(bar('32%', 22) + bar('95%') + bar('78%'));
  const classroom = () => '<div class="sk-classroom">' +
    panel(bar('68%', 20) + repeat(7, () => '<div class="sk-outline-row">' +
      bar('22px', 22, 'sk-avatar') + '<div class="sk-copy">' + bar('86%', 14) + bar('52%') + '</div></div>')) +
    '<div class="sk-stage">' + bar('100%', 260, 'sk-video') + bar('55%', 24) +
    bar('36%', 36, 'sk-input') + tabs() + panel(lines()) + '</div></div>';
  const planner = () => panel(bar('25%', 14) + bar('45%', 24) + bar('70%')) +
    panel(bar('20%', 14) + bar('48%', 24) + bar('35%', 18)) +
    '<div class="sk-planner">' + panel(bar('38%', 22) + bar('62%') +
      repeat(4, () => '<div class="sk-feed-row">' + bar('28px', 28, 'sk-avatar') +
        '<div class="sk-copy">' + bar('76%', 15) + bar('48%') + '</div></div>')) +
    panel(bar('48%', 20) + repeat(3, () => bar('90%') + bar('70%'))) + '</div>';
  const settings = () => panel(bar('35%', 22) + repeat(3, field) + bar('110px', 38, 'sk-input'));

  const tableColumns = {
    courses: ['2.5fr','1fr','1fr','.8fr','1fr','1fr','1fr','1fr'],
    learners: ['2.3fr','1fr','1fr','1fr','1fr','1fr'],
    orders: ['1.4fr','1.6fr','1.6fr','1fr','1fr','1fr','1fr','1fr'],
    certificates: ['1.8fr','1.8fr','1fr','1fr','1fr'],
    grading: ['1.6fr','1.6fr','1fr','1fr','1fr','1fr']
  };
  function build(kind, page = '') {
    if (page === 'my-courses') return '<div class="sk-my-courses">' +
      '<div class="sk-filter-row">' + repeat(4, () => bar('92px', 36, 'sk-input')) + '</div>' +
      '<div class="sk-search-row">' + repeat(2, () => '<div>' + bar('68%', 13) + bar('100%', 38, 'sk-input') + '</div>') + '</div>' +
      bar('120px', 20) + list() + '</div>';
    if (page === 'learner-log') return table(['2fr','1fr','1.5fr','1.5fr','1fr'], true);
    if (page === 'my-purchases') return '<div class="sk-purchases">' + repeat(3, () =>
      panel(bar('42%', 18) + bar('70%') + bar('38%', 24))) + '</div>';
    if (page === 'checkout') return '<div class="sk-checkout">' +
      bar('44%', 15) + bar('82%', 15) + bar('38%', 20) + '</div>';
    if (page === 'course-discussion') return '<div class="sk-discussion">' +
      bar('80%', 18) + bar('95%') + bar('58%') + audit() + '</div>';
    if (kind === 'courses' || kind === 'learners' || kind === 'table')
      return table(tableColumns[page] || tableColumns[kind] || ['2fr','1fr','1fr','1fr'], kind !== 'table' || page === 'certificates');
    if (kind === 'editor') return editor();
    if (kind === 'curriculum') return tabs() + panel(bar('38%', 22) + list());
    if (kind === 'pricing') return tabs() + settings();
    if (kind === 'questions' || kind === 'editor-learners')
      return tabs() + table(['2fr','1fr','1fr','1fr'], true);
    if (kind === 'category') return table(['2fr','1fr','80px'], false);
    if (kind === 'audit') return audit();
    if (kind === 'cards') return cards();
    if (kind === 'list') return list();
    if (kind === 'classroom') return classroom();
    if (kind === 'planner') return planner();
    if (kind === 'settings') return settings();
    if (kind === 'course-info') return courseInfo();
    return bar('75%', 14);
  }
  window.portalSkeletonTemplates = { build };
})();
