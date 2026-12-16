window.PV = window.PV || {};

window.PV.Properties = {
  render(container, data) {
    const exif = data.exif || {};
    const rows = [];

    const row = (label, value) => {
      if (value === null || value === undefined || value === '') return;
      rows.push(`<div class="pv-field"><label>${this.escape(label)}</label><div>${this.escape(value)}</div></div>`);
    };

    row('Name', data.name);
    row('Type', data.mimeType || 'Unknown');
    row('Size', data.size ? this.formatBytes(data.size) : 'Unknown');
    row('Dimensions', `${data.width} x ${data.height}`);
    row('Last modified', data.lastModified || 'Unknown');
    row('Source', data.sourceUrl);

    const exifTitle = '<h3 style="margin:14px 0 6px;font-size:13px;">EXIF</h3>';
    let exifHtml = '';
    if (!data.exif) {
      exifHtml = '<div class="pv-field"><div>No EXIF data</div></div>';
    } else {
      const e = exif;
      const items = [];
      const add = (label, value) => {
        if (value === null || value === undefined || value === '') return;
        items.push(`<div class="pv-field"><label>${this.escape(label)}</label><div>${this.escape(value)}</div></div>`);
      };
      add('Camera make', e.make);
      add('Camera model', e.model);
      add('Lens', e.lens);
      add('Date taken', e.dateTaken || e.dateTime);
      add('Exposure time', e.exposureTime ? this.formatExposure(e.exposureTime) : '');
      add('Aperture', e.aperture ? `f/${Number(e.aperture).toFixed(1)}` : '');
      add('ISO', e.iso);
      add('Focal length', e.focalLength ? `${Number(e.focalLength).toFixed(1)} mm` : '');
      add('Flash', e.flash !== undefined ? this.flashText(e.flash) : '');
      add('Orientation', e.orientation ? this.orientationText(e.orientation) : '');
      add('Software', e.software);
      if (e.gps) {
        add('GPS', `${e.gps.lat.toFixed(5)}, ${e.gps.lon.toFixed(5)}`);
      }
      exifHtml = items.length ? items.join('') : '<div class="pv-field"><div>No EXIF data</div></div>';
    }

    container.innerHTML = rows.join('') + exifTitle + exifHtml;
  },

  /**
   * File names, URLs and EXIF strings are attacker controlled - a JPEG can
   * carry anything in its metadata - so nothing may be interpolated into
   * innerHTML unescaped.
   */
  escape(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  },

  formatExposure(value) {
    if (typeof value === 'number') {
      if (value >= 1) return `${value.toFixed(1)} s`;
      return `1/${Math.round(1 / value)} s`;
    }
    return String(value);
  },

  flashText(value) {
    const v = Number(value);
    if (v === 0) return 'No flash';
    if (v & 1) return 'Flash fired';
    return 'Flash did not fire';
  },

  orientationText(value) {
    const map = {
      1: 'Normal',
      2: 'Flipped horizontally',
      3: 'Rotated 180°',
      4: 'Flipped vertically',
      5: 'Rotated 90° CW and flipped',
      6: 'Rotated 90° CW',
      7: 'Rotated 90° CCW and flipped',
      8: 'Rotated 90° CCW'
    };
    return map[value] || String(value);
  }
};
