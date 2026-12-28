import { FIND, LIMITS, question, RULES } from './ask.ts';

type Pic = { type: string; data: string };
export interface Env { key: string; model?: string }
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const no = (status: number, error: string) => new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json' } });
const pic = (p: unknown): Pic | null | false => {
  if (p === undefined || p === null) return null;
  const q = p as Pic; return TYPES.includes(q.type) && typeof q.data === 'string' && q.data.length < LIMITS.image * 1.4 && /^[A-Za-z0-9+/]+=*$/.test(q.data) ? { type: q.type, data: q.data } : false;
};

/**
 * Turns a request from the app into a stream of design lines. The browser sends words and pictures, never the
 * instructions, so this cannot be used for anything but armour. Pictures are passed on and not kept.
 */
export async function design(body: unknown, env: Env, signal?: AbortSignal): Promise<Response> {
  const b = (body ?? {}) as Record<string, unknown>, pictures = (Array.isArray(b.pictures) ? b.pictures : []).slice(0, 4).map(pic), render = pic(b.render), words = typeof b.words === 'string' ? b.words.slice(0, LIMITS.words) : '', old = typeof b.design === 'string' ? b.design : undefined;
  if (pictures.some((p) => !p) || render === false) return no(400, 'picture');
  if (old !== undefined && old.length > LIMITS.design) return no(400, 'size');
  if (!words.trim() && !pictures.length && old === undefined) return no(400, 'empty');
  const text = question({ words, follow: b.follow === 'close' ? 'close' : 'mood', pictures: pictures.length, only: (Array.isArray(b.only) ? b.only : []).filter((p): p is string => typeof p === 'string').slice(0, 20), design: old, render: !!render });
  return tell([...pictures, render].filter((p): p is Pic => !!p), RULES, text, 32000, env, signal);
}
/** Marks the separate pieces in a few pictures. */
export async function find(body: unknown, env: Env, signal?: AbortSignal): Promise<Response> {
  const l = (body as { pictures?: unknown[] })?.pictures, p = (Array.isArray(l) ? l : []).slice(0, 6).map(pic); if (!p.length || p.some((q) => !q)) return no(400, 'picture');
  return tell(p as Pic[], FIND, 'Mark the pieces.', 8000, env, signal);
}
async function tell(pics: Pic[], system: string, text: string, max: number, env: Env, signal?: AbortSignal): Promise<Response> {
  const images = pics.map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data } }));
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal,
    headers: { authorization: `Bearer ${env.key}`, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
    body: JSON.stringify({ model: env.model || 'claude-sonnet-5-6', max_tokens: max, stream: true, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content: [...images, { type: 'text', text }] }] }),
  });
  if (!r.ok || !r.body) { console.error('AI answered', r.status, (await r.text().catch(() => '')).slice(0, 400)); return no(r.status === 429 || r.status === 529 ? 429 : 502, r.status === 429 || r.status === 529 ? 'busy' : 'ai'); }
  return new Response(r.body.pipeThrough(textOnly()), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

/** Keeps only the words out of the event stream. Ends with a line {"end":"…"} when it did not finish by itself. */
export function textOnly(): TransformStream<Uint8Array, Uint8Array> {
  const dec = new TextDecoder(), enc = new TextEncoder(); let rest = '', stop = '';
  const eat = (line: string, c: TransformStreamDefaultController<Uint8Array>) => {
    if (!line.startsWith('data:')) return; let e: any; try { e = JSON.parse(line.slice(5)); } catch { return; }
    if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') c.enqueue(enc.encode(e.delta.text));
    else if (e.type === 'message_delta' && e.delta?.stop_reason) stop = e.delta.stop_reason; else if (e.type === 'error') stop = 'error';
  };
  return new TransformStream({
    transform(chunk, c) { rest += dec.decode(chunk, { stream: true }); const l = rest.split('\n'); rest = l.pop()!; for (const q of l) eat(q.trimEnd(), c); },
    flush(c) { eat(rest, c); if (stop !== 'end_turn') c.enqueue(enc.encode(`\n{"end":"${stop.replace(/\W/g, '') || 'lost'}"}\n`)); },
  });
}
