/**
 * Static file server for the browser harness.
 *
 *   node test/serve.js [port]
 *
 * The harness page POSTs its results back to /results, where they are
 * printed to stdout and the server shuts itself down.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.argv[2]) || 8731;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json'
};

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/results') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const results = JSON.parse(body);
        results.forEach((r) => {
          console.log((r.ok ? '  ok   ' : '  FAIL ') + r.name + (r.detail ? '  [' + r.detail + ']' : ''));
        });
        const failed = results.filter((r) => !r.ok).length;
        console.log('\n' + (results.length - failed) + ' passed, ' + failed + ' failed');
      } catch (e) {
        console.log('could not parse results: ' + body);
      }
      res.writeHead(204);
      res.end();
      setTimeout(() => process.exit(0), 200);
    });
    return;
  }

  const url = decodeURIComponent(req.url.split('?')[0]);

  // A route that serves a real PNG but lies about the content type, the
  // way many CDNs do.
  let target = url === '/' ? '/test/browser-harness.html' : url;
  let type = null;
  if (url === '/wrong-type.png') {
    target = '/icons/icon32.png';
    type = 'application/octet-stream';
  }

  const file = path.normalize(path.join(ROOT, target));

  if (!file.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }

  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': type || TYPES[path.extname(file)] || 'application/octet-stream',
      // The harness is edited between runs, so it must never be cached.
      'Cache-Control': 'no-store, must-revalidate'
    });
    res.end(data);
  });
});

server.listen(PORT, () => console.log('serving ' + ROOT + ' on http://localhost:' + PORT));
