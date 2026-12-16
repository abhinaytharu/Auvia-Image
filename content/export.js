window.PV = window.PV || {};

/**
 * Exporting the edited image.
 */
window.PV.Export = {
  compose(editor) {
    const baseW = editor.baseCanvas.width;
    const baseH = editor.baseCanvas.height;
    const rot = (((editor.viewer ? editor.viewer.viewRotation : 0) % 360) + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const outW = swap ? baseH : baseW;
    const outH = swap ? baseW : baseH;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');

    ctx.save();
    if (rot) {
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate(rot * Math.PI / 180);
    }
    ctx.drawImage(editor.baseCanvas, -baseW / 2, -baseH / 2);
    ctx.restore();

    return canvas;
  },

  async run(editor) {
    window.PV.Adjustments.bake(editor);

    const format = editor.panelBody.querySelector('#exportFormat').value;
    const quality = Number(editor.panelBody.querySelector('#exportQuality').value) / 100;
    const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';

    const canvas = this.compose(editor);

    if (mime === 'image/jpeg') {
      // JPEG has no alpha channel, so flatten onto white first.
      const ctx = canvas.getContext('2d');
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
    if (!blob) return;

    let outBlob = blob;
    if (mime === 'image/jpeg' && editor.data.buffer && editor.data.mimeType &&
        editor.data.mimeType.indexOf('jpeg') !== -1) {
      try {
        outBlob = await window.PV.Exif.preserveJpeg(
          editor.data.buffer,
          blob,
          canvas.width,
          canvas.height
        );
      } catch (e) {
        // Keep the plain JPEG if the EXIF block cannot be preserved.
      }
    }

    this.download(outBlob, mime, editor.data.name);
  },

  download(blob, mime, originalName) {
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const original = originalName || 'image';
    const baseName = original.replace(/\.[^.]+$/, '');
    const fileName = `${baseName}.${ext}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};
