# Auvia Image

A Chrome (Manifest V3) extension that replaces Chrome's default image page
with a Microsoft Photos-style viewer and editor.

## Features

- **Viewer** — the photo opens **fitted to the window**, and you zoom in
  from there. Wheel zoom is anchored at the cursor, double-click toggles
  between fit and 100 %, the zoom readout doubles as a fit button, and
  there is a blurred backdrop, fullscreen and a live zoom readout. The
  readout is relative to the fitted view, so the photo as it opens reads
  **100 %** and zooming in counts up from there.
  Fullscreen is for looking at the photo, so the bars and the panel get out
  of the way and the image takes the whole screen - the stage gives up the
  room it was keeping for the bars, so the photo is centred on the full
  height. The **whole document** goes fullscreen, so nothing of the page
  underneath shows through, and **Escape** leaves it.
- **Panning** — drag a zoomed image to move it. Native drag-to-copy is
  disabled, so a drag always pans rather than dragging the image out of the
  page. While a brush, shape or text tool is selected the left button draws,
  so the **middle mouse button** pans instead.
- **Properties** — file name, type, size, dimensions and a full EXIF readout
  (camera, lens, exposure, GPS).
- **Editor** — crop with aspect presets, rotate/flip, resize and adjustments.
  The dropdowns are custom widgets (not native selects) so they look the
  same on every platform; they are keyboard accessible and shown with the
  Popover API, so they are never clipped by the panel.
- **Adjustments** — brightness, contrast, saturation and hue are live CSS
  filters. Temperature, exposure, shadows and highlights need real per-pixel
  maths, so they are computed in a worker.
- **Reset** — discards every edit and puts the image back the way it was
  loaded. The reset is itself undoable, so nothing is lost by accident.
- **Export** — PNG, WebP or JPEG, with the original EXIF block preserved.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Ctrl+Z` | Undo |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Redo |
| `Ctrl+S` | Export / save as |
| `F` | Fullscreen |
| `O` | Open an image from this computer |
| `+` / `-` / `0` | Zoom in / out / fit to window || `Middle drag` | Pan, even while the editor is open |
| `Escape` | Leave fullscreen, or close the panel |

## Installing

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select this folder.
3. Open any image URL (for example `https://example.com/photo.jpg`).

To edit local files, also enable **Allow access to file URLs** on the
extension's details page.

## How it decides to take over a page

The content script is injected on URLs that look like images, but it only
replaces the page when the document itself reports an `image/*` content type.
A URL that merely ends in `.jpg` — a Wikipedia article, a GitHub blob, a JSON
API — is left completely alone. As a second chance, a document whose body is
nothing but a single `<img>` is treated as an image page.

## Permissions

| Permission | Why |
| --- | --- |
| `host_permissions: <all_urls>` | The background worker fetches the image bytes. A content-script fetch is bound by the *page's* CORS policy, so cross-origin images would otherwise be unreadable and uneditable. |
| `web_accessible_resources` | The stylesheet and the adjustment worker are loaded from the extension origin. |

No `permissions` (and therefore no `activeTab`, `tabs` or `downloads`) are
requested.

## Opening a local file

Press **o** (or drop a file onto the viewer) to open an image from this
computer.

- If the photo on screen is a **local file**, the extension re-reads that
  very file, which makes it editable — no file picker, no hunting for the
  same photo again. This works when **Allow access to file URLs** is enabled
  on the extension's details page. If the file still cannot be read, the
  file picker opens as a fallback.
- Otherwise the **file picker** opens and the file you pick is loaded and
  fully editable. The bytes come straight from the browser, so this needs
  **no permissions at all** and works on any page, including `http://`.

Opening a `file:///…` URL directly is the other way in. The extension can
*display* such a file (with **Allow access to file URLs** enabled), and
pressing **o** then makes that same photo editable. Without the toggle the
file is still shown, but view-only — the Edit button says so.

## Which images can be edited

Editing needs the image's pixels, and reading pixels back from a canvas is
only possible when the image is not from another origin. The loader tries
three routes, in order:

1. **The background worker** fetches the bytes. It holds host permissions,
   so this works for every site regardless of CORS headers.
2. **A direct fetch** from the content script, for same-origin images and
   images that send `Access-Control-Allow-Origin`.
3. **The `<img>` element alone.** The image is still shown, and if it
   happens to be same-origin its pixels can be read back, so it is editable
   too.

When the bytes are in hand, the type is taken from the bytes themselves
rather than from the `Content-Type` header, because servers routinely send
`application/octet-stream` for images. JPEG, PNG, GIF, WebP, BMP, AVIF and
SVG are all recognised and editable.

If an image cannot be edited, the Edit button's tooltip and the panel say
why, instead of just refusing.

Local files (`file://`) are read by the background worker like any other
URL, which works when **Allow access to file URLs** is enabled. If they
cannot be read at all, the image is still shown but view-only — use **Open**
to pick it from disk.

## Layout

```
manifest.json          extension manifest
background.js          service worker: fetches image bytes for the editor
lib/
  transform.js         pan / zoom / fit maths
  exif.js              EXIF parser and JPEG EXIF preservation
  image-loader.js      byte loading, with the background worker and a
                       same-origin fallback
  history.js           undo / redo stack
  adjust-worker.js     client for the adjustment worker
content/
  detector.js          decides whether a page is an image page
  bootstrap.js         injects the shadow DOM host
  bars.js              top and bottom tool bars
  panels.js            side panel, open/close, discard confirmation
  viewer.js            stage, zooming, panning, fullscreen
  properties.js        properties panel
  dropdown.js          custom dropdown widget
  adjustments.js       CSS filter engine
  crop.js              crop tool
  export.js            composing and downloading the result
  editor.js            the editor that ties the tools together
  shortcuts.js         keyboard shortcuts
workers/
  adjust.worker.js     full-resolution temperature / exposure / shadows /
                       highlights, computed off the main thread
ui/viewer.css          all styling (scoped to the shadow tree)
icons/                 icon.svg plus the PNG sizes, generated by
                       tools/make-icons.js
```

### How the adjustments work

Brightness, contrast, saturation and hue are live CSS filters on the canvas,
so they cost nothing while the slider is moving. Temperature, exposure,
shadows and highlights need real per-pixel maths, so they are computed in a
worker and written back into the canvas. Both kinds are baked into the pixels
before a crop, rotate, flip, resize or export.

### Why the overlay is a separate canvas

Brush strokes, shapes and text live on their own transparent canvas above
the image. That keeps the eraser from punching through the photo, lets the
overlays be transformed along with the pixels, and means the export can
composite them exactly as they are shown.

## Tests

```bash
node test/run-tests.js          # logic tests, no browser needed
node test/serve.js 8731         # then open the harness in a browser
```

`test/run-tests.js` covers the detector, the pan/zoom maths, the history
stack, the editor's geometry and overlay bookkeeping, and the output
escaping. `test/browser-harness.html` runs the same code inside a real
browser and posts its results back to the server, which prints them.

`test/visual.html` renders the viewer with a sample image for a quick look.

## Regenerating the icons

```bash
node tools/make-icons.js
```

`icons/icon.svg` is the source of the glyph — two overlapping sheets with a
photo mark. The script rasterises the same geometry into the PNG sizes that
Chrome needs for the toolbar, drawn in white on the gradient tile so it
stays legible on a light and on a dark toolbar. `test/icon-preview.html`
shows them all side by side.

## License

This project is licensed under the [MIT License](LICENSE).
