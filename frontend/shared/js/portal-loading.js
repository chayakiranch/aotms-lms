(() => {
  const page = location.pathname.split('/').pop().replace(/\.html$/, '');
  const isAdmin = location.pathname.includes('/admin/');
  const loading = /^\s*(?:loading\b|checking\b|getting the course details)/i;
  const skeletons = new Set();
  const contentTargets = isAdmin ? {
    course:'#course-editor', courses:'#listing', categories:'#listing',
    certificates:'#listing', grading:'#listing', moderation:'#listing',
    orders:'#listing', learners:'#learner-list', 'learner-log':'#log-table',
    coupons:'#content', plans:'#content'
  } : {
    certificates:'#certificateGrid', 'my-courses':'.learning-list',
    'my-results':'#resultList', 'study-planner':'#planContent',
    dashboard:'[data-dashboard-courses]'
  };
  function reveal(skeleton) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const target = skeleton.classList.contains('sk-empty-sibling')
      ? skeleton.previousElementSibling : document.querySelector(contentTargets[page] || ':not(*)');
    if (!target || target.hidden || !target.getClientRects().length ||
        !target.childElementCount || typeof target.animate !== 'function') return;
    target.getAnimations().forEach(animation => {
      if (animation.id === 'portal-content-reveal') animation.cancel();
    });
    const animation = target.animate([{opacity:.82},{opacity:1}], {duration:160, easing:'ease-out'});
    animation.id = 'portal-content-reveal';
  }
  function update(skeleton) {
    const previous = skeleton.previousElementSibling;
    const kind = skeleton.dataset.skeletonKind;
    if (!kind) return;
    let active = false;
    if (skeleton.classList.contains('sk-empty-sibling')) {
      active = Boolean(previous && previous.childElementCount === 0 && !previous.hidden);
    } else if (isAdmin && page === 'course' && kind === 'editor') {
      const editor = document.getElementById('course-editor');
      active = Boolean(editor?.hidden && previous?.dataset.state !== 'error');
      if (previous?.dataset.state === 'error') {
        previous.classList.remove('sr-only', 'portal-loading-state');
      }
    } else if (previous) {
      active = !previous.hidden && loading.test(previous.textContent);
      previous.classList.toggle('portal-loading-state', active);
    }
    const wasActive = skeleton.dataset.active === 'true';
    skeleton.dataset.active = String(active);
    if (wasActive && !active) requestAnimationFrame(() => reveal(skeleton));
  }
  function mount(skeleton) {
    if (skeletons.has(skeleton)) return;
    skeletons.add(skeleton);
    skeleton.setAttribute('aria-hidden', 'true');
    let kind = skeleton.dataset.skeletonKind;
    if (isAdmin && page === 'course' && kind === 'editor') {
      const tab = new URLSearchParams(location.search).get('tab');
      kind = ({curriculum:'curriculum', pricing:'pricing', questions:'questions',
        learners:'editor-learners', reviews:'questions', 'student-qa':'questions',
        announcements:'questions'})[tab] || kind;
    }
    skeleton.innerHTML = window.portalSkeletonTemplates.build(kind, page);
    update(skeleton);
  }
  function scan() {
    document.querySelectorAll('.portal-layout-skeleton[data-skeleton-kind]').forEach(mount);
    for (const skeleton of skeletons) {
      if (!skeleton.isConnected) { skeletons.delete(skeleton); continue; }
      update(skeleton);
    }
  }
  // Only declared layout placeholders are managed. Form feedback and small status
  // messages retain their normal appearance and never acquire a page-sized skeleton.
  let scheduled = false;
  const observer = new MutationObserver(records => {
    if (records.some(record => {
      const element = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      return !element?.closest('.portal-layout-skeleton');
    }) && !scheduled) {
      scheduled = true;
      queueMicrotask(() => { scheduled = false; scan(); });
    }
  });
  observer.observe(document.documentElement, {
    subtree:true, childList:true, characterData:true, attributes:true,
    attributeFilter:['hidden','data-state']
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan, {once:true});
  else scan();
})();
