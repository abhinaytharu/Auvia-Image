window.PV = window.PV || {};

window.PV.Viewer = {
  shadow: null,
  root: null,
  sourceUrl: '',
  originalImg: null,
  data: null,
  view: { scale: 1, x: 0, y: 0 },
  viewRotation: 0,
  panelOpen: null,
  pendingPanel: null,
  editDirty: false,
  userAdjusted: false,
  dragging: false,
  lastX: 0,
  lastY: 0,
  refs: {},
  resizeObserver: null,

  init(shadow, sourceUrl, originalImg) {
    this.shadow = shadow;
    this.sourceUrl = sourceUrl;
    this.originalImg = originalImg;

    const root = document.createElement('div');
    root.className = 'pv-root';
    root.innerHTML = `
      <div class="pv-backdrop" id="backdrop"></div>
      ${window.PV.Bars.markup()}
      <div class="pv-stage" id="stage">
        <div class="pv-canvas-wrap" id="canvasWrap">
          <img id="viewImg" alt="">
        </div>
        <div class="pv-crop-layer" id="cropLayer" hidden></div>
      </div>
      ${window.PV.Panels.markup()}
      <div class="pv-error" id="error"><div></div></div>
    `;
    shadow.appendChild(root);
    this.root = root;

    this.refs = {
      backdrop: root.querySelector('#backdrop'),
      fileName: root.querySelector('#fileName'),
      fileInfo: root.querySelector('#fileInfo'),
      stage: root.querySelector('#stage'),
      canvasWrap: root.querySelector('#canvasWrap'),
      viewImg: root.querySelector('#viewImg'),
      cropLayer: root.querySelector('#cropLayer'),
      panel: root.querySelector('#panel'),
      panelHeader: root.querySelector('#panelHeader'),
      panelBody: root.querySelector('#panelBody'),
      scrim: root.querySelector('#scrim'),
      error: root.querySelector('#error'),
      zoomLabel: root.querySelector('#zoomLabel'),
      confirm: root.querySelector('#confirm')
    };
    // Dragging the image has to pan it. Without this the browser starts a
    // native drag-and-drop that copies the image and cancels the pan.
    this.refs.viewImg.draggable = false;

    this.bindEvents();
    this.observeStage();
    this.watchFullscreen();
    this.loadImage();
  },

  /** Follow the browser into and out of fullscreen. */
  watchFullscreen() {
    document.addEventListener('fullscreenchange', () => {
      this.setFullscreenState(this.isFullscreen());
    });
  },

  async loadImage() {
    try {
      const data = await window.PV.ImageLoader.load(this.sourceUrl);
      this.applyData(data, this.sourceUrl);
    } catch (e) {
      this.showError('Could not load image.');
    }
  },

  /** Show a loaded image and reset the view for it. */
  applyData(data, displayUrl) {
    if (data.error) {
      this.showError(data.error);
      return;
    }

    // A new image means the old edits are gone.
    this.forceClosePanel();
    this.viewRotation = 0;
    this.data = data;
    this.sourceUrl = displayUrl;

    const img = this.refs.viewImg;
    const update = () => {
      if (!img.naturalWidth) {
        img.width = 800;
        img.height = 600;
      }
      this.refs.backdrop.style.backgroundImage = `url("${String(displayUrl).replace(/"/g, '\\"')}")`;
      this.refs.fileName.textContent = data.name || 'Image';
      const mime = (data.mimeType || '').split('/')[1] || 'IMAGE';
      this.refs.fileInfo.textContent = `${mime.toUpperCase()}  ${img.naturalWidth} x ${img.naturalHeight}`;

      const editBtn = this.root.querySelector('[data-action="edit"]');
      if (!data.editable) {
        editBtn.title = data.editReason || 'Editing unavailable for this image';
        editBtn.style.opacity = '0.5';
      } else {
        editBtn.title = '';
        editBtn.style.opacity = '';
      }

      this.fitToStage();
    };
    img.onload = update;
    img.onerror = () => this.showError('Could not display image.');

    if (img.getAttribute('src') === displayUrl) {
      // It is the same image, so the browser will not fire load again.
      update();
    } else {
      img.src = displayUrl;
    }
  },

  /**
   * Open an image from this computer.
   *
   * When the photo on screen is a local file it is opened directly: the
   * extension tries to read that very file so it becomes editable without
   * going through a file picker. If it cannot be read, the picker opens as
   * a fallback.
   */
  openLocalFile() {
    if (/^file:/i.test(this.sourceUrl || '')) {
      this.reopenCurrentImage();
      return;
    }
    this.pickLocalFile();
  },

  /** Re-read the photo on screen, which makes a local file editable. */
  async reopenCurrentImage() {
    const src = this.sourceUrl;
    try {
      const data = await window.PV.ImageLoader.load(src);
      if (data.editable) {
        this.applyData(data, src);
        return;
      }
    } catch (e) {
      // Fall through to the picker.
    }
    this.pickLocalFile();
  },

  /** Ask the user for a file. The bytes come straight from the browser, so
   *  the image is editable without any permission. */
  pickLocalFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    document.body.appendChild(input);

    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      input.remove();
      if (file) this.showFile(file);
    });
    input.click();
  },

  async showFile(file) {
    try {
      const buffer = await file.arrayBuffer();
      const data = await window.PV.ImageLoader.loadBytes(buffer, file.name, file.type);
      if (data.error) {
        this.showError(data.error);
        return;
      }
      const blob = new Blob([buffer], { type: data.mimeType });
      this.applyData(data, URL.createObjectURL(blob));
    } catch (e) {
      console.error('[PV] could not read the file', e);
      this.showError('Could not read that file.');
    }
  },

  /** Size of the content currently shown: the editor canvas wins over the <img>. */
  contentSize() {
    const editor = window.PV.EDITOR;
    if (editor && editor.active && editor.baseCanvas) {
      return [editor.baseCanvas.width, editor.baseCanvas.height];
    }
    const img = this.refs.viewImg;
    return [img.naturalWidth || 800, img.naturalHeight || 600];
  },

  /** Size of the content as displayed, i.e. after the view rotation. */
  displaySize() {
    const [w, h] = this.contentSize();
    if (this.viewRotation % 180 === 0) return [w, h];
    return [h, w];
  },

  /**
   * Keep the wrap's layout box equal to the content's size. The wrap is the
   * flex item that the stage centres, so a wrong box size shifts the image
   * off-centre and breaks every coordinate calculation that follows.
   */
  syncContentSize() {
    const [w, h] = this.contentSize();
    const wrap = this.refs.canvasWrap;
    const width = w + 'px';
    const height = h + 'px';
    if (wrap.style.width !== width) wrap.style.width = width;
    if (wrap.style.height !== height) wrap.style.height = height;
  },

  fitToStage() {
    const [w, h] = this.displaySize();
    window.PV.Transform.setFit(
      this.view,
      this.refs.stage.clientWidth,
      this.refs.stage.clientHeight,
      w,
      h
    );
    this.userAdjusted = false;
    this.applyTransform();
  },

  applyTransform() {
    this.syncContentSize();
    const [w, h] = this.displaySize();
    const stage = this.refs.stage;
    const transform = `translate(${this.view.x}px, ${this.view.y}px) scale(${this.view.scale}) rotate(${this.viewRotation}deg)`;
    this.refs.canvasWrap.style.transform = transform;
    this.updateCursor(w, h);
    this.updateZoomLabel();
    if (window.PV.Crop && window.PV.EDITOR && window.PV.EDITOR.active) {
      window.PV.Crop.update(window.PV.EDITOR);
    }
  },

  /** grab when the image can be panned, else default. */
  updateCursor(w, h) {
    const stage = this.refs.stage;
    if (this.dragging) {
      stage.style.cursor = 'grabbing';
      return;
    }

    if (w === undefined) {
      const size = this.displaySize();
      w = size[0];
      h = size[1];
    }
    const fit = window.PV.Transform.fitScale(stage.clientWidth, stage.clientHeight, w, h);
    stage.style.cursor = this.view.scale > fit + 0.001 ? 'grab' : 'default';
  },

  /**
   * The zoom readout is relative to the fitted view, so the photo as it
   * opens reads 100%. Zooming in then counts up from there.
   */
  updateZoomLabel() {
    const [w, h] = this.displaySize();
    const stage = this.refs.stage;
    const fit = window.PV.Transform.fitScale(stage.clientWidth, stage.clientHeight, w, h);
    const percent = fit > 0 ? Math.round((this.view.scale / fit) * 100) : 100;
    this.refs.zoomLabel.textContent = percent + '%';
  },

  /** Re-fit the photo when the stage changes size. */
  onStageResize() {
    const [w, h] = this.displaySize();
    const stage = this.refs.stage;
    if (!this.userAdjusted) {
      window.PV.Transform.setFit(this.view, stage.clientWidth, stage.clientHeight, w, h);
    } else {
      window.PV.Transform.clampPan(this.view, stage.clientWidth, stage.clientHeight, w, h);
    }
    this.applyTransform();
  },

  /** Re-fit (or just clamp) whenever the stage changes size. */
  observeStage() {
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver(() => this.onStageResize());
    this.resizeObserver.observe(this.refs.stage);
  },

  bindEvents() {
    const root = this.root;
    const stage = this.refs.stage;

    // One delegated listener handles every button, including the zoom label.
    // (A second, direct listener used to be bound to the zoom label as well,
    // which fired zoomLabelClick twice and cancelled itself out.)
    root.addEventListener('click', (e) => {
      const target = e.target;
      if (!target || typeof target.closest !== 'function') return;

      const btn = target.closest('[data-action]');
      if (btn) {
        const action = btn.getAttribute('data-action');
        if (action === 'edit') this.togglePanel('edit');
        if (action === 'rotate') this.rotateView();
        if (action === 'properties') this.togglePanel('properties');
        if (action === 'fullscreen') this.toggleFullscreen();
        return;
      }

      if (target.closest('#zoomLabel')) {
        this.zoomLabelClick();
      }
    });

    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const [w, h] = this.displaySize();
      window.PV.Transform.applyWheel(
        this.view,
        e.clientX - rect.left,
        e.clientY - rect.top,
        e.deltaY,
        stage.clientWidth,
        stage.clientHeight,
        w,
        h
      );
      this.userAdjusted = true;
      this.applyTransform();
    }, { passive: false });

    // A native drag would copy the image out of the viewer instead of
    // panning it, so it is suppressed for the whole overlay.
    root.addEventListener('dragstart', (e) => {
      e.preventDefault();
    });

    stage.addEventListener('pointerdown', (e) => {
      // The crop rectangle owns its own drag.
      if (e.target && e.target.closest && e.target.closest('.pv-crop-layer')) return;

      // The middle button always pans, even while the editor is open.
      if (e.button !== 1) {
        const [w, h] = this.displaySize();
        const fit = window.PV.Transform.fitScale(stage.clientWidth, stage.clientHeight, w, h);
        if (this.view.scale <= fit + 0.001) return;
      }

      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      stage.setPointerCapture(e.pointerId);
      this.updateCursor();
    });
    stage.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.view.x += dx;
      this.view.y += dy;
      const [w, h] = this.displaySize();
      window.PV.Transform.clampPan(this.view, stage.clientWidth, stage.clientHeight, w, h);
      this.userAdjusted = true;
      this.applyTransform();
    });
    const endDrag = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.updateCursor();
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    stage.addEventListener('dblclick', () => {
      const [w, h] = this.displaySize();
      const fit = window.PV.Transform.fitScale(stage.clientWidth, stage.clientHeight, w, h);
      if (Math.abs(this.view.scale - fit) < 0.01) {
        window.PV.Transform.setActual(this.view);
        this.userAdjusted = true;
      } else {
        window.PV.Transform.setFit(this.view, stage.clientWidth, stage.clientHeight, w, h);
        this.userAdjusted = false;
      }
      this.applyTransform();
    });

    this.refs.scrim.addEventListener('click', () => this.closePanel());
    this.refs.confirm.querySelector('#confirmCancel').addEventListener('click', () => {
      this.refs.confirm.classList.remove('show');
      this.pendingPanel = null;
    });
    this.refs.confirm.querySelector('#confirmDiscard').addEventListener('click', () => {
      this.refs.confirm.classList.remove('show');
      const next = this.pendingPanel;
      this.pendingPanel = null;
      this.forceClosePanel();
      if (next) this.openPanel(next);
    });

    window.addEventListener('resize', () => {
      const [w, h] = this.displaySize();
      window.PV.Transform.clampPan(this.view, stage.clientWidth, stage.clientHeight, w, h);
      this.applyTransform();
    });

    window.addEventListener('beforeunload', (e) => {
      if (!this.editDirty) return;
      e.preventDefault();
      e.returnValue = '';
    });
  },

  rotateView() {
    // While the editor is open the toolbar must rotate the pixels, not the
    // view, otherwise the overlay canvas and the base canvas fall apart.
    if (window.PV.EDITOR && window.PV.EDITOR.active) {
      window.PV.EDITOR.rotateCanvas(90);
      return;
    }
    this.viewRotation = (this.viewRotation + 90) % 360;
    this.fitToStage();
  },

  zoomLabelClick() {
    const [w, h] = this.displaySize();
    if (Math.abs(this.view.scale - 1) < 0.01) {
      window.PV.Transform.setFit(this.view, this.refs.stage.clientWidth, this.refs.stage.clientHeight, w, h);
      this.userAdjusted = false;
    } else {
      window.PV.Transform.setActual(this.view);
      this.userAdjusted = true;
    }
    this.applyTransform();
  },

  togglePanel(name) {
    window.PV.Panels.toggle(this, name);
  },

  openPanel(name) {
    window.PV.Panels.open(this, name);
  },

  requestClosePanel() {
    window.PV.Panels.requestClose(this);
  },

  forceClosePanel() {
    window.PV.Panels.forceClose(this);
  },

  closePanel() {
    window.PV.Panels.close(this);
  },

  /**
   * `document.fullscreenElement` reports the shadow *host* when the full
   * screen element lives inside a shadow tree, so comparing it with the
   * shadow child never matches.
   */
  isFullscreen() {
    return !!document.fullscreenElement;
  },

  /**
   * The whole document goes fullscreen, not just the viewer, so nothing of
   * the page underneath can show through and the browser chrome is hidden.
   */
  toggleFullscreen() {
    if (this.isFullscreen()) {
      document.exitFullscreen();
    } else {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  },

  /**
   * Fullscreen is for looking at the photo, so the bars and the panel get
   * out of the way.
   */
  setFullscreenState(on) {
    this.root.classList.toggle('pv-fullscreen', !!on);
    this.updateCursor();
    // The stage has just changed size, so the photo is re-fitted to the new
    // space right away. The observer would do this too, but it only fires on
    // the next frame - and not at all in a hidden tab.
    this.onStageResize();
  },

  showError(message) {
    const el = this.refs.error;
    el.querySelector('div').textContent = message;
    el.classList.add('show');
  },

  setEditDirty(value) {
    this.editDirty = !!value;
  }
};
