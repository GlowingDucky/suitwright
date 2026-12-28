import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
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

/** `npm run dev` answers AI requests itself when .env.local holds a key. The key stays in this process. */
const localAi = (key: string, model?: string): Plugin => ({
  name: 'local-ai',
  configureServer(s) {
    s.middlewares.use('/ai/design', async (q, r) => {
      const { design } = (await s.ssrLoadModule('/supabase/functions/_shared/design.ts')) as typeof import('./supabase/functions/_shared/design');
      const l: Buffer[] = []; for await (const c of q) l.push(c as Buffer);
      const stop = new AbortController(); r.on('close', () => stop.abort());
      try { const a = await design(JSON.parse(Buffer.concat(l).toString() || '{}'), { key, model }, stop.signal); r.writeHead(a.status, Object.fromEntries(a.headers)); for await (const c of a.body as unknown as AsyncIterable<Uint8Array>) r.write(c); } catch { if (!r.headersSent) r.writeHead(502); }
      r.end();
    });
  },
});

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), ''), key = command === 'serve' && mode !== 'test' ? env.ANTHROPIC_API_KEY : '';
  return {
  base: './',
  plugins: [...(key ? [localAi(key, env.SUITWRIGHT_MODEL)] : []), react(), ...(single ? [viteSingleFile(), { name: 'no-install-links', transformIndexHtml: (h: string) => h.replace(/\s*<link rel="(manifest|icon|apple-touch-icon)"[^>]*>/g, '') }] : [])],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, copyPublicDir: !single, assetsInlineLimit: single ? 100_000_000 : 4096 },
  define: { __SINGLE__: JSON.stringify(single), __AI_URL__: JSON.stringify(key ? '/ai/design' : '') },
  };
});
