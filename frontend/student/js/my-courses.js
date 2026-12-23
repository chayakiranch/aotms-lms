(() => {
  const filters = document.querySelector('.my-course-filters[role="group"]');
  const buttons = [...filters.querySelectorAll('[data-course-filter]')];
  const list = document.querySelector('.learning-list');
  const count = document.querySelector('#myCoursesCount');
  const empty = document.querySelector('#myCoursesEmpty');
  const feature = document.querySelector('#featuredCourse');
  const tools = document.querySelector('.my-course-browse-tools');
  const listTitle = document.querySelector('.my-course-list-title');
  const search = document.querySelector('#myCourseSearch');
  const sort = document.querySelector('#myCourseSort');
  const template = document.querySelector('#enrolledCourseTemplate').content.firstElementChild;
  let courses = [], selection = 'all';

  function details(course) {
    const { completed, percent } = courseApi.progress(course);
    const status = !course.active ? 'expired' : course.lessonCount > 0 && completed >= course.lessonCount
      ? 'completed' : completed || course.lastViewedLessonId ? 'in-progress' : 'not-started';
    return { completed, percent, status };
  }
  function cardFor(course) {
    const { completed, percent, status } = details(course);
    const card = template.cloneNode(true);
    card.classList.add('my-course-feature-card');
    card.dataset.courseStatus = status;
    card.dataset.motionKey = String(course.id);
    const art = card.querySelector('.course-art');
    art.className = 'course-art my-course-art';
    art.replaceChildren();
    const initial = document.createElement('span');
    initial.textContent = (course.title || 'Course').split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
    art.append(initial);
    const source = courseImageSource(course.cover || course.catalogueImage);
    if (source) {
      const image = document.createElement('img');
      image.alt = ''; image.loading = 'lazy'; image.decoding = 'async';
      image.onerror = () => image.remove(); image.src = source; art.append(image);
    }
    card.querySelector('.course-tag').textContent = status === 'in-progress' ? 'Continue learning' : 'Course';
    const title = card.querySelector('h3'); title.textContent = course.title;
    const labels = { expired: 'Access expired', completed: 'Completed', 'in-progress': 'In progress', 'not-started': 'Not started' };
    card.querySelector('.learning-meta span:last-child').textContent = labels[status];
    const progressText = document.createElement('p');
    progressText.className = 'my-course-progress-caption';
    progressText.textContent = completed + ' of ' + course.lessonCount + ' lessons complete';
    card.querySelector('.progress-row').before(progressText);
    const bar = card.querySelector('[role="progressbar"]');
    bar.setAttribute('aria-valuenow', String(percent)); bar.setAttribute('aria-label', course.title + ' progress');
    const fill = document.createElement('span'); fill.style.width = percent + '%'; bar.replaceChildren(fill);
    card.querySelector('.progress-row b').textContent = percent + '%';
    const link = card.querySelector('.my-course-link');
    link.href = (status === 'expired' ? 'course.html?course=' : 'learning.html?course=') + encodeURIComponent(course.id);
    link.textContent = status === 'expired' ? 'View access' : status === 'completed' ? 'Review course' :
      status === 'in-progress' ? 'Continue learning' : 'Start learning';
    link.setAttribute('aria-label', link.textContent + ' — ' + course.title);
    if (status === 'in-progress' && course.nextLessonTitle) {
      const next = document.createElement('p'); next.className = 'my-course-next';
      next.textContent = 'Next lesson · ' + course.nextLessonTitle;
      card.querySelector('.learning-info').append(next);
    }
    if (status === 'completed' && course.certificateAvailable) {
      const cert = document.createElement('a'); cert.className = 'my-course-certificate';
      cert.href = 'certificates.html'; cert.textContent = 'View certificates';
      card.querySelector('.learning-info').append(cert);
    }
    card.addEventListener('click', event => {
      if (!event.target.closest('a,button')) link.click();
    });
    return card;
  }
  function render(animateSort = false) {
    const term = search.value.trim().toLocaleLowerCase();
    feature.replaceChildren(); feature.hidden = true;
    const visible = courses.filter(course => {
      const status = details(course).status;
      return (selection === 'all' || selection === status) &&
        (!term || (course.title + ' ' + (course.facts?.[2] || '')).toLocaleLowerCase().includes(term));
    }).sort((a, b) => sort.value === 'title' ? a.title.localeCompare(b.title) :
      sort.value === 'progress' ? details(b).percent - details(a).percent :
      (Date.parse(b.lastActivityAt) || 0) - (Date.parse(a.lastActivityAt) || 0));
    const update = () => list.replaceChildren(...visible.map(course => cardFor(course)));
    if (animateSort && window.portalPolish) window.portalPolish.reorder(list, update); else update();
    count.textContent = visible.length + (visible.length === 1 ? ' course' : ' courses');
    listTitle.hidden = !list.children.length;
    listTitle.textContent = 'Your courses';
    empty.hidden = visible.length > 0;
    empty.textContent = !courses.length ? 'You haven’t enrolled in a course yet. Browse courses to get started.' :
      'No courses match your filters.';
    if (!empty.hidden) window.portalPolish?.empty(empty);
  }
  buttons.forEach(button => button.addEventListener('click', () => {
    selection = button.dataset.courseFilter;
    buttons.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    render();
  }));
  search.addEventListener('input', () => render()); sort.addEventListener('change', () => render(true));
  document.addEventListener('DOMContentLoaded', async () => {
    try {
      courses = await courseApi.enrollments();
      filters.hidden = false; tools.hidden = false; render();
    } catch {
      count.textContent = 'Courses could not be loaded. Refresh to try again.';
    }
  });
})();
