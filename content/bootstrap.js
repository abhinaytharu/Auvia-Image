window.PV = window.PV || {};

(function () {
  const Detector = window.PV.Detector;
  if (!Detector) return;

  // Fast path: the document reports an image content type, so we already
  // know before the parser runs that this is a top-level image navigation.
  const byContentType = Detector.isImagePage();

  // Slow path: the URL ends in an image extension but the content type does
  // not say "image". Only worth waiting for the DOM in that case.
  const byExtension = Detector.extensionOf(location.href) !== '';

  if (!byContentType && !byExtension) return;

  // Hiding the native image early avoids a flash of the browser's own viewer.
  // This is only safe when the content type already told us it is an image,
  // otherwise a mis-detected page would lose its main image.
  let critical = null;
  if (byContentType) {
    critical = document.createElement('style');
    // No scrollbars: they would eat a strip of the screen and a scrollbar
    // in fullscreen looks like the page is not really full screen.
    critical.textContent =
      'html,body{margin:0;padding:0;overflow:hidden;background:#111;height:100%;}' +
      'body>img{display:none!important;}';
    (document.head || document.documentElement).appendChild(critical);
  }

  function teardownCritical() {
    if (!critical) return;
    critical.remove();
    critical = null;
  }

  async function init() {
    if (!document.body) {
      await new Promise((resolve) => {
        document.addEventListener('DOMContentLoaded', resolve, { once: true });
      });
    }

    // Final decision, now that the document can be inspected.
    if (!Detector.isBareImageDocument()) {
      teardownCritical();
      return;
    }

    try {
      const host = document.createElement('div');
      host.id = 'pv-host';
      document.body.appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });

      const cssLink = document.createElement('link');
      cssLink.rel = 'stylesheet';
      cssLink.href = chrome.runtime.getURL('ui/viewer.css');
      shadow.appendChild(cssLink);

      const originalImg = document.querySelector('img');
      if (originalImg) originalImg.style.display = 'none';
      const sourceUrl = originalImg && originalImg.src ? originalImg.src : location.href;

      if (window.PV.Viewer && typeof window.PV.Viewer.init === 'function') {
        window.PV.Viewer.init(shadow, sourceUrl, originalImg);
      } else {
        console.error('[PV] Viewer module missing');
        teardownCritical();
      }
    } catch (err) {
      console.error('[PV] bootstrap failed', err);
      teardownCritical();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
