import { defineConfig } from 'vite';
import { hostedApp } from './scripts/hosted-app.ts';
import { networkDefines } from './scripts/network-build.ts';

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [hostedApp()],
  define: command === 'build' ? networkDefines() : undefined,
  build: { modulePreload: false, assetsInlineLimit: 0 },
}));
