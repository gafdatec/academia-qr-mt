// F27: local preview of the exported site (out/) with the same lookup as the Caddyfile:
// {path}, {path}.html, {path}/index.html, else 404.html. Dev only; production is Caddy.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../out', import.meta.url));
const PORT = Number(process.env.PORT ?? 3200);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

async function isFile(p) {
  return (await stat(p).catch(() => null))?.isFile() ?? false;
}

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  const base = normalize(join(ROOT, path));
  if (base !== ROOT && !base.startsWith(ROOT + sep)) {
    res.writeHead(400).end();
    return;
  }
  for (const candidate of [base, `${base}.html`, join(base, 'index.html')]) {
    if (await isFile(candidate)) {
      const type = path === '/opengraph-image' ? 'image/png' : TYPES[extname(candidate)];
      res.writeHead(200, { 'content-type': type ?? 'application/octet-stream' });
      createReadStream(candidate).pipe(res);
      return;
    }
  }
  res.writeHead(404, { 'content-type': TYPES['.html'] });
  createReadStream(join(ROOT, '404.html')).pipe(res);
}).listen(PORT, () => console.log(`site preview: http://localhost:${PORT}`));
