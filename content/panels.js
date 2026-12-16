window.PV = window.PV || {};

/**
 * The side panel: markup, opening/closing, and the "discard unsaved edits"
 * confirmation. The panel state lives on the viewer; this module only
 * manipulates it.
 */
window.PV.Panels = {
  markup() {
    return `
      <aside class="pv-panel" id="panel">
        <div class="pv-panel-header" id="panelHeader">Panel</div>
        <div class="pv-panel-body" id="panelBody"></div>
      </aside>
      <div class="pv-scrim" id="scrim"></div>
      <div class="pv-confirm" id="confirm">
        <div class="pv-confirm-box">
          <div>Discard unsaved edits?</div>
          <div class="pv-confirm-actions">
            <button class="pv-btn" id="confirmCancel">Cancel</button>
            <button class="pv-btn" id="confirmDiscard">Discard</button>
          </div>
        </div>
      </div>
    `;
  },

  toggle(viewer, name) {
    if (viewer.panelOpen === name) {
      this.requestClose(viewer);
      return;
    }
    if (viewer.panelOpen === 'edit' && viewer.editDirty) {
      viewer.pendingPanel = name;
      viewer.refs.confirm.classList.add('show');
      return;
    }
    // Switching panels must tear the previous one down first, otherwise the
    // editor's canvas stays stacked over the image.
    this.forceClose(viewer);
    this.open(viewer, name);
  },

  open(viewer, name) {
    viewer.panelOpen = name;
    viewer.refs.panel.classList.add('open');
    viewer.root.classList.add('panel-open');
    if (window.innerWidth <= 768) viewer.refs.scrim.classList.add('show');
    viewer.refs.panelHeader.textContent = name === 'edit' ? 'Edit' : 'Properties';

    if (name === 'edit') {
      if (!viewer.data || !viewer.data.editable) {
        const body = viewer.refs.panelBody;
        body.innerHTML = '';
        const note = document.createElement('div');
        note.textContent = (viewer.data && viewer.data.editReason) ||
          'Editing is unavailable for this image.';
        body.appendChild(note);
        return;
      }
      if (window.PV.EDITOR) {
        Promise.resolve(window.PV.EDITOR.open(viewer.refs.panelBody, viewer)).catch((err) => {
          console.error('[PV] editor failed to open', err);
          viewer.refs.panelBody.innerHTML = '<div>Could not start the editor for this image.</div>';
        });
      }
    } else if (name === 'properties') {
      if (window.PV.Properties) {
        window.PV.Properties.render(viewer.refs.panelBody, viewer.data);
      }
    }
  },

  requestClose(viewer) {
    if (viewer.panelOpen === 'edit' && viewer.editDirty) {
      viewer.refs.confirm.classList.add('show');
      return;
    }
    this.forceClose(viewer);
  },

  forceClose(viewer) {
    viewer.panelOpen = null;
    viewer.pendingPanel = null;
    viewer.refs.panel.classList.remove('open');
    viewer.root.classList.remove('panel-open');
    viewer.refs.scrim.classList.remove('show');
    if (window.PV.EDITOR && typeof window.PV.EDITOR.close === 'function') {
      window.PV.EDITOR.close();
    }
  },

  close(viewer) {
    this.requestClose(viewer);
  }
};
