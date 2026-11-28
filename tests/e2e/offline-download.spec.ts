import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from './fixtures';

const filename = 'MetroChan-offline.html';
const release = new URL(`../../release/${filename}`, import.meta.url);

test.skip(resolve(process.env.TEST_SITE ?? 'dist') !== resolve('dist') || process.env.CAPTURE_BASELINE === '1',
  'Only the production website ships the offline download');

test('loading the homepage does not request the offline HTML', async ({ page, context }) => {
  const requests: string[] = [];
  context.on('request', request => {
    if (new URL(request.url()).pathname.endsWith(`/${filename}`)) requests.push(request.url());
  });
  await page.goto('./');
  await expect(page.locator('#routeResult .fare-big')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(requests, 'Offline HTML requested without a click').toEqual([]);
});

for (const mobile of [false, true]) {
  test.describe(mobile ? 'mobile' : 'desktop', () => {
    test.use({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile, hasTouch: mobile,
    });

    test('the footer downloads the portable release from this deployment', async ({ page, baseURL, browser }, info) => {
      await page.goto('./');
      const link = page.locator('.foot a').and(page.getByRole('link', { name: '下载离线版', exact: true }));
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', `./${filename}`);
      await expect(link).toHaveAttribute('download', filename);

      const [download] = await Promise.all([page.waitForEvent('download'), mobile ? link.tap() : link.click()]);
      expect(download.url()).toBe(new URL(filename, baseURL).href);
      expect(download.suggestedFilename()).toBe(filename);
      const saved = info.outputPath(filename);
      await download.saveAs(saved);
      const [actual, expected] = await Promise.all([readFile(saved), readFile(release)]);
      expect(actual.equals(expected), 'Downloaded bytes differ from the release HTML').toBe(true);

      const offline = await browser.newPage({ offline: true, serviceWorkers: 'block' });
      try {
        await offline.goto(pathToFileURL(saved).href);
        await expect(offline.locator('#routeResult .fare-big')).toHaveText(/^\d+(?:\.\d+)?元$/);
      } finally {
        await offline.close();
      }
    });
  });
}
