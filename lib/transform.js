window.PV = window.PV || {};

window.PV.Transform = {
  clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  },

  fitScale(viewW, viewH, imgW, imgH) {
    // A zero-sized viewport (stylesheet not applied yet) must not collapse
    // the scale to 0 - that would make the image invisible and unrecoverable.
    if (!imgW || !imgH || !viewW || !viewH) return 1;
    return Math.min(viewW / imgW, viewH / imgH) * 0.96;
  },

  applyWheel(state, cursorX, cursorY, deltaY, viewW, viewH, imgW, imgH) {
    const factor = deltaY < 0 ? 1.12 : 1 / 1.12;
    const oldScale = state.scale;
    const minScale = this.fitScale(viewW, viewH, imgW, imgH) * 0.5;
    const maxScale = Math.max(8, minScale * 16);
    const newScale = this.clamp(oldScale * factor, minScale, maxScale);

    const vx = cursorX - viewW / 2;
    const vy = cursorY - viewH / 2;
    const ratio = newScale / oldScale;
    state.x = vx - (vx - state.x) * ratio;
    state.y = vy - (vy - state.y) * ratio;
    state.scale = newScale;
    this.clampPan(state, viewW, viewH, imgW, imgH);
  },

  clampPan(state, viewW, viewH, imgW, imgH) {
    const scaledW = imgW * state.scale;
    const scaledH = imgH * state.scale;
    const margin = 40;

    if (scaledW <= viewW) {
      state.x = 0;
    } else {
      const limitX = (scaledW - viewW) / 2 + margin;
      state.x = this.clamp(state.x, -limitX, limitX);
    }

    if (scaledH <= viewH) {
      state.y = 0;
    } else {
      const limitY = (scaledH - viewH) / 2 + margin;
      state.y = this.clamp(state.y, -limitY, limitY);
    }
  },

  setFit(state, viewW, viewH, imgW, imgH) {
    state.scale = this.fitScale(viewW, viewH, imgW, imgH);
    state.x = 0;
    state.y = 0;
  },

  setActual(state) {
    state.scale = 1;
    state.x = 0;
    state.y = 0;
  }
};
