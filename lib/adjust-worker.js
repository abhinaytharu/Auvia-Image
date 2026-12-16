window.PV = window.PV || {};

/**
 * Talks to the adjustment worker.
 *
 * Temperature, exposure, shadows and highlights need real per-pixel maths.
 * Doing that on the main thread blocks the UI on large images, so it runs in
 * a worker. If the worker cannot be created - a page with a strict CSP can
 * block it - the editor falls back to CSS approximations.
 */
window.PV.AdjustWorker = {
  worker: null,
  pending: new Map(),
  nextId: 1,
  failed: false,

  available() {
    return !this.failed;
  },

  ensure() {
    if (this.failed) return null;
    if (this.worker) return this.worker;

    try {
      const url = chrome.runtime.getURL('workers/adjust.worker.js');
      this.worker = new Worker(url);
      this.worker.onmessage = (e) => {
        const data = e.data || {};
        const entry = this.pending.get(data.id);
        if (!entry) return;
        this.pending.delete(data.id);
        if (data.ok) entry.resolve(data.imageData);
        else entry.reject(new Error(data.error || 'adjustment failed'));
      };
      this.worker.onerror = () => {
        this.fail(new Error('adjustment worker failed'));
      };
    } catch (e) {
      this.failed = true;
      this.worker = null;
      return null;
    }
    return this.worker;
  },

  fail(error) {
    this.failed = true;
    this.pending.forEach((entry) => entry.reject(error));
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  },

  /** Apply the adjustments to the given pixels. Resolves with new ImageData. */
  apply(imageData, ops) {
    const worker = this.ensure();
    if (!worker) return Promise.reject(new Error('adjustment worker unavailable'));

    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve, reject: reject });
      try {
        // The ImageData is copied, not transferred, so the caller keeps its
        // own unmodified copy.
        worker.postMessage({ id: id, imageData: imageData, ops: ops });
      } catch (e) {
        this.pending.delete(id);
        reject(e);
      }
    });
  }
};
