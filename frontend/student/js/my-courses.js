const filters = document.querySelector('.my-course-filters[role="group"]');
const buttons = [...filters.querySelectorAll('[data-course-filter]')];
const list = document.querySelector('.learning-list');
const count = document.querySelector('#myCoursesCount');
const empty = document.querySelector('#myCoursesEmpty');

async function loadEnrolledCourses() {
  const courses = await courseApi.enrollments();
  const cardTemplate = document.querySelector('#enrolledCourseTemplate').content.firstElementChild;
  for (const course of courses) {
    const id = course.id;
    const card = cardTemplate.cloneNode(true);
    card.id = id;
    list.append(card);
    const { completed, percent } = courseApi.progress(course);
    const expired = !course.active;
    card.dataset.courseStatus = percent === 100 ? 'completed' : completed ? 'in-progress' : 'not-started';
    card.querySelector('.course-tag').textContent = course.facts[2] || 'Course';
    const title = card.querySelector('h3');
    title.textContent = course.title || title.textContent;
    card.querySelector('.learning-meta span:last-child').textContent = expired ? 'Access expired' : completed + ' of ' + course.lessonCount + ' lessons complete';
    const bar = card.querySelector('[role="progressbar"]');
    bar.setAttribute('aria-valuenow', String(percent));
    bar.setAttribute('aria-label', title.textContent + ' progress');
    const fill = document.createElement('span');
    fill.style.width = percent + '%';
    bar.replaceChildren(fill);
    card.querySelector('.progress-row b').textContent = percent + '%';
    const link = card.querySelector('.my-course-link');
    link.href = (expired ? 'course.html?course=' : 'learning.html?course=') + encodeURIComponent(id);
    link.textContent = expired ? 'View access' : percent === 100 ? 'Review course' : completed ? 'Continue learning' : 'Start course';
    link.setAttribute('aria-label', link.textContent + ' — ' + title.textContent);
  }
  const cards = [...list.querySelectorAll('[data-course-status]')];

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
      buttons.find(filter => filter.dataset.courseFilter === 'all').textContent =
        selection === 'all' ? 'All courses' : 'Clear filters';

      const visible = cards.filter((card) => {
        card.hidden = selection !== 'all' && card.dataset.courseStatus !== selection;
        return !card.hidden;
      }).length;

      count.textContent = visible === 1 ? '1 course' : `${visible} courses`;
      empty.textContent = selection === 'completed' ? 'No completed courses yet.' : 'No courses to show.';
      empty.hidden = visible > 0;
      if (!cards.length) empty.textContent = 'You haven’t enrolled in a course yet. Browse courses to get started.';
    });
  });

  filters.hidden = false;
  buttons.find(button => button.dataset.courseFilter === 'all')?.click();
}
document.addEventListener('DOMContentLoaded', () => {
  loadEnrolledCourses().catch(() => {
    count.textContent = 'Courses could not be loaded.';
  });
});
