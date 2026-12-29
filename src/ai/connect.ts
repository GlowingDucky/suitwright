import { db } from '../api';
import { FIND, LIMITS, question, type Query, RULES } from '../../supabase/functions/_shared/ask';

export type Fail = 'off' | 'denied' | 'busy' | 'today' | 'signin' | 'picture' | 'refused' | 'lost' | 'stopped';
export class AiError extends Error { constructor(readonly code: Fail) { super(code); } }
export interface Ask { words: string; follow: 'close' | 'mood'; pictures: Blob[]; only: string[]; design?: string; render?: Blob }
export interface Ai {
  /** Who answers: the viewer's own Claude in the preview, or this site's server. */
  via: 'claude' | 'server'; pictures: boolean;
  /** Calls `on` with the whole text so far. Resolves true when the answer was cut short. */
  ask: (a: Ask, on: (all: string) => void, signal: AbortSignal) => Promise<boolean>;
  /** Marks the separate pieces in pictures. Resolves the raw answer. */
  find: (pictures: Blob[], signal: AbortSignal) => Promise<string>;
}
/** The 3D generators this page can reach: through a server of your own, or through the viewer's fal connector in Claude. */
export interface Shop { engines: Record<string, { name: string; price: number; fine: number }>; views: number; via?: 'fal' }
export { LIMITS };
const query = (a: Ask): Query => ({ words: a.words, follow: a.follow, pictures: a.pictures.length, only: a.only, design: a.design, render: !!a.render });
/** The full question as one text, for people who would rather paste it into an AI chat of their own. */
export const asText = (a: Ask) => `${RULES}\n\n# The request\n${question(query(a))}`;

const HOST: Record<string, Fail> = { cancelled: 'stopped', not_granted: 'denied', sampling_disabled: 'denied', not_declared: 'off', capability_disabled: 'off', capability_removed: 'off', images_unavailable: 'picture', image_rejected: 'picture', rate_limited: 'busy', refused: 'refused', session_expired: 'signin' };
function fromClaude(sample: any, limits: any): Ai {
  const say = async (content: string, images: Blob[], on: (t: string) => void, signal: AbortSignal) => { try { return await sample([{ role: 'user', content }], { onText: (t: { text: string }) => on(t.text), signal, cache: false, ...(images.length ? { images } : {}) }); } catch (e: any) { throw new AiError(HOST[e?.code] ?? 'lost'); } }, most = limits?.images?.maxCount ?? 0;
  return {
    via: 'claude', pictures: most > 0,
    ask: async (a, on, signal) => { const pictures = a.pictures.slice(0, Math.max(0, most - (a.render ? 1 : 0))); return !!(await say(asText({ ...a, pictures }), [...pictures, ...(a.render ? [a.render] : [])], on, signal)).truncated; },
    find: async (p, signal) => (await say(FIND, p.slice(0, most), () => undefined, signal)).text,
  };
}
export const b64 = async (b?: Blob) => { if (!b) return undefined; const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return { type: b.type, data: btoa(s) }; };
function fromServer(url: string, findUrl: string): Ai {
  const post = async (to: string, body: object, on: (all: string) => void, signal: AbortSignal) => {
    const token = db && to.startsWith('https:') && (await db.auth.getSession()).data.session?.access_token; let all = '', cut = false;
    try {
      const r = await fetch(to, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_KEY } : {}) }, body: JSON.stringify(body) });
      if (!r.ok || !r.body) { const c = (await r.json().catch(() => ({}))).error; throw new AiError(['off', 'busy', 'today', 'signin', 'picture'].includes(c) ? c : r.status === 401 ? 'signin' : r.status === 404 ? 'off' : 'lost'); }
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; all += value; const e = /\n\{"end":"(\w+)"\}\s*$/.exec(all); if (e) { all = all.slice(0, e.index); cut = true; if (e[1] === 'refusal') throw new AiError('refused'); } on(all); }
    } catch (e) { if (e instanceof AiError) throw e; throw new AiError(signal.aborted ? 'stopped' : 'lost'); }
    return { all, cut };
  };
  return {
    via: 'server', pictures: true,
    ask: async (a, on, signal) => (await post(url, { words: a.words, follow: a.follow, only: a.only, pictures: await Promise.all(a.pictures.map(b64)), design: a.design, render: await b64(a.render) }, on, signal)).cut,
    find: async (p, signal) => { if (!findUrl) throw new AiError('off'); return (await post(findUrl, { pictures: await Promise.all(p.map(b64)) }, () => undefined, signal)).all; },
  };
}

let mine: Promise<{ design: boolean; shop: Shop | null } | null> | null = null;
/** Asks the server this page came from what it can do. Null inside Claude and on plain web hosting. */
export const server = () => (mine ??= (async () => {
  if ((window as any).claude?.use || !/^https?:$/.test(location.protocol)) return null;
  try { const r = await fetch('ai/status'), j = r.ok && /json/.test(r.headers.get('content-type') ?? '') ? await r.json() : null; return j && typeof j.design === 'boolean' ? { design: j.design, shop: j.sculpt ? { engines: j.engines, views: j.views } : null } : null; } catch { return null; }
})());

let found: Promise<Ai | null> | null = null;
/** Finds out once which AI this page can reach. Null when there is none. */
export const connect = () => (found ??= (async () => {
  const host = (window as any).claude;
  if (host?.use) { const s = await host.use('sample').catch(() => null); return s ? fromClaude(s, await s.limits?.().catch(() => null)) : null; }
  if ((await server())?.design) return fromServer('ai/design', 'ai/find');
  return import.meta.env.VITE_AI === 'on' && import.meta.env.VITE_SUPABASE_URL ? fromServer(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/design`, '') : null;
})());
