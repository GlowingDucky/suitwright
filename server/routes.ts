import { design, find } from '../supabase/functions/_shared/design.ts';
import { check, drawViews, ENGINES, fetchFile, sculpt, setKey, type View, VIEWS_PRICE, why } from './sculpt.ts';

export interface Keys { claude?: string; model?: string; fal?: string }
const json = (o: object, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const MOST = 40_000_000, TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const pic = (q: unknown): Blob | null => { const p = q as { type?: string; data?: string }; return p && TYPES.includes(p.type!) && typeof p.data === 'string' && p.data.length < 14_000_000 && /^[A-Za-z0-9+/]+=*$/.test(p.data) ? new Blob([Buffer.from(p.data, 'base64')], { type: p.type }) : null; };

/** Everything under /ai/. Used by `npm run dev` and by `npm run serve`. */
export async function ai(req: Request, keys: Keys): Promise<Response> {
  const url = new URL(req.url), path = url.pathname.replace(/^.*\/ai\//, ''), q = url.searchParams;
  if (path === 'status') return json({ design: !!keys.claude, sculpt: !!keys.fal, engines: ENGINES, views: VIEWS_PRICE });
  if (req.method === 'POST' && +(req.headers.get('content-length') ?? 0) > MOST) return json({ error: 'size' }, 413);
  const body = async () => (await req.json().catch(() => ({}))) as Record<string, any>;
  if (path === 'design' || path === 'find') { if (!keys.claude) return json({ error: 'off' }, 503); return (path === 'design' ? design : find)(await body(), { key: keys.claude, model: keys.model }, req.signal); }
  if (!keys.fal) return json({ error: 'off' }, 503);
  setKey(keys.fal);
  try {
    if (path === 'views' && req.method === 'POST') { const b = await body(), refs = (Array.isArray(b.pictures) ? b.pictures : []).slice(0, 6).map(pic).filter((p): p is Blob => !!p); if (!refs.length) return json({ error: 'picture' }, 400); return json(await drawViews(String(b.piece ?? 'one piece of armour').slice(0, 120), String(b.note ?? '').slice(0, 400), refs)); }
    if (path === 'sculpt' && req.method === 'POST') {
      const b = await body(), v: Partial<Record<View, Blob>> = {}; for (const k of ['front', 'left', 'back', 'right'] as View[]) { const p = pic(b.views?.[k]); if (p) v[k] = p; }
      if (!v.front || !Object.hasOwn(ENGINES, b.engine)) return json({ error: 'picture' }, 400); return json(await sculpt(b.engine, b.fine === true, v));
    }
    if (path === 'job') return json(await check({ model: q.get('model') ?? '', id: q.get('id') ?? '' }));
    if (path === 'file') return fetchFile(q.get('u') ?? '');
  } catch (e: any) { console.error('fal answered', e?.status ?? '', why(e)); return json({ error: e?.status === 401 || e?.status === 403 ? 'key' : e?.status === 402 ? 'money' : 'ai', why: why(e) }, 502); }
  return json({ error: 'nothing here' }, 404);
}
