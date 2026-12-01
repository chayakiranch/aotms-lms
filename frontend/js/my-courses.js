const filters = document.querySelector('.my-course-filters');
const buttons = [...filters.querySelectorAll('[data-course-filter]')];
const cards = [...document.querySelectorAll('[data-course-status]')];
const count = document.querySelector('#myCoursesCount');
const empty = document.querySelector('#myCoursesEmpty');

for (const card of cards) {
  const link = card.querySelector('.my-course-link');
  card.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.target.closest('a, button')) return;
    link?.click();
  });
}

buttons.forEach((button) => {
  button.addEventListener('click', () => {
    const selection = button.dataset.courseFilter;
    buttons.forEach((filter) => filter.setAttribute('aria-pressed', String(filter === button)));

    const visible = cards.filter((card) => {
      card.hidden = selection !== 'all' && card.dataset.courseStatus !== selection;
      return !card.hidden;
    }).length;

    count.textContent = visible === 1 ? '1 course' : `${visible} courses`;
    empty.textContent = selection === 'completed' ? 'No completed courses yet.' : 'No courses to show.';
    empty.hidden = visible > 0;
  });
});

filters.hidden = false;
