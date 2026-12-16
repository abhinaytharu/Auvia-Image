window.PV = window.PV || {};

window.PV.Shortcuts = (function () {
  /**
   * `event.target` is retargeted to the shadow host for listeners outside
   * the shadow tree, so a field inside the panel looks like a plain <div>.
   * `composedPath()` keeps the real element as its first entry.
   */
  function isTyping(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const target = path[0] || event.target;
    if (!target || !target.tagName) return false;

    const tag = target.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (target.isContentEditable) return true;
    return false;
  }

  function init() {
    window.addEventListener('keydown', (e) => {
      const viewer = window.PV.Viewer;
      if (!viewer) return;
      if (isTyping(e)) return;

      const key = e.key;
      const ctrl = e.ctrlKey || e.metaKey;

      if (ctrl && (key === 'z' || key === 'Z') && !e.shiftKey) {
        e.preventDefault();
        if (viewer.panelOpen === 'edit' && window.PV.EDITOR) window.PV.EDITOR.undo();
        return;
      }
      if (ctrl && ((key === 'y' || key === 'Y') || ((key === 'z' || key === 'Z') && e.shiftKey))) {
        e.preventDefault();
        if (viewer.panelOpen === 'edit' && window.PV.EDITOR) window.PV.EDITOR.redo();
        return;
      }
      if (ctrl && (key === 's' || key === 'S')) {
        e.preventDefault();
        if (viewer.panelOpen === 'edit' && window.PV.EDITOR) window.PV.EDITOR.exportImage();
        return;
      }

      if (key === 'Escape') {
        if (viewer.refs.confirm.classList.contains('show')) {
          viewer.refs.confirm.classList.remove('show');
          viewer.pendingPanel = null;
          return;
        }
        if (viewer.isFullscreen()) {
          document.exitFullscreen();
          return;
        }
        if (viewer.panelOpen) {
          viewer.requestClosePanel();
          return;
        }
        return;
      }

      if (key === 'f' || key === 'F') {
        viewer.toggleFullscreen();
        return;
      }

      if (key === 'o' || key === 'O') {
        // Open an image from this computer.
        viewer.openLocalFile();
        return;
      }

      if (key === '+' || key === '=') {
        const stage = viewer.refs.stage;
        const [w, h] = viewer.displaySize();
        window.PV.Transform.applyWheel(viewer.view, stage.clientWidth / 2, stage.clientHeight / 2, -100, stage.clientWidth, stage.clientHeight, w, h);
        viewer.userAdjusted = true;
        viewer.applyTransform();
        return;
      }
      if (key === '-' || key === '_') {
        const stage = viewer.refs.stage;
        const [w, h] = viewer.displaySize();
        window.PV.Transform.applyWheel(viewer.view, stage.clientWidth / 2, stage.clientHeight / 2, 100, stage.clientWidth, stage.clientHeight, w, h);
        viewer.userAdjusted = true;
        viewer.applyTransform();
        return;
      }
      if (key === '0') {
        viewer.fitToStage();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
  return { init };
})();
