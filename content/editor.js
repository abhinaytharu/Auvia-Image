window.PV = window.PV || {};

/**
 * The editor. It owns the state and the canvas plumbing; the individual
 * tools live in their own modules:
 *
 *   PV.Adjustments  filter engine
 *   PV.Crop         crop tool
 *   PV.Export       exporting the result
 */
window.PV.EDITOR = {
  viewer: null,
  panelBody: null,
  baseCanvas: null,
  baseCtx: null,
  data: null,
  sourceUrl: '',
  filterState: window.PV.Adjustments.defaults(),
  crop: null,
  cropUI: null,
  cropAspect: 0,
  history: null,
  dirty: false,
  active: false,
  savedViewRotation: 0,
  pixelSource: null,
  pixelBurst: null,
  pixelTimer: null,
  adjustToken: 0,

  async open(panelBody, viewer) {
    this.viewer = viewer;
    this.panelBody = panelBody;
    this.data = viewer.data;
    this.sourceUrl = viewer.sourceUrl;
    this.history = new window.PV.History(30);

    // The toolbar rotation is a preview transform. Bake it into the pixels so
    // the editor works in a single upright coordinate system, and put it back
    // when the editor is closed again.
    this.savedViewRotation = viewer.viewRotation;

    const wrap = viewer.refs.canvasWrap;
    const viewImg = viewer.refs.viewImg;
    viewImg.style.display = 'none';

    this.baseCanvas = document.createElement('canvas');
    this.baseCanvas.style.zIndex = '1';
    wrap.insertBefore(this.baseCanvas, wrap.firstChild);

    await this.initBaseCanvas();

    if (this.savedViewRotation) {
      this.performRotate(this.savedViewRotation);
      viewer.viewRotation = 0;
    }

    this.active = true;
    this.renderPanel();
    this.bindPanelEvents();
    this.updateHistoryButtons();
    this.syncViewerSize();
  },

  async initBaseCanvas() {
    // Either a decoded bitmap or an <img> that holds the decoded bytes.
    // Both are same-origin, so the canvas is not tainted and the pixels
    // can be read back for crop, rotate and undo.
    const source = this.data.bitmap || this.data.fallbackImg;

    if (!source) {
      throw new Error('the image could not be decoded for editing');
    }

    const width = source.naturalWidth || source.width || 0;
    const height = source.naturalHeight || source.height || 0;
    if (!width || !height) {
      throw new Error('the image has no intrinsic size');
    }

    this.baseCanvas.width = width;
    this.baseCanvas.height = height;
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.baseCtx.drawImage(source, 0, 0);

    this.applyFilterStyle();
  },

  /** Push the canvas size back to the viewer so the wrap stays correctly sized. */
  syncViewerSize() {
    if (!this.viewer) return;
    this.viewer.applyTransform();
  },

  bakeFilter() {
    window.PV.Adjustments.bake(this);
  },

  applyFilterStyle() {
    window.PV.Adjustments.applyStyle(this.baseCanvas, this.filterState);
  },

  filterString() {
    return window.PV.Adjustments.filterString(this.filterState);
  },

  renderPanel() {
    const sections = [
      ['Crop', this.cropSection()],
      ['Rotate / Flip', this.rotateSection()],
      ['Resize', this.resizeSection()],
      ['Adjust', this.adjustSection(['brightness', 'contrast', 'saturation'])],
      ['Color', this.adjustSection(['hue', 'temperature'])],
      ['Light', this.adjustSection(['exposure', 'shadows', 'highlights'])],
      ['Reset', this.historySection()],
      ['Export / Save as', this.exportSection()]
    ];

    this.panelBody.innerHTML = sections.map(([title, body]) => `
      <div class="pv-section" data-section="${title}">
        <button class="pv-section-title">${title}</button>
        <div class="pv-section-body">${body}</div>
      </div>
    `).join('');

    const first = this.panelBody.querySelector('.pv-section');
    if (first) first.classList.add('open');

    // The native selects stay in the DOM, they just get a modern face.
    if (window.PV.Dropdown) window.PV.Dropdown.enhanceAll(this.panelBody);
  },

  sectionToggle() {
    this.panelBody.querySelectorAll('.pv-section-title').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = btn.parentElement;
        sec.classList.toggle('open');
      });
    });
  },

  bindPanelEvents() {
    this.sectionToggle();

    // Crop
    this.bindButton('#cropStart', () => window.PV.Crop.start(this));
    this.bindButton('#cropApply', () => window.PV.Crop.apply(this));
    this.bindButton('#cropCancel', () => window.PV.Crop.teardown(this));
    const aspect = this.panelBody.querySelector('#cropAspect');
    if (aspect) aspect.addEventListener('change', () => window.PV.Crop.setAspect(this, aspect.value));

    // Rotate/flip
    this.bindButton('#rotateLeft', () => this.rotateCanvas(-90));
    this.bindButton('#rotateRight', () => this.rotateCanvas(90));
    this.bindButton('#flipH', () => this.flipCanvas('h'));
    this.bindButton('#flipV', () => this.flipCanvas('v'));

    // Resize
    const resizeApply = this.panelBody.querySelector('#resizeApply');
    if (resizeApply) resizeApply.addEventListener('click', () => this.applyResize());
    const lock = this.panelBody.querySelector('#resizeLock');
    if (lock) {
      const wInput = this.panelBody.querySelector('#resizeW');
      const hInput = this.panelBody.querySelector('#resizeH');
      wInput.addEventListener('input', () => {
        if (lock.checked) {
          const ratio = this.baseCanvas.width / this.baseCanvas.height;
          hInput.value = Math.round(Number(wInput.value) / ratio);
        }
      });
    }

    // Sliders
    this.panelBody.querySelectorAll('input[type="range"][data-key]').forEach((slider) => {
      const key = slider.getAttribute('data-key');
      const isPixel = window.PV.Adjustments.PIXEL_KEYS.indexOf(key) !== -1;
      let prevState = null;

      const capture = () => {
        prevState = JSON.stringify(this.filterState);
        // The pixels have to be snapshotted before the first change, so the
        // adjustment can be undone.
        if (isPixel && !this.pixelBurst) this.beginPixelBurst();
      };
      slider.addEventListener('pointerdown', capture);
      // Keyboard-driven changes never fire pointerdown, so capture there too.
      slider.addEventListener('keydown', () => {
        if (prevState === null) capture();
      });

      slider.addEventListener('input', () => {
        this.filterState[key] = Number(slider.value);
        if (isPixel) {
          this.schedulePixelAdjust();
        } else {
          this.applyFilterStyle();
        }
        this.markDirty();
      });

      slider.addEventListener('change', async () => {
        if (prevState === null) return;
        const prev = JSON.parse(prevState);
        prevState = null;

        if (isPixel) {
          if (this.pixelTimer) {
            clearTimeout(this.pixelTimer);
            this.pixelTimer = null;
          }
          await this.applyPixelAdjustments();

          const burst = this.pixelBurst || {
            pixels: this.baseCtx.getImageData(0, 0, this.baseCanvas.width, this.baseCanvas.height),
            ops: this.pixelOps(),
            source: this.pixelSource,
            hadSource: this.pixelSource !== null
          };
          this.pixelBurst = null;
          const after = this.baseCtx.getImageData(0, 0, this.baseCanvas.width, this.baseCanvas.height);
          const opsAfter = this.pixelOps();

          this.history.push({
            undo: () => {
              this.baseCtx.putImageData(burst.pixels, 0, 0);
              this.pixelSource = burst.hadSource ? burst.source : null;
              this.setPixelOps(burst.ops);
              this.syncSliders();
            },
            redo: () => {
              this.baseCtx.putImageData(after, 0, 0);
              this.pixelSource = burst.hadSource ? burst.source : null;
              this.setPixelOps(opsAfter);
              this.syncSliders();
            }
          });
          this.updateHistoryButtons();
        } else {
          const next = Object.assign({}, this.filterState);
          this.history.push({
            undo: () => { this.filterState = prev; this.applyFilterStyle(); },
            redo: () => { this.filterState = next; this.applyFilterStyle(); }
          });
          this.updateHistoryButtons();
        }
        this.markDirty();
      });
    });

    // History. Undo and redo are on the keyboard only.
    this.bindButton('#resetBtn', () => this.reset());

    // Export
    const exportBtn = this.panelBody.querySelector('#exportBtn');
    if (exportBtn) exportBtn.addEventListener('click', () => this.exportImage());
  },

  bindButton(selector, fn) {
    const el = this.panelBody.querySelector(selector);
    if (el) el.addEventListener('click', fn);
  },

  /* ------------------------------------------------------------------ *
   * Pixel based adjustments (temperature, exposure, shadows, highlights)
   * ------------------------------------------------------------------ */

  pixelOps() {
    const ops = {};
    window.PV.Adjustments.PIXEL_KEYS.forEach((key) => {
      ops[key] = this.filterState[key] || 0;
    });
    return ops;
  },

  hasPixelOps(ops) {
    return window.PV.Adjustments.PIXEL_KEYS.some((key) => ops[key] !== 0);
  },

  setPixelOps(ops) {
    window.PV.Adjustments.PIXEL_KEYS.forEach((key) => {
      this.filterState[key] = ops[key] || 0;
    });
  },

  syncSliders() {
    if (!this.panelBody) return;
    this.panelBody.querySelectorAll('input[type="range"][data-key]').forEach((slider) => {
      const key = slider.getAttribute('data-key');
      const value = this.filterState[key];
      if (value !== undefined && Number(slider.value) !== value) {
        slider.value = value;
      }
    });
  },

  /** Bake the pending pixel adjustments into the pixels and reset them. */
  resetPixelAdjustments() {
    this.setPixelOps({});
    this.pixelSource = null;
    this.pixelBurst = null;
    this.syncSliders();
  },

  beginPixelBurst() {
    this.pixelBurst = {
      pixels: this.baseCtx.getImageData(0, 0, this.baseCanvas.width, this.baseCanvas.height),
      ops: this.pixelOps(),
      source: this.pixelSource,
      hadSource: this.pixelSource !== null
    };
  },

  schedulePixelAdjust() {
    if (!this.pixelBurst) this.beginPixelBurst();
    if (this.pixelTimer) clearTimeout(this.pixelTimer);
    this.pixelTimer = setTimeout(() => {
      this.pixelTimer = null;
      this.applyPixelAdjustments();
    }, 90);
  },

  /** Recompute the pixels from the unadjusted source plus the current ops. */
  async applyPixelAdjustments() {
    if (!this.baseCanvas || !this.baseCtx) return;

    const ops = this.pixelOps();
    const w = this.baseCanvas.width;
    const h = this.baseCanvas.height;

    if (!this.hasPixelOps(ops)) {
      if (this.pixelSource) this.baseCtx.putImageData(this.pixelSource, 0, 0);
      return;
    }

    if (!this.pixelSource) {
      this.pixelSource = this.baseCtx.getImageData(0, 0, w, h);
    }

    const token = ++this.adjustToken;
    try {
      const result = await window.PV.AdjustWorker.apply(this.pixelSource, ops);
      if (token !== this.adjustToken) return; // a newer request won
      this.baseCtx.putImageData(result, 0, 0);
    } catch (e) {
      // No worker available: the CSS approximation takes over.
      this.applyFilterStyle();
    }
  },

  /* ------------------------------------------------------------------ *
   * Geometry
   * ------------------------------------------------------------------ */

  rotateCanvas(deg) {
    this.bakeFilter();
    const info = { value: this.performRotate(deg) };
    this.history.push({
      undo: () => this.restoreCanvas(info.value),
      redo: () => { info.value = this.performRotate(deg); }
    });
    this.markDirty();
    this.updateHistoryButtons();
  },

  performRotate(deg) {
    const prevW = this.baseCanvas.width;
    const prevH = this.baseCanvas.height;
    const prevData = this.baseCtx.getImageData(0, 0, prevW, prevH);

    const temp = document.createElement('canvas');
    temp.width = prevW;
    temp.height = prevH;
    temp.getContext('2d').drawImage(this.baseCanvas, 0, 0);

    const rad = deg * Math.PI / 180;
    const newW = Math.max(1, Math.round(Math.abs(Math.cos(rad)) * prevW + Math.abs(Math.sin(rad)) * prevH));
    const newH = Math.max(1, Math.round(Math.abs(Math.sin(rad)) * prevW + Math.abs(Math.cos(rad)) * prevH));

    this.baseCanvas.width = newW;
    this.baseCanvas.height = newH;
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.baseCtx.translate(newW / 2, newH / 2);
    this.baseCtx.rotate(rad);
    this.baseCtx.drawImage(temp, -prevW / 2, -prevH / 2);
    this.baseCtx.setTransform(1, 0, 0, 1, 0, 0);

    this.resetPixelAdjustments();
    this.syncViewerSize();

    return { prevW: prevW, prevH: prevH, prevData: prevData };
  },

  flipCanvas(dir) {
    this.bakeFilter();
    const info = { value: this.performFlip(dir) };
    this.history.push({
      undo: () => this.restoreCanvas(info.value),
      redo: () => { info.value = this.performFlip(dir); }
    });
    this.markDirty();
    this.updateHistoryButtons();
  },

  performFlip(dir) {
    const prevW = this.baseCanvas.width;
    const prevH = this.baseCanvas.height;
    const prevData = this.baseCtx.getImageData(0, 0, prevW, prevH);

    const temp = document.createElement('canvas');
    temp.width = prevW;
    temp.height = prevH;
    temp.getContext('2d').drawImage(this.baseCanvas, 0, 0);

    this.baseCtx.clearRect(0, 0, prevW, prevH);
    this.baseCtx.save();
    if (dir === 'h') {
      this.baseCtx.translate(prevW, 0);
      this.baseCtx.scale(-1, 1);
    } else {
      this.baseCtx.translate(0, prevH);
      this.baseCtx.scale(1, -1);
    }
    this.baseCtx.drawImage(temp, 0, 0);
    this.baseCtx.restore();

    this.resetPixelAdjustments();
    this.syncViewerSize();

    return { prevW: prevW, prevH: prevH, prevData: prevData };
  },

  applyResize() {
    this.bakeFilter();
    const wInput = this.panelBody.querySelector('#resizeW');
    const hInput = this.panelBody.querySelector('#resizeH');
    const unit = this.panelBody.querySelector('#resizeUnit').value;
    let newW = Number(wInput.value);
    let newH = Number(hInput.value);
    if (unit === 'percent') {
      newW = Math.round(this.baseCanvas.width * newW / 100);
      newH = Math.round(this.baseCanvas.height * newH / 100);
    }
    newW = Math.max(1, Math.round(newW));
    newH = Math.max(1, Math.round(newH));
    if (!newW || !newH) return;

    const info = { value: this.performResize(newW, newH) };
    this.history.push({
      undo: () => this.restoreCanvas(info.value),
      redo: () => { info.value = this.performResize(newW, newH); }
    });
    this.markDirty();
    this.updateHistoryButtons();
  },

  performResize(newW, newH) {
    const prevW = this.baseCanvas.width;
    const prevH = this.baseCanvas.height;
    const prevData = this.baseCtx.getImageData(0, 0, prevW, prevH);

    const temp = document.createElement('canvas');
    temp.width = prevW;
    temp.height = prevH;
    temp.getContext('2d').drawImage(this.baseCanvas, 0, 0);

    this.baseCanvas.width = newW;
    this.baseCanvas.height = newH;
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.baseCtx.imageSmoothingEnabled = true;
    this.baseCtx.imageSmoothingQuality = 'high';
    this.baseCtx.drawImage(temp, 0, 0, prevW, prevH, 0, 0, newW, newH);

    this.resetPixelAdjustments();
    this.syncViewerSize();

    return { prevW: prevW, prevH: prevH, prevData: prevData };
  },

  /** Restore the canvas to a previous state. */
  restoreCanvas(info) {
    this.baseCanvas.width = info.prevW;
    this.baseCanvas.height = info.prevH;
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.baseCtx.putImageData(info.prevData, 0, 0);
    this.syncViewerSize();
  },

  undo() {
    if (this.history.undo()) {
      this.markDirty();
      this.updateHistoryButtons();
    }
  },

  redo() {
    if (this.history.redo()) {
      this.markDirty();
      this.updateHistoryButtons();
    }
  },

  /**
   * Discard every edit and go back to the image as it was loaded. The reset
   * itself is undoable, so nothing is lost by accident.
   */
  reset() {
    if (!this.data) return;
    const snapshot = this.captureState();
    this.performReset();
    this.history.push({
      undo: () => this.restoreState(snapshot),
      redo: () => this.performReset()
    });

    // The image matches the original again, so there is nothing unsaved.
    // Undoing the reset brings the edits back and marks it dirty again.
    this.dirty = false;
    if (this.viewer) this.viewer.setEditDirty(false);
    this.updateHistoryButtons();
  },

  performReset() {
    const source = this.data.bitmap || this.data.fallbackImg;
    if (!source) return;

    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    if (!width || !height) return;

    window.PV.Crop.teardown(this);

    this.baseCanvas.width = width;
    this.baseCanvas.height = height;
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.baseCtx.drawImage(source, 0, 0);

    this.filterState = window.PV.Adjustments.defaults();
    this.pixelSource = null;
    this.pixelBurst = null;
    if (this.pixelTimer) {
      clearTimeout(this.pixelTimer);
      this.pixelTimer = null;
    }

    this.applyFilterStyle();
    this.syncSliders();

    // The pixels are no longer rotated, so the preview rotation comes back.
    if (this.viewer) this.viewer.viewRotation = this.savedViewRotation || 0;

    this.syncViewerSize();
  },

  /** Everything needed to put the editor back the way it was. */
  captureState() {
    return {
      width: this.baseCanvas.width,
      height: this.baseCanvas.height,
      data: this.baseCtx.getImageData(0, 0, this.baseCanvas.width, this.baseCanvas.height),
      filter: Object.assign({}, this.filterState),
      pixelSource: this.pixelSource,
      viewRotation: this.viewer ? this.viewer.viewRotation : 0
    };
  },

  restoreState(state) {
    this.baseCanvas.width = state.width;
    this.baseCanvas.height = state.height;
    this.baseCtx = this.baseCanvas.getContext('2d');
    this.baseCtx.putImageData(state.data, 0, 0);

    this.filterState = Object.assign({}, state.filter);
    this.pixelSource = state.pixelSource;

    this.applyFilterStyle();
    this.syncSliders();

    if (this.viewer) this.viewer.viewRotation = state.viewRotation;
    this.syncViewerSize();
  },

  /** Grey out the buttons that cannot be used right now. */
  updateHistoryButtons() {
    const reset = this.panelBody.querySelector('#resetBtn');
    const canUndo = !!(this.history && this.history.canUndo());
    if (reset) reset.disabled = !canUndo;
  },

  async exportImage() {
    await window.PV.Export.run(this);
  },

  markDirty() {
    this.dirty = true;
    if (this.viewer) this.viewer.setEditDirty(true);
  },

  close() {
    if (!this.viewer) return;

    if (this.baseCanvas && this.baseCanvas.parentNode) {
      this.baseCanvas.parentNode.removeChild(this.baseCanvas);
    }
    this.baseCanvas = null;
    this.baseCtx = null;

    const viewImg = this.viewer.refs.viewImg;
    viewImg.style.display = '';

    window.PV.Crop.teardown(this);

    // Reset every piece of editor state, otherwise the next session starts
    // with the previous session's filter still applied.
    this.filterState = window.PV.Adjustments.defaults();
    this.pixelSource = null;
    this.pixelBurst = null;
    this.pixelTimer = null;
    this.adjustToken++;
    this.history = null;
    this.active = false;
    this.dirty = false;

    // The baked rotation is undone together with the rest of the edits, so
    // the preview rotation has to come back.
    this.viewer.viewRotation = this.savedViewRotation || 0;
    this.viewer.setEditDirty(false);
    this.viewer.fitToStage();
    this.savedViewRotation = 0;
  },

  // Section HTML generators
  cropSection() {
    return `
      <div class="pv-row">
        <select id="cropAspect">
          <option value="free">Free</option>
          <option value="1:1">1:1</option>
          <option value="4:3">4:3</option>
          <option value="16:9">16:9</option>
          <option value="3:2">3:2</option>
          <option value="9:16">9:16</option>
        </select>
      </div>
      <div class="pv-row" style="margin-top:8px;">
        <button class="pv-btn" id="cropStart">Start crop</button>
        <button class="pv-btn" id="cropApply">Apply</button>
        <button class="pv-btn" id="cropCancel">Cancel</button>
      </div>
    `;
  },

  rotateSection() {
    return `
      <div class="pv-row">
        <button class="pv-btn" id="rotateLeft">Rotate left</button>
        <button class="pv-btn" id="rotateRight">Rotate right</button>
      </div>
      <div class="pv-row" style="margin-top:8px;">
        <button class="pv-btn" id="flipH">Flip horizontal</button>
        <button class="pv-btn" id="flipV">Flip vertical</button>
      </div>
    `;
  },

  resizeSection() {
    return `
      <div class="pv-field"><label>Width</label><input type="number" id="resizeW" value="${this.baseCanvas ? this.baseCanvas.width : 0}"></div>
      <div class="pv-field"><label>Height</label><input type="number" id="resizeH" value="${this.baseCanvas ? this.baseCanvas.height : 0}"></div>
      <div class="pv-field"><label>Unit</label>
        <select id="resizeUnit"><option value="px">Pixels</option><option value="percent">Percent</option></select>
      </div>
      <div class="pv-field"><label><input type="checkbox" id="resizeLock" checked> Lock aspect</label></div>
      <button class="pv-btn" id="resizeApply">Apply resize</button>
    `;
  },

  adjustSection(keys) {
    return window.PV.Adjustments.sliders(keys, this.filterState);
  },

  historySection() {
    // Undo and redo live on the keyboard only.
    return `
      <button class="pv-btn danger" id="resetBtn">Reset all edits</button>
      <div class="pv-hint">Undo and redo: Ctrl+Z and Ctrl+Y</div>
    `;
  },

  exportSection() {
    return `
      <div class="pv-field"><label>Format</label>
        <select id="exportFormat">
          <option value="jpg">JPG</option>
          <option value="png">PNG</option>
          <option value="webp">WebP</option>
        </select>
      </div>
      <div class="pv-field"><label>Quality</label>
        <input type="range" id="exportQuality" min="1" max="100" value="90">
      </div>
      <button class="pv-btn" id="exportBtn">Export / Save as</button>
    `;
  }
};
