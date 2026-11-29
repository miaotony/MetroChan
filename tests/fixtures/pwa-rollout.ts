import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { preview } from 'vite';

export async function startRollout() {
  const html = await readFile('dist/index.html', 'utf8');
  const worker = await readFile('dist/sw.js', 'utf8');
  const version = /name="metrochan-build" content="([0-9a-f]+)"/.exec(html)![1];
  const old = 'previous-build';
  const stage = { shell: old, worker: old };
  const server = await preview({
    configFile: false, base: '/app/', logLevel: 'silent', preview: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'stage-pwa-rollout',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url?.split('?')[0];
          if (path !== '/app/' && path !== '/app/sw.js' && path !== '/outside') return next();
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Content-Type', path.endsWith('.js') ? 'application/javascript' : 'text/html');
          res.end(path === '/app/' ? html.replace(version, stage.shell) : path === '/app/sw.js' ? worker.replace(version, stage.worker) : 'outside scope');
        });
      },
    }],
  });
  const scope = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}/app/`;
  return { scope, version, old, stage, close: () => server.close() };
}

export const checkForUpdate = (page: Page) => page.evaluate(async () => {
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
