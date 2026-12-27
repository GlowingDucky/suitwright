import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const single = !!process.env.SINGLE;
export default defineConfig({
  base: './',
  plugins: [react(), ...(single ? [viteSingleFile()] : [])],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, copyPublicDir: !single, assetsInlineLimit: single ? 100_000_000 : 4096 },
  define: { __SINGLE__: JSON.stringify(single) },
});
