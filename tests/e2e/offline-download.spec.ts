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

function colorMetrics(color: string) {
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
  if (!rgb) throw new Error(`Expected an opaque RGB color, got ${color}`);
  const channels = rgb.slice(1).map(value => {
    const channel = Number(value) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const [red, green, blue] = channels;
  return {
    luminance: 0.2126 * red + 0.7152 * green + 0.0722 * blue,
    nearNeutral: Math.max(...channels) - Math.min(...channels) < 0.1,
  };
}

test('the download link uses contrasting theme colors for system and manual choices', async ({ page }) => {
  const link = page.locator('.foot a[download]');
  const colors = () => link.evaluate(element => {
    const { color, backgroundColor } = getComputedStyle(element);
    return { color, backgroundColor };
  });
  const toggle = page.getByRole('button', { name: '切换亮色/暗色', exact: true });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./');
  const light = await colors();
  await page.emulateMedia({ colorScheme: 'dark' });
  const dark = await colors();

  expect(dark.color).not.toBe(light.color);
  expect(dark.backgroundColor).not.toBe(light.backgroundColor);
  for (const [theme, palette] of Object.entries({ light, dark })) {
    const { luminance: foreground } = colorMetrics(palette.color);
    const { luminance: background, nearNeutral } = colorMetrics(palette.backgroundColor);
    expect(background, `${theme} background must not be near-white`).toBeLessThan(nearNeutral ? 0.75 : 0.9);
    const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    expect(contrast, `${theme} text contrast`).toBeGreaterThanOrEqual(4.5);
  }

  await toggle.click();
  await expect.poll(colors, { message: 'Manual light on a dark system' }).toEqual(light);
  await page.emulateMedia({ colorScheme: 'light' });
  await toggle.click();
  await expect.poll(colors, { message: 'Manual dark on a light system' }).toEqual(dark);
});

test('the download link shows keyboard focus and keeps its icon out of the name', async ({ page }) => {
  await page.goto('./');
  const link = page.locator('.foot a[download]');
  await expect(link).toHaveAccessibleName('下载离线版');
  await expect(link.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await page.locator('.foot .sp-issue').press('Tab');
  await expect(link.and(page.locator(':focus-visible'))).toBeVisible();
  await expect(link).not.toHaveCSS('outline-width', '0px');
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
      const icon = link.locator('svg[aria-hidden="true"]');
      await expect(icon).toHaveCSS('width', '18px');
      await expect(icon).toHaveCSS('height', '18px');
      if (mobile) {
        const box = await link.boundingBox();
        expect(box!.width, 'Compact download, not a full-width bar').toBeLessThanOrEqual(150);
        expect(box!.height, 'Touch target height').toBeGreaterThanOrEqual(44);
      }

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
