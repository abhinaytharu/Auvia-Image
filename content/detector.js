window.PV = window.PV || {};

window.PV.Detector = {
  supportedExtensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg'],

  /**
   * A top-level image navigation always reports an `image/*` document type.
   * That is the ONLY reliable signal: a URL such as
   *   https://en.wikipedia.org/wiki/File:Example.jpg
   *   https://github.com/user/repo/blob/main/logo.png
   * is an ordinary HTML page that merely ends in an image extension, and
   * replacing it with the viewer destroys the page. So the extension is
   * never allowed to decide on its own.
   */
  isImagePage() {
    if (window.top !== window.self) return false;
    const ct = (document.contentType || '').toLowerCase().trim();
    return ct.indexOf('image/') === 0;
  },

  /**
   * Secondary check, only meaningful once the DOM has been parsed.
   * A document whose body is nothing but a single <img> is treated as an
   * image even when the server sent a generic content type. Real web pages
   * never collapse to a lone <img>, so this stays safe.
   */
  isBareImageDocument() {
    if (this.isImagePage()) return true;

    const body = document.body;
    if (!body) return false;

    const children = Array.prototype.filter.call(body.children, (el) => {
      const tag = el.tagName;
      return tag !== 'SCRIPT' && tag !== 'STYLE' && tag !== 'LINK' && tag !== 'META';
    });
    if (children.length !== 1 || children[0].tagName !== 'IMG') return false;

    return this.supportedExtensions.indexOf(this.extensionOf(location.href)) !== -1;
  },

  /** Lowercase extension of the URL path, without the dot. Empty when there is none. */
  extensionOf(href) {
    try {
      const url = new URL(href);
      const last = url.pathname.split('/').pop() || '';
      const dot = last.lastIndexOf('.');
      if (dot <= 0 || dot === last.length - 1) return '';
      return last.slice(dot + 1).toLowerCase();
    } catch (e) {
      return '';
    }
  }
};
