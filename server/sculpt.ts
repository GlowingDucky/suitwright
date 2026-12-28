import { fal } from '@fal-ai/client';
import { viewsPrompt } from '../supabase/functions/_shared/ask.ts';

/**
 * Pictures to sculpts, by way of fal.ai: one key for the image model and for both 3D generators. The page only says
 * what it wants, never which address to call, so the key cannot be used for anything else.
 */
export type View = 'front' | 'left' | 'back' | 'right';
type Pics = Partial<Record<View, Blob>>;
export const ENGINES = {
  tripo: { name: 'Tripo H3.5', price: 0.55, fine: 0.75 },
  meshy: { name: 'Meshy 7.5', price: 1.4, fine: 1.6 },
} as const;
export const VIEWS_PRICE = 0.3;
const VIEWS = 'fal-ai/nano-banana-pro/edit', TRIPO = 'tripo3d/h3.5/multiview-to-3d', TRIPO1 = 'tripo3d/h3.5/image-to-3d', MESHY = 'meshy/v7.5/multi-image-to-3d';
const KNOWN = new Set([VIEWS, TRIPO, TRIPO1, MESHY]);

const up = (b: Blob) => fal.storage.upload(b);
export interface Job { model: string; id: string }
export function setKey(key: string) { fal.config({ credentials: key }); }

export async function drawViews(piece: string, note: string, refs: Blob[]): Promise<Job> {
  const image_urls = await Promise.all(refs.map(up)), r = await fal.queue.submit(VIEWS, { input: { prompt: viewsPrompt(piece, note), image_urls, aspect_ratio: '1:1', resolution: '4K', output_format: 'png' } as never });
  return { model: VIEWS, id: r.request_id };
}
export async function sculpt(engine: keyof typeof ENGINES, fine: boolean, p: Pics): Promise<Job> {
  const send = async (model: string, input: object) => ({ model, id: (await fal.queue.submit(model, { input: input as never })).request_id });
  if (!p.front) throw new Error('front');
  if (engine === 'meshy') { const l = (['front', 'left', 'back', 'right'] as View[]).map((v) => p[v]).filter((b): b is Blob => !!b); return send(MESHY, { image_urls: await Promise.all(l.map(up)), geometry_resolution: '4k', should_remesh: false, should_texture: true, texture_resolution: fine ? '8k' : '4k', target_formats: ['glb'], image_enhancement: false }); }
  // Tripo reads its pictures by position: front, left, back, right. A gap would shift the rest, so the row stops there.
  const row: Blob[] = [p.front]; for (const v of ['left', 'back', 'right'] as View[]) { if (!p[v]) break; row.push(p[v]!); }
  const how = { texture: true, pbr: false, texture_quality: fine ? 'extreme' : 'standard', geometry_quality: 'detailed', face_limit: 2_000_000, upscale: true, orientation: 'default' };
  return row.length > 1 ? send(TRIPO, { image_urls: await Promise.all(row.map(up)), ...how }) : send(TRIPO1, { image_url: await up(row[0]), ...how });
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
