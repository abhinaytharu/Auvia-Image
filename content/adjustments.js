window.PV = window.PV || {};

/**
 * The adjustment engine. Adjustments are applied as a CSS filter on the
 * base canvas so that they stay non-destructive until the image is baked
 * (which happens before any geometry change or an export).
 */
window.PV.Adjustments = {
  /** Adjustments the CSS filter engine can do on its own. */
  CSS_KEYS: ['brightness', 'contrast', 'saturation', 'hue'],

  /** Adjustments that need real per-pixel maths and run in the worker. */
  PIXEL_KEYS: ['temperature', 'exposure', 'shadows', 'highlights'],

  DEFAULT_STATE: {
    brightness: 100,
    contrast: 100,
    saturation: 100,
    hue: 0,
    temperature: 0,
    exposure: 0,
    shadows: 0,
    highlights: 0
  },

  RANGES: {
    brightness: [0, 200],
    contrast: [0, 200],
    saturation: [0, 200],
    hue: [-180, 180],
    temperature: [-100, 100],
    exposure: [-100, 100],
    shadows: [-100, 100],
    highlights: [-100, 100]
  },

  LABELS: {
    brightness: 'Brightness',
    contrast: 'Contrast',
    saturation: 'Saturation',
    hue: 'Hue',
    temperature: 'Temperature',
    exposure: 'Exposure',
    shadows: 'Shadows',
    highlights: 'Highlights'
  },

  defaults() {
    return Object.assign({}, this.DEFAULT_STATE);
  },

  /**
   * The live CSS filter. Only the four adjustments CSS can do faithfully
   * belong here; the pixel based ones are computed by the worker.
   *
   * When the worker is unavailable the pixel adjustments fall back to rough
   * CSS approximations so the sliders still do something.
   */
  filterString(state) {
    const f = state;
    const parts = [];
    parts.push(`brightness(${f.brightness / 100})`);
    parts.push(`contrast(${f.contrast / 100})`);
    parts.push(`saturate(${f.saturation / 100})`);
    parts.push(`hue-rotate(${f.hue}deg)`);

    if (window.PV.AdjustWorker && !window.PV.AdjustWorker.available()) {
      if (f.temperature) {
        parts.push(`sepia(${Math.abs(f.temperature) / 200})`);
        if (f.temperature < 0) parts.push('hue-rotate(180deg)');
      }
      if (f.exposure) parts.push(`brightness(${1 + f.exposure / 100})`);
      if (f.shadows) parts.push(`brightness(${1 + f.shadows / 200})`);
      if (f.highlights) parts.push(`contrast(${1 + f.highlights / 200})`);
    }
    return parts.join(' ');
  },

  isIdentity(state) {
    const f = state;
    return f.brightness === 100 && f.contrast === 100 && f.saturation === 100 &&
      f.hue === 0 && f.temperature === 0 && f.exposure === 0 &&
      f.shadows === 0 && f.highlights === 0;
  },

  applyStyle(canvas, state) {
    canvas.style.filter = this.filterString(state);
  },

  /**
   * Render the pending CSS adjustments into the pixels and reset the state,
   * so that later geometry operations work on the visible image.
   *
   * The pixel based adjustments are already part of the pixels, so they only
   * need their state cleared.
   */
  bake(editor) {
    const css = {};
    this.CSS_KEYS.forEach((key) => { css[key] = editor.filterState[key]; });
    const identity = css.brightness === 100 && css.contrast === 100 &&
      css.saturation === 100 && css.hue === 0;

    if (!identity) {
      const w = editor.baseCanvas.width;
      const h = editor.baseCanvas.height;
      const temp = document.createElement('canvas');
      temp.width = w;
      temp.height = h;
      const tctx = temp.getContext('2d');
      tctx.filter = this.filterString(editor.filterState);
      tctx.drawImage(editor.baseCanvas, 0, 0);
      editor.baseCtx.clearRect(0, 0, w, h);
      editor.baseCtx.filter = 'none';
      editor.baseCtx.drawImage(temp, 0, 0);
    }

    // The adjustments are now part of the pixels, so the live state has to
    // be reset - otherwise the filter would be applied a second time.
    this.CSS_KEYS.forEach((key) => {
      editor.filterState[key] = this.DEFAULT_STATE[key];
    });
    editor.resetPixelAdjustments();
    editor.applyFilterStyle();
  },

  /** Slider markup for a group of adjustment keys. */
  sliders(keys, state) {
    return keys.map((key) => {
      const range = this.RANGES[key];
      const label = this.LABELS[key];
      return `
        <div class="pv-field">
          <label>${label}</label>
          <input type="range" class="pv-slider" data-key="${key}" min="${range[0]}" max="${range[1]}" value="${state[key]}">
        </div>
      `;
    }).join('');
  }
};
