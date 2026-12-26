import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const M = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};
http
  .createServer((q, s) => {
    // Cloudflare Pages と同じく、/x には x.html を返し、/x/ は /x へ転送する
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (u.length > 1 && u.endsWith('/')) return s.writeHead(308, { location: u.slice(0, -1) }).end();
    let f = path.join('dist', u === '/' ? 'index.html' : u);
    if (!path.extname(f)) f += '.html';
    const ok = fs.existsSync(f);
    s.writeHead(ok ? 200 : 404, { 'content-type': M[ok ? path.extname(f) : '.html'] ?? 'application/octet-stream' });
    s.end(fs.readFileSync(ok ? f : 'dist/404.html'));
  })
  .listen(4321, '127.0.0.1');
