import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { preview } from 'vite';
import { expect, test } from './fixtures';

test('a partial PWA rollout preserves the old app until a complete update can take over', async ({ page, context }) => {
  const html = await readFile('dist/index.html', 'utf8');
  const worker = await readFile('dist/sw.js', 'utf8');
  const version = /name="metrochan-build" content="([0-9a-f]+)"/.exec(html)![1];
  const old = 'previous-build';
  let shellVersion = old, workerVersion = old;
  const server = await preview({
    configFile: false, base: '/app/', logLevel: 'silent', preview: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'stage-pwa-rollout',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url;
          if (path !== '/app/' && path !== '/app/sw.js' && path !== '/outside') return next();
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Content-Type', path.endsWith('.js') ? 'application/javascript' : 'text/html');
          res.end(path === '/app/' ? html.replace(version, shellVersion) : path === '/app/sw.js' ? worker.replace(version, workerVersion) : 'outside scope');
        });
      },
    }],
  });
  try {
    const scope = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}/app/`;
    const cache = `metrochan:${scope}:`;
    await page.goto(scope);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const runUpdate = () => page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const outcome = new Promise<ServiceWorkerState>(resolve => {
        registration.addEventListener('updatefound', () => {
          const candidate = registration.installing!;
          candidate.addEventListener('statechange', () => {
            if (candidate.state === 'installed' || candidate.state === 'redundant') resolve(candidate.state);
          });
        }, { once: true });
      });
      await registration.update();
      return outcome;
    });
    workerVersion = version;
    expect(await runUpdate()).toBe('redundant');
    expect(await page.evaluate(() => caches.keys())).toEqual([cache + old]);
    await page.reload();
    await expect(page.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', old);

    shellVersion = version;
    expect(await runUpdate()).toBe('installed');
    expect(await page.evaluate(() => caches.keys())).toContain(cache + old);
    await page.goto(new URL('/outside', scope).href);
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual([cache + version]);
    await context.setOffline(true);
    await page.goto(scope);
    await expect(page.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', version);
    await expect(page.locator('#routeResult .fare-big')).toBeVisible();
  } finally {
    await server.close();
  }
});
