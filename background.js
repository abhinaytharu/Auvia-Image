/**
 * Background service worker.
 *
 * Its only job is to fetch image bytes on behalf of the content script.
 * A content-script fetch is bound by the *page's* CORS policy, so images on
 * hosts that do not send `Access-Control-Allow-Origin` can never be read.
 * The worker holds `host_permissions`, so its own fetch is unrestricted.
 */

const MAX_BYTES = 96 * 1024 * 1024;

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function fetchImage(url) {
  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'force-cache',
    redirect: 'follow'
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_BYTES) {
    throw new Error('image too large: ' + buffer.byteLength + ' bytes');
  }

  return {
    base64: toBase64(buffer),
    mimeType: response.headers.get('content-type') || '',
    size: buffer.byteLength,
    lastModified: response.headers.get('last-modified') || ''
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'pv:fetch-image') return false;

  fetchImage(message.url).then(
    (data) => sendResponse({ ok: true, data: data }),
    (error) => sendResponse({ ok: false, error: String((error && error.message) || error) })
  );
  return true; // keep the message channel open for the async reply
});
