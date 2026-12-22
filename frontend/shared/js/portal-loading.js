(() => {
  const selector = '[role="status"], #plannerSummary, #courseStatus, #certificateEmpty, [data-dashboard-course-status]';
  const loading = /^\s*(?:loading(?:\b|…)|checking(?:\b|…)|getting the course details)/i;
  const page = location.pathname.split('/').pop().replace('.html','');
  const isAdmin = location.pathname.includes('/admin/');
  const adminKinds = {course:'editor',courses:'courses',learners:'learners','learner-log':'audit',audit:'audit',categories:'category',settings:'settings',plans:'table',coupons:'table',orders:'table',grading:'table',moderation:'table',certificates:'table',index:'small'};
  const studentKinds = {dashboard:'list',courses:'cards',course:'course-info',learning:'classroom','study-planner':'planner',certificates:'cards','my-courses':'list','my-results':'list','my-purchases':'table',settings:'settings','course-discussion':'audit',checkout:'course-info',compiler:'small'};
  function kindFor(node) {
    if (node.id === 'plannerSummary') return 'small';
    if (isAdmin && page==='course') {
      const tab = new URLSearchParams(location.search).get('tab');
      return ({curriculum:'curriculum',pricing:'pricing',questions:'questions',learners:'editor-learners'})[tab] || 'editor';
    }
    return (isAdmin ? adminKinds : studentKinds)[page] || 'small';
  }
  function refresh(node) {
    if (!(node instanceof Element) || !node.matches(selector) || node.closest('.student-session-loading')) return;
    const active = loading.test(node.textContent) && !node.hidden && !node.classList.contains('sr-only');
    node.classList.toggle('portal-loading-state', active);
    if (!active) return;
    const kind = kindFor(node);
    let skeleton = node.nextElementSibling;
    if (!skeleton?.classList.contains('portal-layout-skeleton')) {
      skeleton = document.createElement('div');
      skeleton.className = 'portal-layout-skeleton';
      skeleton.setAttribute('aria-hidden','true');
      node.after(skeleton);
    }
    if (skeleton.dataset.skeletonKind !== kind) {
      skeleton.dataset.skeletonKind = kind;
      skeleton.innerHTML = window.portalSkeletonTemplates[kind] || window.portalSkeletonTemplates.small;
    }
  }
  function scan(node) {
    if (!(node instanceof Element)) return;
    refresh(node);
    node.querySelectorAll(selector).forEach(refresh);
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      const target = record.target.nodeType === Node.TEXT_NODE ? record.target.parentElement : record.target;
      if (target instanceof Element) refresh(target.closest(selector) || target);
      for (const node of record.addedNodes) scan(node);
    }
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true});
  document.addEventListener('DOMContentLoaded',()=>scan(document.body),{once:true});
})();