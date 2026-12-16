window.PV = window.PV || {};

/**
 * The crop tool.
 *
 * The crop overlay is built once when cropping starts. Repositioning it only
 * writes styles - rebuilding the DOM on every frame used to re-register the
 * pointer listeners each time, which doubled the listener count on every
 * mouse move and froze the tab.
 */
window.PV.Crop = {
  ASPECTS: { free: 0, '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9, '3:2': 3 / 2, '9:16': 9 / 16 },

  start(editor) {
    window.PV.Adjustments.bake(editor);
    const aspect = editor.cropAspect || 0;
    const width = editor.baseCanvas.width;
    editor.crop = {
      x: 0,
      y: 0,
      w: width,
      h: aspect ? width / aspect : editor.baseCanvas.height,
      aspect: aspect
    };
    this.build(editor);
    this.update(editor);
    editor.markDirty();
  },

  build(editor) {
    const layer = editor.viewer.refs.cropLayer;
    layer.innerHTML = `
      <div class="pv-crop-rect">
        <div class="pv-crop-handle nw"></div>
        <div class="pv-crop-handle ne"></div>
        <div class="pv-crop-handle sw"></div>
        <div class="pv-crop-handle se"></div>
      </div>
    `;
    const rect = layer.querySelector('.pv-crop-rect');
    const ui = {
      rect: rect,
      dragging: false,
      handle: null,
      startX: 0,
      startY: 0,
      start: null,
      abort: new AbortController()
    };
    const signal = ui.abort.signal;

    rect.addEventListener('pointerdown', (e) => {
      const target = e.target;
      const handle = target && target.classList && target.classList.contains('pv-crop-handle')
        ? target
        : null;
      ui.handle = handle
        ? handle.className.split(' ').find((c) => c !== 'pv-crop-handle')
        : 'move';
      ui.dragging = true;
      ui.startX = e.clientX;
      ui.startY = e.clientY;
      ui.start = Object.assign({}, editor.crop);
      rect.setPointerCapture(e.pointerId);
      e.preventDefault();
      // Keep the crop drag from also panning the image.
      e.stopPropagation();
    });

    window.addEventListener('pointermove', (e) => {
      if (!ui.dragging || !ui.start) return;
      this.drag(editor, e, ui);
    }, { signal });

    const stop = () => { ui.dragging = false; ui.handle = null; };
    window.addEventListener('pointerup', stop, { signal });
    window.addEventListener('pointercancel', stop, { signal });

    layer.hidden = false;
    editor.cropUI = ui;
  },

  teardown(editor) {
    if (editor.cropUI) {
      editor.cropUI.abort.abort();
      editor.cropUI = null;
    }
    if (editor.viewer && editor.viewer.refs.cropLayer) {
      const layer = editor.viewer.refs.cropLayer;
      layer.hidden = true;
      layer.innerHTML = '';
    }
    editor.crop = null;
  },

  /** Position the crop rectangle. Only styles change, the DOM is untouched. */
  update(editor) {
    if (!editor.crop || !editor.cropUI) return;
    const rect = editor.cropUI.rect;
    const stage = editor.viewer.refs.stage;
    const scale = editor.viewer.view.scale || 1;
    const imgW = editor.baseCanvas.width;
    const imgH = editor.baseCanvas.height;
    const cx = stage.clientWidth / 2 + editor.viewer.view.x;
    const cy = stage.clientHeight / 2 + editor.viewer.view.y;
    const left = cx - (imgW * scale) / 2 + editor.crop.x * scale;
    const top = cy - (imgH * scale) / 2 + editor.crop.y * scale;

    rect.style.left = left + 'px';
    rect.style.top = top + 'px';
    rect.style.width = editor.crop.w * scale + 'px';
    rect.style.height = editor.crop.h * scale + 'px';
  },

  drag(editor, event, ui) {
    const scale = editor.viewer.view.scale || 1;
    const imgW = editor.baseCanvas.width;
    const imgH = editor.baseCanvas.height;
    const dx = (event.clientX - ui.startX) / scale;
    const dy = (event.clientY - ui.startY) / scale;
    const start = ui.start;
    const c = Object.assign({}, start);

    if (ui.handle === 'move') {
      c.x = Math.max(0, Math.min(imgW - c.w, start.x + dx));
      c.y = Math.max(0, Math.min(imgH - c.h, start.y + dy));
    } else {
      if (ui.handle.indexOf('e') !== -1) c.w = Math.max(20, start.w + dx);
      if (ui.handle.indexOf('w') !== -1) { c.x = start.x + dx; c.w = Math.max(20, start.w - dx); }
      if (ui.handle.indexOf('s') !== -1) c.h = Math.max(20, start.h + dy);
      if (ui.handle.indexOf('n') !== -1) { c.y = start.y + dy; c.h = Math.max(20, start.h - dy); }
      c.x = Math.max(0, Math.min(imgW - 20, c.x));
      c.y = Math.max(0, Math.min(imgH - 20, c.y));
      c.w = Math.min(c.w, imgW - c.x);
      c.h = Math.min(c.h, imgH - c.y);
    }
    if (editor.crop.aspect) {
      c.h = c.w / editor.crop.aspect;
    }
    editor.crop = c;
    this.update(editor);
  },

  setAspect(editor, value) {
    const ratios = { free: 0, '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9, '3:2': 3 / 2, '9:16': 9 / 16 };
    // The chosen ratio is remembered, so it can be picked before the crop
    // is started.
    editor.cropAspect = ratios[value] || 0;
    if (!editor.crop) return;
    editor.crop.aspect = editor.cropAspect;
    if (editor.crop.aspect) {
      editor.crop.h = editor.crop.w / editor.crop.aspect;
    }
    this.update(editor);
  },

  apply(editor) {
    if (!editor.crop) return;
    const crop = Object.assign({}, editor.crop);
    const info = { value: this.perform(editor, crop) };
    editor.history.push({
      undo: () => editor.restoreCanvas(info.value),
      redo: () => { info.value = this.perform(editor, crop); }
    });
    this.teardown(editor);
    editor.markDirty();
    editor.updateHistoryButtons();
  },

  perform(editor, c) {
    const prevW = editor.baseCanvas.width;
    const prevH = editor.baseCanvas.height;
    const prevData = editor.baseCtx.getImageData(0, 0, prevW, prevH);

    const temp = document.createElement('canvas');
    temp.width = prevW;
    temp.height = prevH;
    temp.getContext('2d').drawImage(editor.baseCanvas, 0, 0);

    const newW = Math.max(1, Math.round(c.w));
    const newH = Math.max(1, Math.round(c.h));

    editor.baseCanvas.width = newW;
    editor.baseCanvas.height = newH;
    editor.baseCtx = editor.baseCanvas.getContext('2d');
    editor.baseCtx.drawImage(temp, c.x, c.y, c.w, c.h, 0, 0, newW, newH);

    // The pixel adjustments are part of the pixels now.
    editor.resetPixelAdjustments();
    editor.syncViewerSize();

    return { prevW: prevW, prevH: prevH, prevData: prevData };
  }
};
