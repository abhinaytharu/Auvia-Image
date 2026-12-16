window.PV = window.PV || {};

window.PV.Exif = (function () {
  const TAGS = {
    Make: 0x010F,
    Model: 0x0110,
    Orientation: 0x0112,
    Software: 0x0131,
    DateTime: 0x0132,
    ExifIFD: 0x8769,
    GPSIFD: 0x8825,
    ExposureTime: 0x829A,
    FNumber: 0x829D,
    ISO: 0x8827,
    DateTimeOriginal: 0x9003,
    FocalLength: 0x920A,
    Flash: 0x9209,
    PixelXDimension: 0xA002,
    PixelYDimension: 0xA003,
    LensModel: 0xA434,
    GPSLatitudeRef: 0x0001,
    GPSLatitude: 0x0002,
    GPSLongitudeRef: 0x0003,
    GPSLongitude: 0x0004
  };

  function read16(view, offset, little) {
    return view.getUint16(offset, little);
  }
  function read32(view, offset, little) {
    return view.getUint32(offset, little);
  }

  function readAscii(view, offset, length) {
    let s = '';
    for (let i = 0; i < length; i++) {
      const c = view.getUint8(offset + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  }

  function readRational(view, offset, little) {
    const n = read32(view, offset, little);
    const d = read32(view, offset + 4, little);
    if (d === 0) return 0;
    return n / d;
  }

  function readGPSRational(view, offset, little, count) {
    const values = [];
    for (let i = 0; i < count; i++) {
      values.push(readRational(view, offset + i * 8, little));
    }
    return values;
  }

  function dmsToDecimal(dms, ref) {
    if (!dms || dms.length < 3) return null;
    let dec = dms[0] + dms[1] / 60 + dms[2] / 3600;
    if (ref === 'S' || ref === 'W') dec = -dec;
    return dec;
  }

  function parseIFD(view, tiffOffset, ifdOffset, little) {
    const abs = tiffOffset + ifdOffset;
    const count = read16(view, abs, little);
    const entries = {};
    let next = 0;
    for (let i = 0; i < count; i++) {
      const e = abs + 2 + i * 12;
      const tag = read16(view, e, little);
      const type = read16(view, e + 2, little);
      const cnt = read32(view, e + 4, little);
      let valueOffset = e + 8;
      let val = null;
      // Byte sizes of the TIFF field types, indexed by type id:
      // 1 BYTE, 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL, 6 SBYTE, 7 UNDEFINED,
      // 8 SSHORT, 9 SLONG, 10 SRATIONAL, 11 FLOAT, 12 DOUBLE.
      const typeSize = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][type] || 1;
      const total = typeSize * cnt;
      if (total > 4) {
        valueOffset = tiffOffset + read32(view, e + 8, little);
      }

      if (type === 2) {
        val = readAscii(view, valueOffset, cnt);
      } else if (type === 3) {
        val = cnt === 1 ? read16(view, valueOffset, little) : read16(view, valueOffset, little);
      } else if (type === 4) {
        val = read32(view, valueOffset, little);
      } else if (type === 5) {
        val = cnt === 1 ? readRational(view, valueOffset, little) : readGPSRational(view, valueOffset, little, cnt);
      } else if (type === 10) {
        val = readRational(view, valueOffset, little);
      }
      entries[tag] = { type, count: cnt, value: val, valueOffset, entryOffset: e };
    }
    next = read32(view, abs + 2 + count * 12, little);
    return { entries, next };
  }

  function parse(buffer) {
    const view = new DataView(buffer);
    // Find APP1 Exif
    let offset = 2; // skip SOI
    let exifOffset = -1;
    while (offset < view.byteLength - 1) {
      if (view.getUint8(offset) !== 0xFF) { offset++; continue; }
      let marker = view.getUint8(offset + 1);
      if (marker === 0xD9 || marker === 0xDA) break;
      if (marker === 0x00 || marker === 0xFF) { offset++; continue; }
      const size = view.getUint16(offset + 2, false);
      if (marker === 0xE1) {
        const str = readAscii(view, offset + 4, 6);
        if (str === 'Exif') { exifOffset = offset + 4 + 6; break; }
      }
      offset += 2 + size;
    }
    if (exifOffset < 0) return null;

    const little = view.getUint8(exifOffset) === 0x49;
    const ifd0Rel = read32(view, exifOffset + 4, little);
    const ifd0 = parseIFD(view, exifOffset, ifd0Rel, little);

    const result = {};
    const e0 = ifd0.entries;
    if (e0[TAGS.Make]) result.make = e0[TAGS.Make].value;
    if (e0[TAGS.Model]) result.model = e0[TAGS.Model].value;
    if (e0[TAGS.Software]) result.software = e0[TAGS.Software].value;
    if (e0[TAGS.DateTime]) result.dateTime = e0[TAGS.DateTime].value;
    if (e0[TAGS.Orientation]) result.orientation = e0[TAGS.Orientation].value;

    let exifEntries = {};
    if (e0[TAGS.ExifIFD]) {
      const exifIFD = parseIFD(view, exifOffset, e0[TAGS.ExifIFD].value, little);
      exifEntries = exifIFD.entries;
      if (exifEntries[TAGS.DateTimeOriginal]) result.dateTaken = exifEntries[TAGS.DateTimeOriginal].value;
      if (exifEntries[TAGS.ExposureTime]) result.exposureTime = exifEntries[TAGS.ExposureTime].value;
      if (exifEntries[TAGS.FNumber]) result.aperture = exifEntries[TAGS.FNumber].value;
      if (exifEntries[TAGS.ISO]) result.iso = exifEntries[TAGS.ISO].value;
      if (exifEntries[TAGS.FocalLength]) result.focalLength = exifEntries[TAGS.FocalLength].value;
      if (exifEntries[TAGS.Flash]) result.flash = exifEntries[TAGS.Flash].value;
      if (exifEntries[TAGS.LensModel]) result.lens = exifEntries[TAGS.LensModel].value;
      if (exifEntries[TAGS.PixelXDimension]) result.pixelX = exifEntries[TAGS.PixelXDimension].value;
      if (exifEntries[TAGS.PixelYDimension]) result.pixelY = exifEntries[TAGS.PixelYDimension].value;
    }

    if (e0[TAGS.GPSIFD]) {
      const gpsIFD = parseIFD(view, exifOffset, e0[TAGS.GPSIFD].value, little);
      const g = gpsIFD.entries;
      const latRef = g[TAGS.GPSLatitudeRef] ? g[TAGS.GPSLatitudeRef].value : 'N';
      const lonRef = g[TAGS.GPSLongitudeRef] ? g[TAGS.GPSLongitudeRef].value : 'E';
      const lat = g[TAGS.GPSLatitude] ? dmsToDecimal(g[TAGS.GPSLatitude].value, latRef) : null;
      const lon = g[TAGS.GPSLongitude] ? dmsToDecimal(g[TAGS.GPSLongitude].value, lonRef) : null;
      if (lat !== null && lon !== null) result.gps = { lat, lon };
    }

    if (!result.lens && e0[TAGS.Model]) result.lens = null;
    return result;
  }

  function findExifApp1(buffer) {
    const view = new DataView(buffer);
    let offset = 2;
    while (offset < view.byteLength - 1) {
      if (view.getUint8(offset) !== 0xFF) { offset++; continue; }
      const marker = view.getUint8(offset + 1);
      if (marker === 0xD9 || marker === 0xDA) break;
      if (marker === 0x00 || marker === 0xFF) { offset++; continue; }
      const size = view.getUint16(offset + 2, false);
      if (marker === 0xE1) {
        const str = readAscii(view, offset + 4, 4);
        if (str === 'Exif') {
          const bytes = new Uint8Array(buffer, offset, 2 + size);
          return { offset, size, bytes: bytes.slice() };
        }
      }
      offset += 2 + size;
    }
    return null;
  }

  function patchTag(view, tiffOffset, ifdRel, tag, type, value, little) {
    if (!ifdRel) return false;
    const ifdAbs = tiffOffset + ifdRel;
    const count = read16(view, ifdAbs, little);
    for (let i = 0; i < count; i++) {
      const e = ifdAbs + 2 + i * 12;
      const t = read16(view, e, little);
      if (t !== tag) continue;
      const ty = read16(view, e + 2, little);
      if (ty !== type) return false;
      if (type === 3) {
        const arr = new Uint8Array(view.buffer);
        if (little) {
          arr[e + 8] = value & 0xFF;
          arr[e + 9] = (value >> 8) & 0xFF;
        } else {
          arr[e + 8] = (value >> 8) & 0xFF;
          arr[e + 9] = value & 0xFF;
        }
      } else if (type === 4) {
        const arr = new Uint8Array(view.buffer);
        if (little) {
          arr[e + 8] = value & 0xFF;
          arr[e + 9] = (value >> 8) & 0xFF;
          arr[e + 10] = (value >> 16) & 0xFF;
          arr[e + 11] = (value >> 24) & 0xFF;
        } else {
          arr[e + 8] = (value >> 24) & 0xFF;
          arr[e + 9] = (value >> 16) & 0xFF;
          arr[e + 10] = (value >> 8) & 0xFF;
          arr[e + 11] = value & 0xFF;
        }
      }
      return true;
    }
    return false;
  }

  function preserveJpeg(originalBuffer, exportedBlob, width, height) {
    const found = findExifApp1(originalBuffer);
    if (!found) return Promise.resolve(exportedBlob);

    const patched = found.bytes.slice();
    const view = new DataView(patched.buffer);
    const tiffOffset = 10;
    const little = view.getUint8(tiffOffset) === 0x49;
    const ifd0Rel = read32(view, tiffOffset + 4, little);

    patchTag(view, tiffOffset, ifd0Rel, TAGS.Orientation, 3, 1, little);

    // ExifIFD
    const ifd0Abs = tiffOffset + ifd0Rel;
    const count = read16(view, ifd0Abs, little);
    let exifRel = 0;
    for (let i = 0; i < count; i++) {
      const e = ifd0Abs + 2 + i * 12;
      const t = read16(view, e, little);
      if (t === TAGS.ExifIFD) {
        exifRel = read32(view, e + 8, little);
        break;
      }
    }
    if (exifRel) {
      patchTag(view, tiffOffset, exifRel, TAGS.PixelXDimension, 4, width, little);
      patchTag(view, tiffOffset, exifRel, TAGS.PixelYDimension, 4, height, little);
    }

    return exportedBlob.arrayBuffer().then((buf) => {
      const exported = new Uint8Array(buf);
      const out = new Uint8Array(2 + patched.length + (exported.length - 2));
      out[0] = 0xFF;
      out[1] = 0xD8;
      out.set(patched, 2);
      out.set(exported.subarray(2), 2 + patched.length);
      return new Blob([out], { type: 'image/jpeg' });
    });
  }

  return { parse, preserveJpeg };
})();
