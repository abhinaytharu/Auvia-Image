window.PV = window.PV || {};

window.PV.ImageLoader = {
  blank(src, name) {
    return {
      sourceUrl: src,
      name: name || this.fileName(src),
      mimeType: '',
      size: null,
      lastModified: null,
      width: 0,
      height: 0,
      buffer: null,
      exif: null,
      editable: false,
      editReason: '',
      bitmap: null,
      fallbackImg: null
    };
  },

  async load(src) {
    const result = this.blank(src);

    // Local files are worth a try too: with "Allow access to file URLs"
    // enabled the background worker can usually read them, and then the
    // photo on screen is editable without going through a file picker.
    let buffer = null;
    let mimeType = '';
    let size = null;
    let lastModified = null;

    // 1) Preferred: ask the background worker. It holds host permissions,
    //    so it is not bound by the page's CORS policy.
    try {
      const data = await this.fetchViaBackground(src);
      buffer = this.base64ToBuffer(data.base64);
      mimeType = data.mimeType || '';
      size = data.size;
      lastModified = data.lastModified;
    } catch (e) {
      buffer = null;
    }

    // 2) Fallback: direct fetch, works same-origin or with CORS headers.
    if (!buffer) {
      try {
        const response = await fetch(src, {
          mode: 'cors',
          credentials: 'omit',
          cache: 'force-cache'
        });
        if (!response.ok) throw new Error('bad response');
        const blob = await response.blob();
        buffer = await blob.arrayBuffer();
        mimeType = blob.type || response.headers.get('content-type') || '';
        size = buffer.byteLength;
        lastModified = response.headers.get('last-modified');
      } catch (e) {
        // 3) Last resort: the <img> element, view only unless the image
        //    happens to be same-origin.
        return this.loadFallback(src, result);
      }
    }

    result.buffer = buffer;
    result.size = size;
    result.lastModified = lastModified;
    // Servers often send a useless content type, so the real type is taken
    // from the bytes themselves.
    result.mimeType = this.sniffMime(buffer) || mimeType || 'image/*';

    await this.decode(result, buffer);
    this.readExif(result);
    return result;
  },

  /**
   * Load an image the user picked from disk. The bytes come straight from
   * the File object, so the image is always editable - no permissions and
   * no file access toggle involved.
   */
  async loadBytes(buffer, name, mimeType) {
    const result = this.blank('', name);
    result.buffer = buffer;
    result.size = buffer.byteLength;
    result.mimeType = this.sniffMime(buffer) || mimeType || 'image/*';

    await this.decode(result, buffer);
    this.readExif(result);
    return result;
  },

  /**
   * Decode the bytes onto a canvas source. createImageBitmap is the fast
   * path and honours the EXIF orientation. When it refuses - some SVGs and
   * AVIFs - a blob URL in an <img> does the job, and because a blob URL is
   * same-origin the canvas stays untainted, so the image remains editable.
   */
  async decode(result, buffer) {
    const blob = new Blob([buffer], { type: result.mimeType });

    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      result.bitmap = bitmap;
      result.width = bitmap.width;
      result.height = bitmap.height;
      result.editable = true;
      return;
    } catch (e) {
      // fall through to the <img> decoder
    }

    const img = await this.decodeViaImageElement(blob);
    if (img && img.naturalWidth && img.naturalHeight) {
      result.fallbackImg = img;
      result.width = img.naturalWidth;
      result.height = img.naturalHeight;
      result.editable = true;
    } else {
      result.editable = false;
      result.editReason = 'This image format cannot be decoded for editing.';
    }
  },

  readExif(result) {
    if (!result.buffer) return;
    if (!/jpe?g/i.test(result.mimeType || '')) return;
    try {
      result.exif = window.PV.Exif.parse(result.buffer);
    } catch (e) {
      result.exif = null;
    }
  },

  fetchViaBackground(url) {
    return new Promise((resolve, reject) => {
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
        reject(new Error('runtime unavailable'));
        return;
      }
      chrome.runtime.sendMessage({ type: 'pv:fetch-image', url: url }, (response) => {
        // lastError must be read inside the callback or Chrome logs an
        // "unchecked runtime.lastError" warning.
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
          return;
        }
        if (!response || !response.ok) {
          reject(new Error((response && response.error) || 'fetch failed'));
          return;
        }
        resolve(response.data);
      });
    });
  },

  base64ToBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  },

  /** Decode a blob in an <img>. The blob URL is same-origin. */
  decodeViaImageElement(blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  },

  /**
   * The content type from the bytes themselves. Servers regularly send
   * `application/octet-stream` for images, which would stop the decoder
   * from recognising the format.
   */
  sniffMime(buffer) {
    if (!buffer || buffer.byteLength < 12) return '';
    const bytes = new Uint8Array(buffer, 0, Math.min(64, buffer.byteLength));

    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'image/png';
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
    if (bytes[0] === 0x42 && bytes[1] === 0x4D) return 'image/bmp';

    const riff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    if (riff) return 'image/webp';

    if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
      const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
      if (brand.indexOf('avif') !== -1 || brand.indexOf('avis') !== -1) return 'image/avif';
      if (brand.indexOf('heic') !== -1 || brand.indexOf('heix') !== -1) return 'image/heic';
    }

    try {
      const head = new TextDecoder().decode(bytes).trim().toLowerCase();
      if (head.indexOf('<svg') !== -1 || head.indexOf('<?xml') !== -1) return 'image/svg+xml';
    } catch (e) {
      // TextDecoder is not available, carry on.
    }

    return '';
  },

  /**
   * View only, but a same-origin image can still be edited: its pixels can
   * be read back from a canvas without tainting it.
   */
  loadFallback(src, result) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        result.width = img.naturalWidth;
        result.height = img.naturalHeight;
        result.fallbackImg = img;
        result.mimeType = result.mimeType || 'image/*';
        result.editable = this.canReadPixels(img);
        if (!result.editable) {
          result.editReason = /^file:/i.test(src)
            ? 'A local file could not be read by the extension. Turn on "Allow access to file URLs", or use Open to pick it from disk.'
            : 'The image could not be downloaded from its server, so its pixels cannot be edited.';
        }
        resolve(result);
      };
      img.onerror = () => {
        result.error = 'Could not load image.';
        result.editReason = 'The image could not be downloaded from its server.';
        resolve(result);
      };
      img.src = src;
    });
  },

  /** True when the pixels of the image can be read back from a canvas. */
  canReadPixels(img) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, 1, 1);
      ctx.getImageData(0, 0, 1, 1);
      return true;
    } catch (e) {
      return false;
    }
  },

  fileName(src) {
    try {
      const url = new URL(src);
      const part = url.pathname.split('/').pop() || 'image';
      return decodeURIComponent(part);
    } catch (e) {
      return 'image';
    }
  }
};
