import { startRollout, checkForUpdate } from '../fixtures/pwa-rollout';
import { expect, test as base } from './fixtures';

const test = base.extend<{ rollout: Awaited<ReturnType<typeof startRollout>> }>({
  rollout: async ({ page }, use) => {
    const rollout = await startRollout();
    try {
      await page.goto(rollout.scope);
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
      await use(rollout);
    } finally {
      await rollout.close();
    }
  },
});

test('a partial rollout never prompts; a deferred update activates after the last old window closes', async ({ page, context, rollout }) => {
  const { scope, stage, version, old } = rollout;
  const dialog = page.getByRole('dialog', { name: '新版本已就绪' });
  const cache = `metrochan:${scope}:`;
  await expect(dialog).toBeHidden();
  stage.worker = version;
  expect(await checkForUpdate(page)).toBe('redundant');
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => caches.keys())).toEqual([cache + old]);
  await page.reload();
  await expect(page.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', old);

  stage.shell = version;
  expect(await checkForUpdate(page)).toBe('installed');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => caches.keys())).toContain(cache + old);
  await page.goto(new URL('/outside', scope).href);
  await expect.poll(() => page.evaluate(() => caches.keys())).toEqual([cache + version]);
  await context.setOffline(true);
  await page.goto(scope);
  await expect(page.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', version);
  await expect(page.locator('#routeResult .fare-big')).toBeVisible();
  await expect(dialog).toBeHidden();
});

test('returning to the app discovers updates, and opening another window sees the waiting release', async ({ page, context, rollout }) => {
  rollout.stage.worker = rollout.stage.shell = rollout.version;
  await page.clock.setFixedTime(new Date(Date.now() + 90_000));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const dialog = { name: '新版本已就绪' };
  await expect(page.getByRole('dialog', dialog)).toBeVisible();
  const next = await context.newPage();
  await next.goto(rollout.scope);
  await expect(next.getByRole('dialog', dialog)).toBeVisible();
});

test('reviewing a deferred update preserves the current trip through an offline reload', async ({ page, context, rollout }) => {
  const { stage, version, old, scope } = rollout;
  await page.getByRole('button', { name: '人民广场 → 迪士尼', exact: true }).click();
  await page.getByRole('button', { name: '52 次 · 26 天往返' }).click();
  await page.locator('#shareWithParams').uncheck();
  const dialog = page.getByRole('dialog', { name: '新版本已就绪' });
  stage.worker = stage.shell = version;
  expect(await checkForUpdate(page)).toBe('installed');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('人民广场 → 迪士尼');
  await expect(dialog).toContainText('52 次/月');
  await dialog.getByRole('button', { name: '稍后' }).click();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(dialog).toBeHidden();
  await expect(page.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', old);
  await page.getByRole('button', { name: '60 次 · 30 天往返' }).click();
  await page.getByRole('button', { name: '查看可用更新' }).click();
  await expect(dialog).toContainText('60 次/月');
  await context.setOffline(true);
  await dialog.getByRole('button', { name: '立即更新' }).click();
  await expect(page.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', version);
  await expect(page.locator('#fromSelPick button')).toHaveText('人民广场');
  await expect(page.locator('#toSelPick button')).toHaveText('迪士尼');
  await expect(page.locator('#ridesS2sRange')).toHaveValue('60');
  await expect(page.locator('#shareWithParams')).not.toBeChecked();
  await expect(page.locator('#updateDialog')).not.toBeVisible();
  await expect(page).toHaveURL(scope);
  expect(await page.evaluate(() => history.state?.metrochanResume)).toBeUndefined();
});

test('accepting in another tab does not reload a deferred trip or drop its cached assets', async ({ page, context, rollout }) => {
  const { scope, stage, version, old } = rollout;
  const other = await context.newPage();
  await other.goto(scope);
  await other.getByRole('button', { name: '按乘距', exact: true }).click();
  await other.locator('#kmNum').fill('43');
  await other.locator('#rides').fill('57');
  await other.evaluate(async name => {
    const cache = await caches.open(name);
    await cache.put(new URL('./assets/0-oldhash.bin', location.href), new Response('older asset'));
  }, `metrochan:${scope}:${old}`);
  stage.worker = stage.shell = version;
  expect(await checkForUpdate(page)).toBe('installed');
  await other.getByRole('button', { name: '稍后' }).click();
  await page.getByRole('button', { name: '立即更新' }).click();
  await expect(page.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', version);
  await context.setOffline(true);
  await expect(other.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', old);
  await expect(other.locator('#updateDialog')).toBeHidden();
  expect(await other.evaluate(async () => (await fetch('./assets/0-oldhash.bin')).text())).toBe('older asset');
  await page.close();
  await other.getByRole('button', { name: '查看可用更新' }).click();
  await expect(other.locator('#updateTrip')).toHaveText('按乘距 · 43 公里');
  await other.getByRole('button', { name: '立即更新' }).click();
  await expect(other.locator('meta[name="metrochan-build"]')).toHaveAttribute('content', version);
  await expect(other.locator('#panel-dist')).toBeVisible();
  await expect(other.locator('#kmNum')).toHaveValue('43');
  await expect(other.locator('#rides')).toHaveValue('57');
  await expect.poll(() => other.evaluate(() => caches.keys())).toEqual([`metrochan:${scope}:${version}`]);
});
