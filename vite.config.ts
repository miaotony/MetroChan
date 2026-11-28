import { defineConfig } from 'vite';
import { networkDefines } from './scripts/network-build.ts';

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [{
    name: 'hosted-offline-download',
    apply: 'build',
    transformIndexHtml: html => html.replace(/<template id="offline-download">([\s\S]*?)<\/template>/, '$1'),
  }],
  define: command === 'build' ? networkDefines() : undefined,
  build: { modulePreload: false, assetsInlineLimit: 0 },
}));
