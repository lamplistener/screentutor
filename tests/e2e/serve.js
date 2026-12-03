// Static server for the E2E fixture pages (playwright.config webServer).
// Zero dependencies: node tests/e2e/serve.js  ->  http://127.0.0.1:8899
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';

const ROOT = join(import.meta.dirname, 'fixtures');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json'
};

createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  const file = join(ROOT, url === '/' ? 'article.html' : url.replace(/^\//, ''));
  if (!file.startsWith(ROOT) || !existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('not found: ' + url);
  }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(8899, '127.0.0.1', () => console.log('fixtures on http://127.0.0.1:8899'));
