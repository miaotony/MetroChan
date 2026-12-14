// 用本机 Chrome 将 .html/*.html 渲染为高清 PNG 到 docs/ride-calendar/figures/。
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

let playwright;
try {
  playwright = await import('playwright-core');
} catch {
  playwright = await import('/Users/miaotony/projects/MetroChan/node_modules/playwright-core/index.mjs');
}
const { chromium } = playwright;

const figuresDir = new URL('../', import.meta.url);
const htmlDir = new URL('./.html/', import.meta.url);
const names = [
  'fig1-two-cycles',
  'fig2-entry-comparison',
  'fig3-ui-desktop',
  'fig4-ui-mobile',
  'fig5-engine-holidays',
];

const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const name of names) {
    const page = await browser.newPage({
      deviceScaleFactor: 2,
      viewport: { width: 1280, height: 200 },
      colorScheme: 'light',
      locale: 'zh-CN',
    });
    await page.goto(new URL(`${name}.html`, htmlDir).href);
    const width = await page.evaluate(() => document.body.offsetWidth);
    await page.setViewportSize({ width, height: 200 });
    await page.evaluate(() => document.fonts.ready);
    const height = await page.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const outPath = fileURLToPath(new URL(`${name}.png`, figuresDir));
    await page.screenshot({ path: outPath });
    console.log(`${name}.png -> ${width}x${height}`);
    await page.close();
  }
} finally {
  await browser.close();
  rmSync(htmlDir, { recursive: true, force: true });
}
