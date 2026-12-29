import { fal } from '@fal-ai/client';
import { viewsPrompt } from '../supabase/functions/_shared/ask.ts';
import { DRAW as VIEWS, type Engine, ENGINES, MESHY, plan, SIDES, TRIPO, TRIPO1, type View } from './plan.ts';
export { ENGINES, type View };

/**
 * Pictures to sculpts, by way of fal.ai: one key for the image model and for both 3D generators. The page only says
 * what it wants, never which address to call, so the key cannot be used for anything else.
 */
type Pics = Partial<Record<View, Blob>>;
export const VIEWS_PRICE = 0.3;
const KNOWN = new Set([VIEWS, TRIPO, TRIPO1, MESHY]);

const up = (b: Blob) => fal.storage.upload(b);
export interface Job { model: string; id: string }
export function setKey(key: string) { fal.config({ credentials: key }); }

export async function drawViews(piece: string, note: string, refs: Blob[]): Promise<Job> {
  const image_urls = await Promise.all(refs.map(up)), r = await fal.queue.submit(VIEWS, { input: { prompt: viewsPrompt(piece, note), image_urls, aspect_ratio: '1:1', resolution: '4K', output_format: 'png' } as never });
  return { model: VIEWS, id: r.request_id };
}
export async function sculpt(engine: Engine, fine: boolean, p: Pics): Promise<Job> {
  if (!p.front) throw new Error('front');
  const q = plan(engine, fine, SIDES.filter((v) => p[v])), urls = await Promise.all(q.views.map((v) => up(p[v]!)));
  return { model: q.model, id: (await fal.queue.submit(q.model, { input: q.input(urls) as never })).request_id };
}

export type State = { state: 'waiting'; place?: number } | { state: 'working' } | { state: 'failed'; why: string } | { state: 'done'; file: string; kind: 'glb' | 'image' };
const text = (e: any): string => { const d = e?.body?.detail; return String(Array.isArray(d) ? d.map((q: any) => q.msg).join('. ') : d ?? e?.message ?? 'unknown').slice(0, 300); };
export async function check(j: Job): Promise<State> {
  if (!KNOWN.has(j.model) || !/^[\w-]{8,80}$/.test(j.id)) return { state: 'failed', why: 'unknown job' };
  const s: any = await fal.queue.status(j.model, { requestId: j.id });
  if (s.status === 'IN_QUEUE') return { state: 'waiting', place: s.queue_position };
  if (s.status !== 'COMPLETED') return { state: 'working' };
  if (s.error) return { state: 'failed', why: String(s.error).slice(0, 300) };
  try {
    const d: any = (await fal.queue.result(j.model, { requestId: j.id })).data;
    if (j.model === VIEWS) { const u = d?.images?.[0]?.url; return u ? { state: 'done', file: u, kind: 'image' } : { state: 'failed', why: String(d?.description ?? 'no picture came back').slice(0, 300) }; }
    const u = d?.model_urls?.glb?.url ?? d?.model_glb?.url ?? d?.model_urls?.pbr_model?.url ?? d?.model_mesh?.url; return u ? { state: 'done', file: u, kind: 'glb' } : { state: 'failed', why: 'no model came back' };
  } catch (e) { return { state: 'failed', why: text(e) }; }
}
/** Result files are fetched through here, from fal's own file servers and nowhere else. */
export async function fetchFile(u: string): Promise<Response> {
  let url: URL; try { url = new URL(u); } catch { return new Response(null, { status: 400 }); }
  if (url.protocol !== 'https:' || url.username || url.port || !/(^|\.)fal\.(media|run|ai)$/.test(url.hostname)) return new Response(null, { status: 403 });
  const r = await fetch(url, { redirect: 'error' }); return new Response(r.body, { status: r.ok ? 200 : 502, headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream', ...(r.headers.get('content-length') ? { 'content-length': r.headers.get('content-length')! } : {}) } });
}
export const why = text;
