import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';

const source = await readFile(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const directory = new URL('../public/icons/', import.meta.url);
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
try {
  const page = await browser.newPage();
  for (const size of [192, 512]) {
    const url = await page.evaluate(async ({ source, size }) => {
      const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
      svg.setAttribute('viewBox', '-16 -16 544 544');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      for (const background of svg.querySelectorAll('rect')) background.remove();
      const image = new Image();
      image.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const context = canvas.getContext('2d');
      context.fillStyle = '#EE322B';
      context.fillRect(0, 0, size, size);
      context.drawImage(image, 0, 0);
      return canvas.toDataURL();
    }, { source, size });
    const png = PNG.sync.read(Buffer.from(url.split(',')[1], 'base64'));
    await writeFile(new URL(`metro-${size}.png`, directory), PNG.sync.write(png, { colorType: 2 }));
  }
} finally {
  await browser.close();
}
