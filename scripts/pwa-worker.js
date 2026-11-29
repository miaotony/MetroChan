const scope = self.registration.scope;
const prefix = `metrochan:${scope}:`;
const cacheName = prefix + VERSION;
const urls = new Set(PATHS.map(path => new URL(path, scope).href));
const index = new URL('index.html', scope).href;
const assetRoot = new URL('assets/', scope).href;

async function previousCaches() {
  const names = await caches.keys();
  return names.slice(0, Math.max(0, names.indexOf(cacheName))).filter(name => name.startsWith(prefix));
}

async function appWindows() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return windows.filter(client => {
    const url = new URL(client.url);
    url.search = url.hash = '';
    return url.href === scope || url.href === index;
  });
}

self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'PAGE_READY' && event.data.build === VERSION) {
    event.waitUntil((async () => {
      const windows = await appWindows();
      if (windows.every(client => client.id === event.source?.id)) {
        await Promise.all((await previousCaches()).map(name => caches.delete(name)));
      }
    })());
  }
});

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
    const windows = await appWindows();
    for (const name of await previousCaches()) {
      if (!windows.length || !(await (await caches.open(name)).match(scope))) await caches.delete(name);
    }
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
  } else if (!urls.has(key)) {
    if (key.startsWith(assetRoot) && /-[\w-]+\.(bin|js|css)$/.test(key)) {
      event.respondWith((async () => {
        for (const name of await previousCaches()) {
          const cached = await caches.match(request, { cacheName: name });
          if (cached) return cached;
        }
        return fetch(request);
      })());
    }
    return;
  }
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key)) ?? fetch(request)));
});
