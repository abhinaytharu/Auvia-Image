window.PV = window.PV || {};

/**
 * Markup for the top and bottom tool bars. They live in their own module so
 * that the viewer only has to care about the stage.
 */
window.PV.Bars = {
  markup() {
    return `
      <div class="pv-topbar glass">
        <div class="pv-top-left">
          <button class="pv-btn" data-action="edit"><svg class="pv-icon" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>Edit</button>
          <button class="pv-btn" data-action="rotate"><svg class="pv-icon" viewBox="0 0 24 24"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12c0-4.42-3.58-8-8-8zm-6 6c0-1.01.25-1.97.7-2.8L5.24 5.74A7.93 7.93 0 0 0 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3c-3.31 0-6-2.69-6-6z"/></svg>Rotate</button>
          <button class="pv-btn" data-action="properties"><svg class="pv-icon" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>Properties</button>
        </div>
        <div class="pv-top-center"><span class="pv-filename" id="fileName">Loading…</span></div>
        <div class="pv-top-right"></div>
      </div>
      <div class="pv-bottombar glass">
        <div class="pv-bottom-left"><span class="pv-fileinfo" id="fileInfo"></span></div>
        <div class="pv-bottom-right">
          <button class="pv-btn pv-zoom" id="zoomLabel">100%</button>
          <button class="pv-btn" data-action="fullscreen"><svg class="pv-icon" viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg></button>
        </div>
      </div>
    `;
  }
};
