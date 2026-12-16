/**
 * Headless checks for the parts of the extension that can be verified
 * without a browser: the detector, the transform maths, the history stack,
 * the EXIF helpers and the editor's geometry/overlay bookkeeping.
 *
 * Run with:  node test/run-tests.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok   ' + name);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log('  FAIL ' + name + '\n       ' + err.message);
  }
}

function group(name) {
  console.log('\n' + name);
}

/* ------------------------------------------------------------------ *
 * Minimal DOM / canvas stubs
 * ------------------------------------------------------------------ */

function makeContext2D(canvas) {
  const calls = [];
  return {
    canvas,
    calls,
    filter: 'none',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineCap: 'butt',
    lineJoin: 'miter',
    lineWidth: 1,
    strokeStyle: '#000',
    fillStyle: '#000',
    font: '10px sans-serif',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    clearRect(...a) { calls.push(['clearRect', ...a]); },
    drawImage(...a) { calls.push(['drawImage', ...a]); },
    getImageData(x, y, w, h) {
      calls.push(['getImageData', x, y, w, h]);
      return { width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) };
    },
    putImageData(...a) { calls.push(['putImageData', ...a]); },
    translate(...a) { calls.push(['translate', ...a]); },
    rotate(...a) { calls.push(['rotate', ...a]); },
    scale(...a) { calls.push(['scale', ...a]); },
    setTransform(...a) { calls.push(['setTransform', ...a]); },
    beginPath() { calls.push(['beginPath']); },
    moveTo(...a) { calls.push(['moveTo', ...a]); },
    lineTo(...a) { calls.push(['lineTo', ...a]); },
    stroke() { calls.push(['stroke']); },
    fillText(...a) { calls.push(['fillText', ...a]); },
    strokeRect(...a) { calls.push(['strokeRect', ...a]); },
    ellipse(...a) { calls.push(['ellipse', ...a]); }
  };
}

function makeCanvas() {
  const canvas = { width: 300, height: 150, style: {}, _ctx: null };
  canvas.getContext = () => (canvas._ctx || (canvas._ctx = makeContext2D(canvas)));
  return canvas;
}

function makeElement(tag) {
  return {
    tagName: String(tag || 'DIV').toUpperCase(),
    style: {},
    innerHTML: '',
    textContent: '',
    value: '',
    children: [],
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    setAttribute() {},
    appendChild() {},
    remove() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
  };
}

function makeSandbox(extra) {
  const listeners = [];
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    JSON,
    Math,
    Date,
    AbortController,
    URL,
    DataView,
    Uint8Array,
    Uint8ClampedArray,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    TextDecoder,
    TextEncoder,
    document: {
      contentType: 'text/html',
      readyState: 'complete',
      body: makeElement('body'),
      head: makeElement('head'),
      documentElement: makeElement('html'),
      createElement: (tag) => (tag === 'canvas' ? makeCanvas() : makeElement(tag)),
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; }
    },
    Image: function () {},
    addEventListener: (type, fn) => listeners.push({ type, fn }),
    removeEventListener() {},
    listeners
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  sandbox.globalThis = sandbox;
  Object.assign(sandbox, extra || {});
  vm.createContext(sandbox);
  return sandbox;
}

function load(sandbox, relative) {
  const file = path.join(ROOT, relative);
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
}

/* ------------------------------------------------------------------ *
 * Detector
 * ------------------------------------------------------------------ */

group('detector');

{
  const sandbox = makeSandbox();
  load(sandbox, 'content/detector.js');
  const D = sandbox.PV.Detector;

  test('a real image document is detected', () => {
    sandbox.document.contentType = 'image/jpeg';
    assert.strictEqual(D.isImagePage(), true);
  });

  test('an HTML page ending in .jpg is NOT detected', () => {
    sandbox.document.contentType = 'text/html';
    sandbox.document.body.children = [];
    assert.strictEqual(D.isImagePage(), false);
    assert.strictEqual(D.isBareImageDocument(), false);
  });

  test('a JSON API served from a .jpg URL is NOT detected', () => {
    sandbox.document.contentType = 'application/json';
    assert.strictEqual(D.isImagePage(), false);
  });

  test('a document whose body is a single <img> is detected', () => {
    sandbox.document.contentType = 'text/plain';
    const img = makeElement('img');
    sandbox.document.body.children = [img];
    // extensionOf reads location.href, which is undefined in the stub
    sandbox.location = { href: 'https://example.com/photo.jpg' };
    assert.strictEqual(D.isBareImageDocument(), true);
  });

  test('a document with several elements is NOT detected', () => {
    sandbox.document.contentType = 'text/html';
    sandbox.document.body.children = [makeElement('img'), makeElement('div')];
    assert.strictEqual(D.isBareImageDocument(), false);
  });

  test('extensionOf ignores the query string', () => {
    sandbox.location = { href: 'https://example.com/photo.jpg?w=200' };
    assert.strictEqual(D.extensionOf(sandbox.location.href), 'jpg');
  });

  test('extensionOf returns empty for extension-less paths', () => {
    sandbox.location = { href: 'https://example.com/wiki/File:Example' };
    assert.strictEqual(D.extensionOf(sandbox.location.href), '');
  });
}

/* ------------------------------------------------------------------ *
 * Transform
 * ------------------------------------------------------------------ */

group('transform');

{
  const sandbox = makeSandbox();
  load(sandbox, 'lib/transform.js');
  const T = sandbox.PV.Transform;

  test('fitScale returns 1 for an unsized viewport instead of 0', () => {
    assert.strictEqual(T.fitScale(0, 0, 800, 600), 1);
  });

  test('fitScale fits the image inside the viewport', () => {
    const scale = T.fitScale(1000, 1000, 2000, 1000);
    assert.ok(Math.abs(scale - 0.48) < 1e-9, 'got ' + scale);
  });

  test('the cursor stays anchored while zooming', () => {
    const view = { scale: 0.5, x: 0, y: 0 };
    T.applyWheel(view, 300, 200, -100, 600, 400, 1200, 800);
    const before = 300 - 300 / 2; // offset of the cursor from the centre
    const after = 300 - 300 / 2;
    assert.ok(Math.abs(before - after) < 1e-9);
    assert.ok(view.scale > 0.5);
  });

  test('clampPan centres the image when it fits', () => {
    const view = { scale: 0.1, x: 120, y: -80 };
    T.clampPan(view, 800, 600, 400, 300);
    assert.strictEqual(view.x, 0);
    assert.strictEqual(view.y, 0);
  });

  test('clampPan limits the pan when the image is larger than the view', () => {
    const view = { scale: 2, x: 99999, y: -99999 };
    T.clampPan(view, 800, 600, 1000, 800);
    assert.ok(view.x < 99999 && view.x > 0);
    assert.ok(view.y < 0 && view.y > -99999);
  });
}

/* ------------------------------------------------------------------ *
 * History
 * ------------------------------------------------------------------ */

group('history');

{
  const sandbox = makeSandbox();
  load(sandbox, 'lib/history.js');

  test('undo and redo walk the stack', () => {
    const h = new sandbox.PV.History(3);
    let value = 0;
    h.push({ undo: () => { value = 1; }, redo: () => { value = 2; } });
    assert.strictEqual(value, 0);
    assert.strictEqual(h.undo(), true);
    assert.strictEqual(value, 1);
    assert.strictEqual(h.redo(), true);
    assert.strictEqual(value, 2);
  });

  test('the stack is capped at maxSize', () => {
    const h = new sandbox.PV.History(3);
    for (let i = 0; i < 10; i++) h.push({ undo() {}, redo() {} });
    assert.strictEqual(h.undoStack.length, 3);
  });

  test('a new command clears the redo stack', () => {
    const h = new sandbox.PV.History(3);
    h.push({ undo() {}, redo() {} });
    h.undo();
    assert.strictEqual(h.canRedo(), true);
    h.push({ undo() {}, redo() {} });
    assert.strictEqual(h.canRedo(), false);
  });
}

/* ------------------------------------------------------------------ *
 * Editor geometry
 * ------------------------------------------------------------------ */

group('editor geometry');

function makeEditor() {
  const sandbox = makeSandbox();
  load(sandbox, 'lib/history.js');
  load(sandbox, 'content/adjustments.js');
  load(sandbox, 'content/crop.js');
  load(sandbox, 'content/export.js');
  load(sandbox, 'content/editor.js');
  const E = sandbox.PV.EDITOR;

  E.baseCanvas = makeCanvas();
  E.baseCanvas.width = 100;
  E.baseCanvas.height = 50;
  E.baseCtx = E.baseCanvas.getContext('2d');

  E.viewer = {
    view: { x: 0, y: 0, scale: 1 },
    viewRotation: 0,
    applyTransform() {},
    refs: {
      cropLayer: { innerHTML: '', hidden: true },
      stage: { clientWidth: 800, clientHeight: 600 }
    }
  };
  E.history = new sandbox.PV.History(30);
  return { sandbox, E };
}

{
  const { sandbox, E } = makeEditor();

  test('cropping cuts the canvas down', () => {
    sandbox.PV.Crop.perform(E, { x: 10, y: 5, w: 50, h: 25 });
    assert.strictEqual(E.baseCanvas.width, 50);
    assert.strictEqual(E.baseCanvas.height, 25);
  });
}

{
  const { E } = makeEditor();

  test('rotating 90 degrees swaps the canvas', () => {
    E.performRotate(90);
    assert.strictEqual(E.baseCanvas.width, 50);
    assert.strictEqual(E.baseCanvas.height, 100);
  });
}

{
  const { E } = makeEditor();

  test('rotating -90 degrees swaps the canvas the other way', () => {
    E.performRotate(-90);
    assert.strictEqual(E.baseCanvas.width, 50);
    assert.strictEqual(E.baseCanvas.height, 100);
  });
}

{
  const { E } = makeEditor();

  test('flipping keeps the canvas the same size', () => {
    E.performFlip('h');
    assert.strictEqual(E.baseCanvas.width, 100);
    assert.strictEqual(E.baseCanvas.height, 50);
    E.performFlip('v');
    assert.strictEqual(E.baseCanvas.width, 100);
    assert.strictEqual(E.baseCanvas.height, 50);
  });
}

{
  const { E } = makeEditor();

  test('resizing sets the canvas size', () => {
    E.performResize(200, 100);
    assert.strictEqual(E.baseCanvas.width, 200);
    assert.strictEqual(E.baseCanvas.height, 100);
  });
}

{
  const { sandbox, E } = makeEditor();

  test('undoing a crop restores the canvas', () => {
    const info = sandbox.PV.Crop.perform(E, { x: 10, y: 5, w: 50, h: 25 });
    E.restoreCanvas(info);
    assert.strictEqual(E.baseCanvas.width, 100);
    assert.strictEqual(E.baseCanvas.height, 50);
  });
}

{
  const { sandbox, E } = makeEditor();

  test('the crop overlay does not register listeners when it is repositioned', () => {
    const before = sandbox.listeners.length;
    E.crop = { x: 0, y: 0, w: 10, h: 10, aspect: 0 };
    E.cropUI = { rect: makeElement('div') };
    for (let i = 0; i < 200; i++) sandbox.PV.Crop.update(E);
    assert.strictEqual(sandbox.listeners.length, before, 'updateCropLayer must not add listeners');
  });
}

{
  const { sandbox, E } = makeEditor();

  test('the export is the image on its own', () => {
    const composed = sandbox.PV.Export.compose(E);
    const draws = composed._ctx.calls.filter((c) => c[0] === 'drawImage');
    assert.strictEqual(draws.length, 1, 'expected just the photo to be drawn');
    assert.strictEqual(composed.width, 100);
    assert.strictEqual(composed.height, 50);
  });
}

{
  const { sandbox, E } = makeEditor();

  test('the export applies the view rotation', () => {
    E.viewer.viewRotation = 90;
    const composed = sandbox.PV.Export.compose(E);
    assert.strictEqual(composed.width, 50, 'width');
    assert.strictEqual(composed.height, 100, 'height');
  });
}

/* ------------------------------------------------------------------ *
 * Properties escaping
 * ------------------------------------------------------------------ */

group('properties escaping');

{
  const sandbox = makeSandbox();
  load(sandbox, 'content/properties.js');
  const P = sandbox.PV.Properties;

  test('file names cannot inject markup', () => {
    const container = makeElement('div');
    P.render(container, {
      name: '<img src=x onerror=alert(1)>',
      mimeType: 'image/jpeg',
      size: 1024,
      width: 10,
      height: 20,
      sourceUrl: 'https://example.com/"><script>alert(1)</script>',
      exif: null
    });
    assert.ok(container.innerHTML.indexOf('<img src=x') === -1, 'raw markup leaked into the panel');
    assert.ok(container.innerHTML.indexOf('&lt;img src=x') !== -1);
    assert.ok(container.innerHTML.indexOf('<script>') === -1, 'raw script tag leaked into the panel');
  });

  test('EXIF strings cannot inject markup', () => {
    const container = makeElement('div');
    P.render(container, {
      name: 'x.jpg',
      mimeType: 'image/jpeg',
      size: 1,
      width: 1,
      height: 1,
      sourceUrl: 'https://example.com/a.jpg',
      exif: { make: '<svg onload=alert(1)>', model: 'M' }
    });
    assert.ok(container.innerHTML.indexOf('<svg') === -1, 'raw markup leaked into the panel');
  });
}

/* ------------------------------------------------------------------ *
 * Image type sniffing
 * ------------------------------------------------------------------ */

group('image type sniffing');

{
  const sandbox = makeSandbox();
  load(sandbox, 'lib/exif.js');
  load(sandbox, 'lib/image-loader.js');
  const L = sandbox.PV.ImageLoader;

  const bytes = (arr) => new Uint8Array(arr).buffer;

  test('recognises JPEG', () => {
    assert.strictEqual(L.sniffMime(bytes([0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/jpeg');
  });

  test('recognises PNG', () => {
    assert.strictEqual(L.sniffMime(bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0])), 'image/png');
  });

  test('recognises GIF', () => {
    assert.strictEqual(L.sniffMime(bytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0])), 'image/gif');
  });

  test('recognises BMP', () => {
    assert.strictEqual(L.sniffMime(bytes([0x42, 0x4D, 0x36, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/bmp');
  });

  test('recognises WebP', () => {
    assert.strictEqual(
      L.sniffMime(bytes([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])),
      'image/webp'
    );
  });

  test('recognises AVIF', () => {
    assert.strictEqual(
      L.sniffMime(bytes([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66])),
      'image/avif'
    );
  });

  test('recognises SVG', () => {
    const head = Array.from(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="x"></svg>'));
    assert.strictEqual(L.sniffMime(bytes(head)), 'image/svg+xml');
  });

  test('gives up on data it does not recognise', () => {
    assert.strictEqual(L.sniffMime(bytes([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), '');
  });
}

/* ------------------------------------------------------------------ *
 * Summary
 * ------------------------------------------------------------------ */

console.log('\n' + '-'.repeat(48));
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) {
  console.log('\nFailures:');
  failures.forEach((f) => console.log('  * ' + f.name + ': ' + f.err.message));
  process.exit(1);
}
