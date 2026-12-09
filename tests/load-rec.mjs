// akor-oneri.html içindeki DOM'suz betikleri (core + rec) Node'da yükler.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function loadRec() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const html = readFileSync(path.join(here, '..', 'akor-oneri.html'), 'utf8');
  const sandbox = {};
  for (const id of ['core', 'rec']) {
    const m = new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`).exec(html);
    if (!m) throw new Error(`akor-oneri.html içinde <script id="${id}"> yok`);
    new Function('globalThis', 'module', m[1])(sandbox, undefined);
  }
  return sandbox;
}
