window.LandingCourses = (() => {
  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function courseCard(course) {
    const link = element('a', 'study-card');
    link.href = 'course.html?course=' + encodeURIComponent(course.id);
    const { access, price, averageRating, reviewCount } = course;
    Object.assign(link.dataset, { access, price, rating: averageRating, reviewCount });
    const panel = element('div', 'course-preview-panel');
    panel.setAttribute('aria-hidden', 'true');
    if (/programming|coding|development/i.test(course.facts?.[2])) panel.classList.add('programming');
    const meta = [course.facts?.[2], course.facts?.[0]].filter(Boolean);
    const lessons = Number.isInteger(course.lessonCount)
      ? course.lessonCount + (course.lessonCount === 1 ? ' lesson' : ' lessons') : '';
    const availability = course.enrollment === 'closed' ? 'Enrollment closed'
      : course.enrollment === 'coming-soon' ? 'Coming soon' : '';
    const details = [course.duration, course.instructor, lessons, availability].filter(Boolean);
    const body = element('div', 'card-copy');
    body.append(element('small', '', meta.join(' · ')), element('h3', '', course.title),
      element('p', '', course.intro), element('span', '', details.join(' · ')),
      element('span', 'course-type', access === 'free' ? 'Free' : 'Paid'));
    link.append(panel, body);
    decorateCourseCard(link, course.catalogueImage || course.featuredImage);
    body.append(element('strong', '', 'View course →'));
    return link;
  }

  function mount(featured, status, api) {
    if (featured.dataset.mounted) return;
    featured.dataset.mounted = 'true';
    const grid = document.querySelector('[data-catalogue]');
    const notice = document.querySelector('[data-catalogue-status]');
    const retry = document.querySelector('[data-retry]');
    async function load() {
      if (retry.disabled) return;
      retry.disabled = true;
      retry.hidden = true;
      status.textContent = notice.textContent = 'Loading courses…';
      try {
        const path = 'courses';
        const rows = await api.publicCourses(path);
        if (!Array.isArray(rows) || rows.some(row => !row?.id || !row.title || !['paid', 'free'].includes(row.access))) {
          api.publicRequests.delete(path);
          throw new Error('Invalid catalogue response');
        }
        const unique = [...new Map(rows.map(row => [row.id, row])).values()].slice(0, 3);
        featured.replaceChildren(...unique.map(courseCard));
        grid.replaceChildren(...unique.map(courseCard));
        status.textContent = notice.textContent = unique.length ? '' : 'No courses are published yet.';
      } catch {
        featured.replaceChildren();
        grid.replaceChildren();
        status.textContent = notice.textContent = 'Courses could not be loaded.';
        retry.hidden = false;
      } finally { retry.disabled = false; }
    }
    retry.addEventListener('click', load);
    document.querySelector('[data-catalogue-retry]')?.addEventListener('click', load);
    load();
  }
  return { mount };
})();
