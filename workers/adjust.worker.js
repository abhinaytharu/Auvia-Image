/**
 * Full-resolution pixel adjustments.
 *
 * The CSS filter engine can only do brightness, contrast, saturation and
 * hue. Temperature, exposure, shadows and highlights need real per-pixel
 * maths, so they are computed here off the main thread.
 */

function clamp255(value) {
  return value < 0 ? 0 : value > 255 ? 255 : value;
}

function applyAdjustments(imageData, ops) {
  const px = imageData.data;

  const exposure = (ops.exposure || 0) / 100;
  const temperature = (ops.temperature || 0) / 100;
  const shadows = (ops.shadows || 0) / 100;
  const highlights = (ops.highlights || 0) / 100;

  const exposureFactor = exposure ? Math.pow(2, exposure) : 1;

  for (let i = 0; i < px.length; i += 4) {
    let r = px[i];
    let g = px[i + 1];
    let b = px[i + 2];

    if (exposureFactor !== 1) {
      r *= exposureFactor;
      g *= exposureFactor;
      b *= exposureFactor;
    }

    if (temperature) {
      // Positive moves the image towards amber, negative towards blue.
      r += temperature * 32;
      b -= temperature * 32;
    }

    if (shadows || highlights) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

      if (shadows) {
        // Lift the dark end without touching the midtones.
        const weight = Math.max(0, 1 - lum / 140);
        const lift = shadows * 70 * weight;
        r += lift;
        g += lift;
        b += lift;
      }

      if (highlights) {
        // Recover or roll off the bright end.
        const weight = Math.max(0, (lum - 115) / 140);
        const factor = 1 + highlights * 0.5 * weight;
        r *= factor;
        g *= factor;
        b *= factor;
      }
    }

    px[i] = clamp255(r);
    px[i + 1] = clamp255(g);
    px[i + 2] = clamp255(b);
  }

  return imageData;
}

self.onmessage = function (e) {
  const data = e.data || {};
  const id = data.id;
  try {
    if (!data.imageData) throw new Error('no image data');
    const result = applyAdjustments(data.imageData, data.ops || {});
    self.postMessage({ id: id, ok: true, imageData: result });
  } catch (err) {
    self.postMessage({ id: id, ok: false, error: String((err && err.message) || err) });
  }
};
