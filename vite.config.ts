import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const single = !!process.env.SINGLE;
/** The pose model runs on the visitor's own device, so it is served with the app and never fetched from a third party. */
function poseModel() {
  const from = 'node_modules/@mediapipe/pose', to = 'public/pose';
  if (single || !existsSync(from)) return;
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from)) if (/\.(js|wasm|data|binarypb)$|lite\.tflite$/.test(f)) cpSync(`${from}/${f}`, `${to}/${f}`);
}
poseModel();

export default defineConfig({
  base: './',
  plugins: [react(), ...(single ? [viteSingleFile(), { name: 'no-install-links', transformIndexHtml: (h: string) => h.replace(/\s*<link rel="(manifest|icon|apple-touch-icon)"[^>]*>/g, '') }] : [])],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, copyPublicDir: !single, assetsInlineLimit: single ? 100_000_000 : 4096 },
  define: { __SINGLE__: JSON.stringify(single) },
});
