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
      let html = body.toString();
      for (const name of ['IMPORT_BEFORE_JOURNAL','IMPORT_MEDIA_COMMITTED','IMPORT_METADATA_COMMITTED','IMPORT_CONFIRMED','RECOVERY_METADATA_RESTORED','RECOVERY_COMPLETE']) {
        const marker='// '+name;
        if (!html.includes(marker)) throw new Error('Recovery hook anchor missing: '+name);
        html=html.replace(marker, marker+'\n        if(window.__hpTestHooks?.point)await window.__hpTestHooks.point("'+name+'");');
      }
      html=html.replace('// IMPORT_MEDIA_COMMITTED', '// IMPORT_MEDIA_COMMITTED\n        if(window.__hpTestHooks?.afterMediaCommit)await window.__hpTestHooks.afterMediaCommit();');
      html=html.replace('    render();if(expectedRaw', '    window.__hpStorage={prepareModel,importBackupV12,recoverImport};\n    render();if(expectedRaw');
      body=Buffer.from(html);

    }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1');
