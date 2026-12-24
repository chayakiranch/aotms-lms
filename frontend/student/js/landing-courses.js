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
    const retries = [...document.querySelectorAll('[data-retry], [data-catalogue-retry]')];
    async function load() {
      if (retries.some(button => button.disabled)) return;
      retries.forEach(button => { button.disabled = true; button.hidden = true; });
      status.textContent = notice.textContent = 'Loading courses…';
      try {
        const config = await api.request('platform/landing-courses').catch(() => ({ featured: [], explore: [] }));
        const featuredIds = Array.isArray(config.featured) ? config.featured : [];
        const exploreIds = Array.isArray(config.explore) ? config.explore : [];
        const requested = new Set([...featuredIds, ...exploreIds].filter(Boolean));
        const rows = [];
        for (let offset = 0; ; offset += 100) {
          const page = await api.publicCourses('courses?limit=100&offset=' + offset);
          if (!Array.isArray(page)) throw new Error('Invalid catalogue response');
          rows.push(...page);
          for (const row of page) requested.delete(row.id);
          if (page.length < 100 || !requested.size) break;
        }
        if (!Array.isArray(rows) || rows.some(row => !row?.id || !row.title || !['paid', 'free'].includes(row.access))) {
          throw new Error('Invalid catalogue response');
        }
        const unique = [...new Map(rows.map(row => [row.id, row])).values()];
        const byId = new Map(unique.map(row => [row.id, row]));
        const reserved = new Set();
        function selected(ids) {
          return Array.from({ length: 3 }, (_, index) => {
            const id = ids[index];
            if (!byId.has(id) || reserved.has(id)) return null;
            reserved.add(id);
            return byId.get(id);
          });
        }
        const featuredRows = selected(featuredIds);
        const exploreRows = selected(exploreIds);
        const ranked = [...unique.filter(row => row.featured), ...unique.filter(row => !row.featured)];
        function fill(target, candidates) {
          for (let index = 0; index < target.length; index++) {
            if (target[index]) continue;
            const row = candidates.find(candidate => !reserved.has(candidate.id));
            if (!row) break;
            reserved.add(row.id);
            target[index] = row;
          }
        }
        fill(featuredRows, ranked);
        fill(exploreRows, unique);
        featured.replaceChildren(...featuredRows.filter(Boolean).map(courseCard));
        grid.replaceChildren(...exploreRows.filter(Boolean).map(courseCard));
        status.textContent = featuredRows.some(Boolean) ? '' : 'No courses are published yet.';
        notice.textContent = exploreRows.some(Boolean) ? '' : unique.length ? 'Browse all courses to see the full catalogue.' : 'No courses are published yet.';
      } catch {
        featured.replaceChildren();
        grid.replaceChildren();
        status.textContent = notice.textContent = 'Courses could not be loaded.';
        retries.forEach(button => { button.hidden = false; });
      } finally { retries.forEach(button => { button.disabled = false; }); }
    }
    retries.forEach(button => button.addEventListener('click', load));
    load();
  }
  return { mount };
})();
