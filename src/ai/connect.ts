import { db } from '../api';
import { LIMITS, question, type Query, RULES } from '../../supabase/functions/_shared/ask';

declare const __AI_URL__: string;
export type Fail = 'off' | 'denied' | 'busy' | 'today' | 'signin' | 'picture' | 'refused' | 'lost' | 'stopped';
export class AiError extends Error { constructor(readonly code: Fail) { super(code); } }
export interface Ask { words: string; follow: 'close' | 'mood'; picture?: Blob; design?: string; render?: Blob }
export interface Ai {
  /** Who answers: the viewer's own Claude in the preview, or this site's server. */
  via: 'claude' | 'server'; pictures: boolean;
  /** Calls `on` with the whole text so far. Resolves true when the answer was cut short. */
  ask: (a: Ask, on: (all: string) => void, signal: AbortSignal) => Promise<boolean>;
}
export { LIMITS };
const query = (a: Ask): Query => ({ words: a.words, follow: a.follow, picture: !!a.picture, design: a.design, render: !!a.render });
/** The full question as one text, for people who would rather paste it into an AI chat of their own. */
export const asText = (a: Ask) => `${RULES}\n\n# The request\n${question(query(a))}`;

const HOST: Record<string, Fail> = { cancelled: 'stopped', not_granted: 'denied', sampling_disabled: 'denied', not_declared: 'off', capability_disabled: 'off', capability_removed: 'off', images_unavailable: 'picture', image_rejected: 'picture', rate_limited: 'busy', refused: 'refused', session_expired: 'signin' };
function fromClaude(sample: any, limits: any): Ai {
  return {
    via: 'claude', pictures: !!limits?.images,
    ask: async (a, on, signal) => {
      const images = [a.picture, a.render].filter((b): b is Blob => !!b);
      try { return !!(await sample([{ role: 'user', content: asText(a) }], { onText: (t: { text: string }) => on(t.text), signal, cache: false, ...(images.length ? { images } : {}) })).truncated; } catch (e: any) { throw new AiError(HOST[e?.code] ?? 'lost'); }
    },
  };
}
const b64 = async (b?: Blob) => { if (!b) return undefined; const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return { type: b.type, data: btoa(s) }; };
function fromServer(url: string): Ai {
  return {
    via: 'server', pictures: true,
    ask: async (a, on, signal) => {
      const token = db && (await db.auth.getSession()).data.session?.access_token; let all = '', cut = false;
      try {
        const r = await fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(db ? { apikey: import.meta.env.VITE_SUPABASE_KEY } : {}) }, body: JSON.stringify({ words: a.words, follow: a.follow, picture: await b64(a.picture), design: a.design, render: await b64(a.render) }) });
        if (!r.ok || !r.body) { const c = (await r.json().catch(() => ({}))).error; throw new AiError(['off', 'busy', 'today', 'signin', 'picture'].includes(c) ? c : r.status === 401 ? 'signin' : r.status === 404 ? 'off' : 'lost'); }
        const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; all += value; const e = /\n\{"end":"(\w+)"\}\s*$/.exec(all); if (e) { all = all.slice(0, e.index); cut = true; if (e[1] === 'refusal') throw new AiError('refused'); } on(all); }
      } catch (e) { if (e instanceof AiError) throw e; throw new AiError(signal.aborted ? 'stopped' : 'lost'); }
      return cut;
    },
  };
}

let found: Promise<Ai | null> | null = null;
/** Finds out once which AI this page can reach. Null when there is none. */
export const connect = () => (found ??= (async () => {
  const host = (window as any).claude;
  if (host?.use) { const s = await host.use('sample').catch(() => null); return s ? fromClaude(s, await s.limits?.().catch(() => null)) : null; }
  const url = __AI_URL__ || (import.meta.env.VITE_AI === 'on' && import.meta.env.VITE_SUPABASE_URL ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/design` : '');
  return url ? fromServer(url) : null;
})());
