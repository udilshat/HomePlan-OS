import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const inline = scripts.filter(([, attrs]) => !/\bsrc\s*=/.test(attrs));
if (inline.length === 0) throw new Error('index.html has no inline application scripts');
for (const [, , source] of inline) new Function(source);
console.log(`Проверен синтаксис ${inline.length} встроенных скриптов index.html`);
