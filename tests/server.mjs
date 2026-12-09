import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number(process.env.PORT || 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    let pathname = decodeURIComponent(url.pathname);
    const hookRoute = pathname.startsWith('/__hp020__/');
    if (hookRoute) pathname = pathname.slice('/__hp020__'.length);
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    const file = resolve(root, `.${pathname}`);
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    let body = await readFile(file);
    if (hookRoute && pathname === '/index.html') {
      const token = 'await planDbPutMany(entries);try{const previous=';
      const html = body.toString();
      if (!html.includes(token)) throw new Error('HP-020 test hook anchor not found');
      body = Buffer.from(html.replace(token, 'await planDbPutMany(entries);if(window.__hpTestHooks?.afterMediaCommit)await window.__hpTestHooks.afterMediaCommit();try{const previous='));
    }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1');
