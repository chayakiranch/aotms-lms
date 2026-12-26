(() => {
  const checks = new Set();
  let allowed = false;
  let dialog;
  let pending;
  let resolvePending;
  let previousFocus;
  let navigationTimer;

  function isDirty() {
    return [...checks].some(check => check());
  }

  function allowNavigation() {
    allowed = true;
    clearTimeout(navigationTimer);
    navigationTimer = setTimeout(disallowNavigation, 15000);
  }

  function disallowNavigation() {
    allowed = false;
    clearTimeout(navigationTimer);
  }

  async function confirmNavigation(options = {}) {
    if (allowed || !isDirty()) return true;
    if (!await confirmChanges(options)) return false;
    allowNavigation();
    return true;
  }

  function confirmChanges(options = {}) {
    if (pending) return pending;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'unsaved-changes-dialog';
      dialog.setAttribute('aria-labelledby', 'unsaved-changes-title');
      dialog.setAttribute('aria-describedby', 'unsaved-changes-description');
      dialog.innerHTML = `
        <div class="unsaved-changes-content">
          <h2 id="unsaved-changes-title"></h2>
          <p id="unsaved-changes-description"></p>
          <form method="dialog" class="unsaved-changes-actions">
            <button type="submit" value="stay" class="unsaved-stay">Stay on page</button>
            <button type="submit" value="leave" class="unsaved-leave">Leave without saving</button>
          </form>
        </div>`;
      document.body.append(dialog);
      dialog.querySelector('form').addEventListener('submit', event => {
        event.preventDefault();
        finish(event.submitter?.value === 'leave');
      });
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        finish(false);
      });
    }
    dialog.querySelector('h2').textContent = options.title || 'Unsaved changes';
    dialog.querySelector('p').textContent = options.message || 'You have unsaved changes. If you leave this page, your changes will be lost.';
    dialog.querySelector('.unsaved-leave').textContent = options.confirmLabel || 'Leave without saving';
    dialog.returnValue = 'stay';
    previousFocus = document.activeElement;
    pending = new Promise(resolve => { resolvePending = resolve; });
    dialog.showModal();
    dialog.querySelector('.unsaved-stay').focus();
    return pending;
  }

  function finish(leave) {
    if (!resolvePending) return;
    const resolve = resolvePending;
    resolvePending = null;
    pending = null;
    dialog.close(leave ? 'leave' : 'stay');
    if (previousFocus?.isConnected) previousFocus.focus();
    resolve(leave);
  }

  window.UnsavedChanges = {
    register(check) {
      checks.add(check);
      return () => checks.delete(check);
    },
    confirm: confirmChanges,
    allowNavigation,
    disallowNavigation,
    confirmNavigation
  };

  // Browser-controlled reloads and tab closes can only use the native prompt.
  window.addEventListener('beforeunload', event => {
    if (!allowed && isDirty()) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  window.addEventListener('pageshow', disallowNavigation);

  // Capture before the portal's navigation and sign-out handlers run.
  window.addEventListener('click', async event => {
    if (allowed || !isDirty() || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href], button#logout');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    // Editor tabs are handled by the editor itself.
    if (link.hasAttribute('data-editor-tab')) return;
    if (link.tagName === 'A') {
      const target = new URL(link.href, location.href);
      if (!['http:', 'https:'].includes(target.protocol) ||
          (target.origin === location.origin && target.pathname === location.pathname &&
           target.search === location.search && target.hash)) return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const signingOut = link.matches('#adminSidebarSignout, #signOutLink, #logout');
    if (await confirmNavigation(signingOut ? {
      message:'You have unsaved changes. Signing out will discard them.',
      confirmLabel:'Sign out without saving'
    } : {})) {
      link.click();
    }
  }, true);
})();
