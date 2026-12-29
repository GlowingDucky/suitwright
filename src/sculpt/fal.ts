import { DRAW, DRAW_PRICE, type Engine, ENGINES, figurePrompt, plan, SIDES, type View } from '../../server/plan';
import type { Shop } from '../ai/connect';

/**
 * Sculpting from inside Claude. The page may not reach any website, but it may use a connector the viewer added:
 * fal, with their own sign-in and their own credit. No key passes through here. The one thing that cannot be done
 * is fetching the finished file, so that ends in a link and the viewer opens the file here.
 */
export const NAME = 'fal', ADDRESS = 'https://mcp.fal.ai/mcp-relay';
/** none: not inside Claude. add: the connector is missing. again: its sign-in lapsed. */
export type Link = 'none' | 'add' | 'again' | 'ready';
export const SHOP: Shop = { engines: ENGINES, views: 0, via: 'fal' };
/** Every tool the page may use. The published page has to declare the same list. */
export const TOOLS = ['upload_file', 'submit_job', 'run_model', 'check_job', 'wait_for_jobs', 'get_job_result', 'inspect_images'];

export class FalError extends Error { constructor(message: string, readonly link?: Link) { super(message); } }
export interface FalJob { model: string; id: string; status?: string; response?: string }
export type FalState = { state: 'waiting' } | { state: 'working' } | { state: 'failed'; why: string } | { state: 'done'; file: string };

let mcp: any = null, names: string[] = []; const forms = new Map<string, any>();
export async function findLink(): Promise<Link> {
  const host = (globalThis as any).claude; if (!host?.use) return 'none';
  mcp ??= await Promise.race([host.use('mcp').catch(() => null), new Promise((r) => setTimeout(r, 9000, null))]); if (!mcp) return 'add';
  try { const s = (await mcp.listTools()).servers.find((q: any) => q.server === NAME); if (!s) return 'add'; names = (s.tools ?? []).map((t: any) => t.name); return s.authStatus === 'needs_reauth' ? 'again' : 'ready'; } catch { return 'add'; }
}

const MONEY = /balance|credit|payment|billing|top.?up|402/i;
/** Turns a refusal into a sentence with a way out. `paid` marks a call that may have cost money. */
export function sayError(e: any, paid: boolean): FalError {
  const m = String(e?.message ?? '').slice(0, 260);
  switch (e?.code) {
    case 'server_not_connected': case 'server_not_found': return new FalError('The fal connector is not there yet.', 'add');
    case 'needs_reauth': return new FalError('Your sign-in at fal has ended. Connect fal again.', 'again');
    case 'selection_required': return new FalError('You have two connectors called fal. Remove one, then try again.');
    case 'approval_required': case 'not_in_manifest': case 'consent_required': case 'not_granted': return new FalError('Claude asks if this page may use fal, and that was not allowed. Try again and choose Allow.');
    case 'blocked_by_policy': case 'capability_disabled': case 'held_export': return new FalError('This page cannot use your fal connector here. Carry the pictures over yourself, the steps are below.');
    case 'rate_limited': return new FalError('Too many requests in a row. Wait a minute.');
    case 'tool_error': return new FalError(MONEY.test(m) ? 'Your fal account has no credit. Add some at fal.ai, then try again.' : `fal said: ${m || 'no reason given'}`);
    default: return new FalError(paid ? 'No answer came back, so it may have started anyway. Look in your fal dashboard before you try again, or you pay twice.' : 'fal does not answer right now. Try again in a minute.');
  }
}
/** An answer can be structured, a JSON text or several texts. All of it is looked at. */
const read = (r: any): any[] => { const l: any[] = [r?.structuredContent, r?.payload]; for (const c of r?.content ?? []) if (c?.type === 'text') { try { l.push(JSON.parse(c.text)); } catch { l.push(c.text); } } return l.filter((v) => v !== undefined && v !== null); };
function* walk(v: any, key = '', deep = 0): Generator<[string, any]> { yield [key, v]; if (deep < 9 && v && typeof v === 'object') for (const [k, q] of Object.entries(v)) yield* walk(q, Array.isArray(v) ? key : k, deep + 1); }
const dig = (l: any[], ...keys: string[]): string | undefined => { for (const k of keys) for (const v of l) for (const [n, q] of walk(v)) if (n === k && typeof q === 'string' && q) return q; for (const k of keys) for (const v of l) if (typeof v === 'string') { const m = new RegExp(`"?${k}"?\\s*[:=]\\s*"?([^\\s",}]+)`).exec(v); if (m) return m[1]; } return undefined; };
const OURS = (u: string) => { try { const q = new URL(u); return q.protocol === 'https:' && !q.username && !q.port && (/(^|\.)fal\.(media|run|ai)$/.test(q.hostname) || q.hostname === 'storage.googleapis.com'); } catch { return false; } };
const files = (l: any[], end: RegExp) => { const out: string[] = []; for (const v of l) for (const [k, q] of walk(v)) if (typeof q === 'string' && !/^(status|response|cancel)_url$/.test(k)) for (const u of q.match(/https:\/\/[^\s"'<>)\\]+/g) ?? []) if (OURS(u) && end.test(u.split('?')[0])) out.push(u); return out; };

async function form(tool: string): Promise<any> { if (!forms.has(tool)) forms.set(tool, (await mcp.describeTool(NAME, tool).catch(() => null))?.inputSchema ?? null); return forms.get(tool); }
/** Sends only what the tool knows, because its fields can change without notice. */
async function call(tool: string, need: Record<string, unknown>, extra: Record<string, unknown> = {}, paid = false): Promise<{ all: any[]; raw: any }> {
  const f = await form(tool), known = f?.properties, input: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(need)) if (v !== undefined && (!known || k in known)) input[k] = known?.[k]?.type === 'string' && typeof v === 'object' ? JSON.stringify(v) : v;
  if (known) for (const [k, v] of Object.entries(extra)) if (k in known) input[k] = v;
  try { const raw = await mcp.callTool(NAME, tool, input, { cache: false }); return { all: read(raw), raw }; } catch (e) { throw sayError(e, paid); }
}

/** The connector takes 64 KB a picture, counted either way. A clean figure stays sharp at that size. */
export const MOST = 47_000;
async function small(b: Blob): Promise<Blob> {
  if (b.size <= MOST && b.type === 'image/jpeg') return b;
  const i = await createImageBitmap(b), big = Math.max(i.width, i.height); let last: Blob | null = null;
  for (const side of [1280, 1100, 960, 820, 700, 580, 460]) { const k = Math.min(1, side / big), c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); const g = c.getContext('2d')!; g.fillStyle = '#f1f1f1'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height); for (const q of side > 820 ? [0.86, 0.76, 0.66] : [0.8, 0.66, 0.5]) { last = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q)); if (last && last.size <= MOST) { i.close(); return last; } } }
  i.close(); throw new FalError('This picture could not be made small enough. Crop it closer to the figure.');
}
const text64 = async (b: Blob) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
export async function bring(b: Blob, name: string): Promise<string> { const { all } = await call('upload_file', { data: await text64(await small(b)), file_name: `${name}.jpg` }), u = dig(all, 'file_url', 'url') ?? files(all, /./)[0]; if (!u || !OURS(u)) throw new FalError('fal took the picture but gave no address back.'); return u; }

async function send(model: string, input: object): Promise<FalJob & { ready?: any[] }> {
  const tool = !names.length || names.includes('submit_job') ? 'submit_job' : 'run_model', { all } = await call(tool, { endpoint_id: model, input }, { submission_key: crypto.randomUUID() }, true), id = dig(all, 'request_id');
  if (!id) throw new FalError('fal gave no job number back. Look in your fal dashboard before you try again.');
  return { model, id, status: dig(all, 'status_url'), response: dig(all, 'response_url'), ready: all };
}
export async function falSculpt(engine: Engine, fine: boolean, pics: Partial<Record<View, Blob | string>>): Promise<FalJob> {
  if (!pics.front) throw new FalError('Mark one figure as the front.');
  const q = plan(engine, fine, SIDES.filter((v) => pics[v])), urls: string[] = []; for (const v of q.views) { const p = pics[v]!; urls.push(typeof p === 'string' ? p : await bring(p, v)); }
  const { ready: _, ...j } = await send(q.model, q.input(urls)); return j;
}

export async function falCheck(j: FalJob): Promise<FalState> { const all = await ask(j), done = /^(completed|succeeded|success|ok|ready)$/i, s = dig(all, 'status', 'state') ?? ''; const f = best(all); if (f) return { state: 'done', file: f }; if (/fail|error|cancel/i.test(s)) return { state: 'failed', why: (dig(all, 'error', 'detail', 'msg', 'message') ?? s).slice(0, 260) }; if (done.test(s)) { const g = names.length && !names.includes('get_job_result') ? [] : (await call('get_job_result', { request_id: j.id, endpoint_id: j.model, response_url: j.response })).all, h = best(g); return h ? { state: 'done', file: h } : { state: 'failed', why: dig(g, 'error', 'detail', 'msg') ?? 'no model came back' }; } return { state: /queue|pending|wait/i.test(s) ? 'waiting' : 'working' }; }
const best = (all: any[]) => files(all, /\.glb$/i)[0];
const ask = async (j: FalJob) => (names.length && !names.includes('check_job') && names.includes('wait_for_jobs') ? await call('wait_for_jobs', { jobs: [{ index: 0, endpoint_id: j.model, request_id: j.id, status_url: j.status, response_url: j.response }] }) : await call('check_job', { request_id: j.id, endpoint_id: j.model, status_url: j.status, response_url: j.response }, { wait_seconds: 25 })).all;

/** Redraws the character standing straight with empty hands, front and then back. Resolves addresses at fal. */
export async function straighten(pics: Blob[], say: (t: string) => void): Promise<{ front: string; back: string }> {
  say('Sending the pictures'); const refs: string[] = []; for (const [i, p] of pics.slice(0, 4).entries()) refs.push(await bring(p, `reference ${i + 1}`));
  const draw = async (side: 'front' | 'back', from: string[], first: boolean) => {
    say(`Drawing the ${side}`); const j = await send(DRAW, { prompt: figurePrompt(side, first), image_urls: from, aspect_ratio: '3:4', resolution: '2K', output_format: 'png' }); let all = j.ready!;
    for (let n = 0; n < 40; n++) { const u = files(all, /\.(png|jpe?g|webp)$/i).filter((q) => !from.includes(q))[0]; if (u) return u; const s = dig(all, 'status', 'state') ?? ''; if (/fail|error|cancel/i.test(s)) break; if (/^(completed|succeeded)$/i.test(s) && n) all = (await call('get_job_result', { request_id: j.id, endpoint_id: DRAW, response_url: j.response })).all; else { await new Promise((r) => setTimeout(r, wait)); all = await ask(j); } }
    throw new FalError(`The ${side} could not be drawn. fal said: ${(dig(all, 'error', 'detail', 'msg', 'description') ?? 'no picture came back').slice(0, 200)}`);
  };
  const front = await draw('front', refs, true), back = await draw('back', [front, ...refs], false); return { front, back };
}
let wait = 2500; export const forTests = (ms: number) => { wait = ms; mcp = null; names = []; forms.clear(); };
/** Small pictures to look at, where the connector can make them. */
export async function peek(urls: string[]): Promise<string[]> { if (!names.includes('inspect_images')) return []; try { const { raw } = await call('inspect_images', { sources: urls }); return (raw?.content ?? []).filter((c: any) => c?.type === 'image' && /^image\/(png|jpeg|webp)$/.test(c.mimeType) && /^[A-Za-z0-9+/=]+$/.test(c.data)).map((c: any) => `data:${c.mimeType};base64,${c.data}`); } catch { return []; } }
export const REDRAW = DRAW_PRICE * 2;
