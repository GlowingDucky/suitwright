// Runs Suitwright on a computer of your own: npm run build && npm run serve
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { ai } from './routes.ts';

const root = resolve(import.meta.dirname, '../dist'), port = +(process.env.PORT ?? 8080), host = process.env.HOST ?? '127.0.0.1', pass = process.env.SUITWRIGHT_PASSWORD ?? '';
const keys = { claude: process.env.ANTHROPIC_API_KEY, model: process.env.SUITWRIGHT_MODEL, fal: process.env.FAL_KEY };
const TYPE: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.data': 'application/octet-stream', '.binarypb': 'application/octet-stream', '.tflite': 'application/octet-stream' };
/** At home on your own network it just works. From anywhere else it wants the password, because every sculpt costs you money. */
const home = (a: string) => /^(::1$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd])/.test(a.replace(/^::ffff:/, ''));
/** A stranger's domain name that points at this computer does not count as your own network. */
const named = (h: string) => /^(\[[\da-f:]+\]|[\d.]+|[\w-]+|[\w.-]+\.(local|lan|home|internal|home\.arpa|ts\.net))(:\d+)?$/i.test(h);
const allowed = (q: IncomingMessage) => {
  if (!pass) return named(q.headers.host ?? '') && home(q.socket.remoteAddress ?? '') && !q.headers['x-forwarded-for'] && !q.headers['cf-connecting-ip'];
  const got = Buffer.from(Buffer.from((q.headers.authorization ?? '').replace(/^Basic /, ''), 'base64').toString().replace(/^[^:]*:/, '')), want = Buffer.from(pass); return got.length === want.length && timingSafeEqual(got, want);
};
/** Another site open in the same browser may not spend your credits. */
const foreign = (q: IncomingMessage) => { const s = q.headers['sec-fetch-site']; return !!s && s !== 'same-origin' && s !== 'none'; };

export const server = createServer(async (q, r) => {
  const url = new URL(q.url ?? '/', 'http://x'), isAi = url.pathname.startsWith('/ai/');
  if (pass ? !allowed(q) : isAi && !allowed(q)) { r.writeHead(pass ? 401 : 403, pass ? { 'www-authenticate': 'Basic realm="Suitwright"' } : {}); r.end(pass ? '' : JSON.stringify({ error: 'off' })); return; }
  if (isAi) {
    if (foreign(q)) { r.writeHead(403); r.end(); return; }
    const stop = new AbortController(); r.on('close', () => stop.abort());
    try {
      const a = await ai(new Request(url, { method: q.method, headers: q.headers as Record<string, string>, signal: stop.signal, ...(q.method === 'POST' ? { body: Readable.toWeb(q) as ReadableStream, duplex: 'half' } : {}) } as RequestInit), keys);
      r.writeHead(a.status, Object.fromEntries(a.headers)); if (a.body) for await (const c of a.body as unknown as AsyncIterable<Uint8Array>) r.write(c);
    } catch (e) { if (!stop.signal.aborted) console.error(e); if (!r.headersSent) r.writeHead(502); }
    r.end(); return;
  }
  let path = '/'; try { path = decodeURIComponent(url.pathname); } catch { r.writeHead(400); r.end(); return; }
  const f = join(root, normalize(path).replace(/^([/\\]|\.\.)+/, '')), file = existsSync(f) && statSync(f).isFile() ? f : join(root, 'index.html');
  if (!file.startsWith(root + sep) || !existsSync(file)) { r.writeHead(404); r.end('Run npm run build first.'); return; }
  r.writeHead(200, { 'content-type': TYPE[extname(file)] ?? 'application/octet-stream', 'cache-control': /assets/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }); createReadStream(file).pipe(r);
});
server.listen(port, host, () => console.log(`Suitwright on http://${host}:${(server.address() as { port: number }).port}\nAI designer ${keys.claude ? 'on' : 'off, set ANTHROPIC_API_KEY'}, sculpts ${keys.fal ? 'on' : 'off, set FAL_KEY'}${pass ? ', behind a password' : host === '127.0.0.1' ? '' : ', AI only for your own network'}`));
