import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { routeCases } from '../fixtures/routes';
import { expect, test } from './fixtures';

test.skip(resolve(process.env.TEST_SITE ?? 'dist') !== resolve('dist') || process.env.CAPTURE_BASELINE === '1',
  'Only the production website is installable');

test('the manifest installs a standalone app with icons on this deployment', async ({ page, request, baseURL, browserName }) => {
  await page.goto('./');
  const href = await page.locator('link[rel="manifest"]').evaluate((link: HTMLLinkElement) => link.href);
  const response = await request.get(href);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ display: 'standalone', lang: 'zh-CN', short_name: '魔都地铁酱' });
  if (browserName === 'chromium') {
    const devtools = await page.context().newCDPSession(page);
    const interpreted = await devtools.send('Page.getAppManifest');
    expect(interpreted.errors).toEqual([]);
    expect(interpreted.manifest).toMatchObject({ id: baseURL, scope: baseURL, startUrl: baseURL });
  }
  for (const size of [192, 512]) {
    const icon = manifest.icons.find((entry: { sizes: string }) => entry.sizes === `${size}x${size}`);
    const image = await request.get(new URL(icon.src, href).href);
    expect(image.ok()).toBe(true);
    const png = PNG.sync.read(await image.body());
    expect([png.width, png.height]).toEqual([size, size]);
    if (size === 512) expect(icon.purpose.split(' ')).toContain('maskable');
  }
  const apple = await page.locator('link[rel="apple-touch-icon"]').evaluate((link: HTMLLinkElement) => link.href);
  expect(apple).toBe(new URL(manifest.icons[0].src, href).href);
});

test('the install button hands a user gesture to the native prompt only once', async ({ page }) => {
  await page.addInitScript(() => window.addEventListener('beforeinstallprompt', event => {
    if (event.isTrusted) { event.preventDefault(); event.stopImmediatePropagation(); }
  }));
  await page.goto('./');
  const calls = await page.evaluateHandle(() => {
    const state = { calls: 0, prevented: false };
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => { state.calls++; }, userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    state.prevented = !window.dispatchEvent(event);
    return state;
  });
  const install = page.getByRole('button', { name: '添加到桌面' });
  expect(await calls.jsonValue()).toEqual({ calls: 0, prevented: true });
  await install.click();
  expect(await calls.jsonValue()).toEqual({ calls: 1, prevented: true });
  await install.click();
  await expect(page.locator('#installHelp')).toBeVisible();
  expect(await calls.jsonValue()).toEqual({ calls: 1, prevented: true });
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(install).toBeHidden();
  await expect(page.locator('#installSteps')).toBeHidden();
});

test('iOS has manual Home Screen steps and no reinstall button in the app', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) Mobile Safari/604.1' });
    Object.defineProperty(navigator, 'standalone', { value: location.search === '?installed' });
    window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); event.stopImmediatePropagation(); });
  });
  await page.goto('./');
  const install = page.getByRole('button', { name: '添加到桌面' });
  await install.click();
  await expect(page.locator('#installHelp')).toContainText('「分享」→「添加到主屏幕」');
  await install.press('Enter');
  await expect(page.locator('#installHelp')).toBeHidden();
  await page.goto('./?installed');
  await expect(install).toBeHidden();
  await expect(page.locator('#offlineState')).toBeVisible();
});

test('a fresh offline launch restores a shared trip and serves never-viewed official routes', async ({ page, context, baseURL }) => {
  const prefix = `metrochan:${baseURL}:`;
  const neighbor = `metrochan:${baseURL}neighbor/:v1`;
  await page.goto('./manifest.webmanifest');
  await page.evaluate(async ([old, other]) => {
    await Promise.all([caches.open(old), caches.open(other)]);
  }, [prefix + 'obsolete', neighbor]);
  await page.goto('./');
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL), { timeout: 15_000 })
    .toBe(new URL('sw.js', baseURL).href);
  const contents = await page.evaluate(async prefix => {
    const keys = await caches.keys();
    const current = keys.filter(key => key.startsWith(prefix));
    const cache = await caches.open(current[0]);
    return { keys, current, urls: (await cache.keys()).map(request => request.url) };
  }, prefix);
  expect(contents.current).toHaveLength(1);
  expect(contents.keys).not.toContain(prefix + 'obsolete');
  expect(contents.keys).toContain(neighbor);
  expect(contents.urls.every(url => url.startsWith(baseURL!))).toBe(true);
  expect(contents.urls.filter(url => /\/\d+-[\w-]+\.bin$/.test(url))).toHaveLength(27);
  expect(contents.urls.some(url => /MetroChan-offline\.html|og\.png/.test(url))).toBe(false);

  await page.close();
  await context.setOffline(true);
  const launch = await context.newPage();
  const { from, to, plans, newFare } = routeCases.long;
  const query = new URLSearchParams({ from, to, rides: '52' });
  const response = await launch.goto(`./?${query}#s2s`);
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(launch.locator('#ridesS2s')).toHaveValue('52');
  const result = launch.locator('#routeResult');
  await expect(result.locator('.fm-1')).toHaveText('官方实测票价');
  await expect(result.locator('.fare-big')).toHaveText(`${newFare}元`);
  await expect(result.locator('.jny-name')).toHaveText([from, ...plans[0].via, to]);
  await expect(result.getByRole('img', { name: /上海地铁线路图/ })).toBeVisible();
  const start = await launch.goto('./');
  expect(start?.fromServiceWorker()).toBe(true);
  await expect(launch.locator('#routeResult .fare-big')).toBeVisible();
});
