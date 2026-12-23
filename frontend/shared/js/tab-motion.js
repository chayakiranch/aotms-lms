(() => {
  const groups = '.v2-tabs,.editor-tabs,.settings-nav,.chart-period-tabs,.course-status-tabs,.my-course-filters[role="group"],.purchases-filters';
  const selected = '[aria-selected="true"],[aria-pressed="true"],[aria-current]:not([aria-current="false"])';
  const mounted = new Set();
  const pending = new Set();
  let frame = 0;

  function measure(group) {
    if (!group.isConnected) {
      observer?.unobserve(group);
      mounted.delete(group);
      return;
    }
    const item = [...group.children].find(child => child.matches(selected));
    if (!item || !group.getClientRects().length || !item.getClientRects().length) {
      group.classList.remove('motion-tabs-visible');
      return;
    }
    const outer = group.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const vertical = group.classList.contains('settings-nav') && box.width > group.clientWidth * .7;
    const x = box.left - outer.left - group.clientLeft + group.scrollLeft;
    const y = box.top - outer.top - group.clientTop + group.scrollTop;
    group.classList.toggle('motion-tabs-vertical', vertical);
    group.style.setProperty('--tab-x', (x + 3) + 'px');
    group.style.setProperty('--tab-y', (vertical ? y + 6 : y + box.height - 2) + 'px');
    group.style.setProperty('--tab-width', (vertical ? 3 : Math.max(0, box.width - 6)) + 'px');
    group.style.setProperty('--tab-height', (vertical ? Math.max(0, box.height - 12) : 2) + 'px');
    group.classList.add('motion-tabs-visible');
    if (!group.classList.contains('motion-tabs-ready')) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (group.isConnected) group.classList.add('motion-tabs-ready');
      }));
    }
  }
  function schedule(group) {
    if (!group) return;
    pending.add(group);
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      const work = [...pending];
      pending.clear();
      work.forEach(measure);
    });
  }
  const observer = typeof ResizeObserver === 'function'
    ? new ResizeObserver(entries => entries.forEach(entry => schedule(entry.target))) : null;
  function mount(group) {
    if (mounted.has(group)) return;
    mounted.add(group);
    if (getComputedStyle(group).position === 'static') group.classList.add('motion-tabs-positioned');
    group.classList.add('motion-tabs');
    observer?.observe(group);
    schedule(group);
  }
  function discover(node) {
    if (!(node instanceof Element)) return;
    if (node.matches(groups)) mount(node);
    node.querySelectorAll(groups).forEach(mount);
  }
  function start() {
    discover(document.documentElement);
    new MutationObserver(records => {
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        schedule(target?.closest(groups));
        if (record.type === 'childList') {
          record.addedNodes.forEach(discover);
          for (const node of record.removedNodes) {
            if (!(node instanceof Element)) continue;
            for (const group of mounted) if (!group.isConnected) {
              observer?.unobserve(group);
              mounted.delete(group);
            }
          }
        }
      }
    }).observe(document.documentElement, {subtree:true, childList:true, attributes:true,
      attributeFilter:['aria-selected','aria-pressed','aria-current','hidden']});
    window.addEventListener('resize', () => mounted.forEach(schedule), {passive:true});
    document.fonts?.ready.then(() => mounted.forEach(schedule));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
  else start();
})();

