const scope = self.registration.scope;
const prefix = `metrochan:${scope}:`;
const cacheName = prefix + VERSION;
const urls = new Set(PATHS.map(path => new URL(path, scope).href));
const index = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll(Array.from(urls, url => new Request(url, { cache: 'no-cache' })));
      const shell = await cache.match(scope);
      if (!shell || !(await shell.text()).includes(VERSION)) throw new Error('App shell and worker builds differ');
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  let key = url.href;
  if (request.mode === 'navigate') {
    url.search = url.hash = '';
    if (url.href !== scope && url.href !== index) return;
    key = scope;
  } else if (!urls.has(key)) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key)) ?? fetch(request)));
});
