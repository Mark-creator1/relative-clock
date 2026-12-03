import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const base = process.env.BASE_PATH || '/';
if (!/^\/(?:[^?#\\]*\/)?$/.test(base) || base.includes('..')) throw new Error('BASE_PATH 必须是以 / 开头和结尾的站点子路径。');
await writeFile('dist/manifest.webmanifest', JSON.stringify({
  id: base, name: '相对时钟 · Relative Clock', short_name: '相对时钟', description: '从 07:00 开始，按自己的时间生活。',
  lang: 'zh-CN', start_url: base, scope: base, display: 'standalone', background_color: '#F7F7F2', theme_color: '#748E63',
  icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: `${base}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
}, null, 2));
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map(e => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
  return nested.flat();
}
const paths = (await files('dist')).filter(f => !f.endsWith('sw.js')).sort();
const hash = createHash('sha256');
for (const file of paths) { hash.update(file); hash.update(await readFile(file)); }
const version = hash.digest('hex').slice(0, 16);
const urls = paths.map(p => base + p.replace(/^dist\//, ''));
const sw = `// Generated from the exact build contents. Contains no personal data.
const PREFIX = ${JSON.stringify(`relative-clock:${base}:`)};
const CACHE = PREFIX + ${JSON.stringify(version)};
const SHELL = ${JSON.stringify(base + 'index.html')};
const PRECACHE = ${JSON.stringify(urls)};
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(SHELL)) || fetch(event.request)));
  } else if (PRECACHE.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(url.pathname)) || fetch(event.request)));
  }
});
`;
await writeFile('dist/sw.js', sw);
await writeFile('dist/.nojekyll', '');
console.log(`PWA ${version}: precached ${urls.length} local files at ${base}`);
