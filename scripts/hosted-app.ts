import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export function hostedApp(): Plugin {
  return {
    name: 'metrochan-hosted-app',
    apply: 'build',
    transformIndexHtml(html) {
      return {
        html: html.replace(/<template id="hosted-actions">([\s\S]*?)<\/template>/, '$1'),
        tags: [
          { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' } },
          { tag: 'link', attrs: { rel: 'apple-touch-icon', sizes: '192x192', href: './icons/metro-192.png' } },
          { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: '魔都地铁酱' } },
        ],
      };
    },
    async writeBundle({ dir }) {
      if (!dir) throw new Error('Expected a site output directory');
      const worker = await readFile(new URL('./pwa-worker.js', import.meta.url), 'utf8');
      const files = ['index.html', 'favicon.svg', 'manifest.webmanifest'];
      for (const folder of ['assets', 'icons']) {
        for (const name of (await readdir(join(dir, folder))).sort()) files.push(`${folder}/${name}`);
      }
      const paths = files.map(name => name === 'index.html' ? './' : `./${name}`);
      const hash = createHash('sha256').update(worker).update(JSON.stringify(paths));
      for (const name of files) hash.update(await readFile(join(dir, name)));
      const version = hash.digest('hex').slice(0, 20);
      const entry = join(dir, 'index.html');
      const html = await readFile(entry, 'utf8');
      await writeFile(entry, html.replace('</head>', `<meta name="metrochan-build" content="${version}">\n</head>`));
      await writeFile(join(dir, 'sw.js'), `const VERSION = ${JSON.stringify(version)};\nconst PATHS = ${JSON.stringify(paths)};\n${worker}`);
    },
  };
}
