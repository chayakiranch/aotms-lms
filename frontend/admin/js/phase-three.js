(() => {
  let notice, undoButton, action;
  function offerUndo(text, undo) {
    action = undo;
    if (!notice) {
      notice = document.createElement('aside');
      notice.className = 'admin-undo-notice';
      const label = document.createElement('span');
      label.className = 'admin-undo-label';
      label.setAttribute('role','status');
      undoButton = document.createElement('button');
      undoButton.type = 'button'; undoButton.textContent = 'Undo';
      const dismiss = document.createElement('button');
      dismiss.type = 'button'; dismiss.textContent = 'Dismiss';
      dismiss.addEventListener('click', () => { notice.hidden = true; action = null; });
      undoButton.addEventListener('click', async () => {
        if (!action) return;
        const current = action;
        undoButton.disabled = true;
        try {
          await current();
          if (action === current) { notice.hidden = true; action = null; }
        } catch (error) {
          label.textContent = error.message || 'Could not undo this change.';
        } finally { undoButton.disabled = false; }
      });
      notice.append(label,undoButton,dismiss);
      document.body.append(notice);
    }
    notice.querySelector('.admin-undo-label').textContent = text;
    notice.hidden = false;
  }
  function takeDraftItem(items, index) {
    const nextId = items[index + 1]?.id;
    const [item] = items.splice(index,1);
    return () => {
      if (items.some(entry => entry.id === item.id)) return;
      const next = items.findIndex(entry => entry.id === nextId);
      items.splice(next < 0 ? Math.min(index,items.length) : next,0,item);
    };
  }
  window.adminPhaseThree = {offerUndo, takeDraftItem};

  function setupFormatting() {
    const editor = document.getElementById('rte-editor');
    if (!editor) return;
    const toolbar = document.createElement('div');
    toolbar.className = 'selection-format-toolbar';
    toolbar.setAttribute('role','toolbar');
    toolbar.setAttribute('aria-label','Selected text formatting');
    toolbar.hidden = true;
    let range = null;
    for (const [label, command] of [['Bold','bold'],['Italic','italic'],['Underline','underline']]) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = label;
      button.addEventListener('pointerdown', event => event.preventDefault());
      button.addEventListener('click', () => {
        if (!range || !editor.contains(range.commonAncestorContainer) || editor.contentEditable === 'false') return;
        editor.focus();
        const selection = window.getSelection();
        selection.removeAllRanges(); selection.addRange(range);
        document.execCommand(command, false, null);
        editor.dispatchEvent(new Event('input',{bubbles:true}));
      });
      toolbar.append(button);
    }
    document.body.append(toolbar);
    function position() {
      const selection = window.getSelection();
      if (editor.hidden || editor.contentEditable === 'false' || !selection?.rangeCount ||
          selection.isCollapsed || !editor.contains(selection.getRangeAt(0).commonAncestorContainer)) {
        if (!toolbar.contains(document.activeElement)) { toolbar.hidden = true; range = null; }
        return;
      }
      range = selection.getRangeAt(0).cloneRange();
      const box = range.getBoundingClientRect();
      if (!box.width && !box.height) { toolbar.hidden = true; return; }
      toolbar.hidden = false;
      const width = toolbar.offsetWidth, height = toolbar.offsetHeight;
      toolbar.style.left = Math.max(8,Math.min(innerWidth-width-8,box.left+box.width/2-width/2))+'px';
      toolbar.style.top = Math.max(8,box.top-height-8)+'px';
    }
    document.addEventListener('selectionchange',position);
    window.addEventListener('scroll',position,{passive:true,capture:true});
    window.addEventListener('resize',position,{passive:true});
    document.addEventListener('focusin', event => {
      if (!toolbar.contains(event.target) && !editor.contains(event.target)) { toolbar.hidden = true; range = null; }
    });
    toolbar.addEventListener('keydown', event => {
      if (event.key === 'Escape') { toolbar.hidden = true; editor.focus(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',setupFormatting,{once:true});
  else setupFormatting();
})();
