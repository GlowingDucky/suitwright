import { create } from 'zustand';
import { AiError, b64, connect, type Ai, server, type Shop } from '../ai/connect';
import { shrink } from '../ai/designer';
import { AI_PIECES } from '../ai/lines';
import { activeParts, PARTS } from '../engine/parts';
import type { PartId } from '../engine/recipe';
import { makeExample } from '../engine/client';
import { keepRaw, takeFile } from '../files';
import { uid, useApp } from '../store';
import { bare, wear } from './carve';
import { falCheck, FalError, falSculpt, findLink, type Link, peek, SHOP, straighten } from './fal';
import { type Engine, engineFor } from '../../server/plan';
import { figuresOn } from './sheet';

export const VIEWS = ['front', 'left', 'back', 'right'] as const;
export type View = (typeof VIEWS)[number];
export interface Pic { id: string; blob: Blob; url: string; w: number; h: number }
/** A box around one piece in one picture. Numbers run from 0 to 1. */
export interface Cut { id: string; pic: string; part: PartId; side: 'L' | 'R' | 'C'; view: View; box: [number, number, number, number] }
/** One whole figure on a character sheet. */
export interface Fig { id: string; pic: string; box: Cut['box']; view: View | 'skip'; /** The whole picture, because no figure stood out from its background. */ loose?: boolean }
export interface Shot { blob: Blob; url: string }
export interface Job {
  step: 'views' | 'sculpt' | 'carve' | null; note: string; error: string;
  /** The piece on its own from up to four sides, drawn or brought along. */
  sheet: Partial<Record<View, Shot>>;
  done: { grams: number; pokes: boolean } | null; right: boolean;
}
interface S { ai: Ai | null | undefined; shop: Shop | null | undefined; pics: Pic[]; cuts: Cut[]; on: string; sel: string; finding: boolean; sew: string[]; error: string; jobs: Partial<Record<PartId, Job>>; engine: string; fine: boolean; draft: string; trying: string; figs: Fig[]; whole: { step: boolean; note: string; error: string };
  /** The fal connector inside Claude. */ link: Link | undefined;
  /** Models that are done and wait at fal until the viewer brings them over. */ ready: Ticket[];
  /** The figure drawn again, upright and with free arms. */ redrawn: { front: string; back: string; look: string[] } | null }
export const useBoard = create<S>(() => ({ ai: undefined, shop: undefined, pics: [], cuts: [], on: '', sel: '', finding: false, sew: [], error: '', jobs: {}, engine: 'tripo', fine: false, draft: '', trying: '', figs: [], whole: { step: false, note: '', error: '' }, link: undefined, ready: [], redrawn: null }));
const put = useBoard.setState, get = useBoard.getState;
const blank: Job = { step: null, note: '', error: '', sheet: {}, done: null, right: false };
export const jobOf = (s: S, p: PartId) => s.jobs[p] ?? blank;
const job = (p: PartId, o: Partial<Job>) => put((s) => ({ jobs: { ...s.jobs, [p]: { ...jobOf(s, p), ...o } } }));

export async function addPics(l: File[]) {
  put({ error: '' });
  for (const f of l) {
    const blob = await shrink(f, 3200); if (!blob) { put({ error: `${f.name} cannot be opened as a picture.` }); continue; }
    const b = await createImageBitmap(blob), p: Pic = { id: uid(), blob, url: URL.createObjectURL(blob), w: b.width, h: b.height }; const k = 560 / Math.max(b.width, b.height), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(b, 0, 0, c.width, c.height); b.close();
    let boxes: Cut['box'][] = []; try { boxes = figuresOn(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); } catch { /* the boxes can be drawn by hand */ }
    put((s) => (s.pics.length < 6 ? { pics: [...s.pics, p], on: p.id, redrawn: null, figs: [...s.figs, ...(boxes.length ? name4(boxes, s.figs.length).map((view, i) => ({ id: uid(), pic: p.id, box: boxes[i], view })) : [{ id: uid(), pic: p.id, box: [0, 0, 1, 1] as Cut['box'], view: s.figs.length ? ('skip' as const) : ('front' as const), loose: true }])] } : s));
  }
}
/** A first guess at which view is which. Sheets mostly run from front to back. */
function name4(b: Cut['box'][], had: number): Fig['view'][] { const free = VIEWS.filter((v) => !get().figs.some((f) => f.view === v)); if (b.length === 1) return [had ? (free[0] ?? 'skip') : 'front']; const l: Fig['view'][] = b.length === 2 ? ['front', 'back'] : b.length === 3 ? ['front', 'back', 'skip'] : ['front', 'left', 'right', 'back']; return b.map((_, i) => (had || !l[i] ? 'skip' : l[i])); }
export const setFig = (id: string, view: Fig['view']) => put((s) => ({ redrawn: null, figs: s.figs.map((f) => (f.id === id ? { ...f, view } : f.view === view && view !== 'skip' ? { ...f, view: 'skip' } : f)) }));
/** One figure of a sheet as a square picture of its own. */
export const figShot = (f: Fig) => crop({ id: f.id, pic: f.pic, part: 'chest', side: 'C', view: 'front', box: f.box }, true, true);
/** Which generator really gets the job. Tripo cannot take a back without a side. */
export const engineOf = (s: S, has: View[]) => engineFor(s.engine as Engine, has);
export async function redraw() {
  const s = get(); put({ whole: { step: true, note: 'Sending the pictures', error: '' }, redrawn: null });
  try { const l = await Promise.all((s.figs.filter((f) => f.view !== 'skip').length ? s.figs.filter((f) => f.view !== 'skip').map(figShot) : s.pics.map((p) => Promise.resolve(p.blob)))), r = await straighten(l, (note) => put({ whole: { step: true, note, error: '' } })); put({ redrawn: { ...r, look: [] } }); put({ redrawn: { ...r, look: await peek([r.front, r.back]) }, whole: { step: false, note: '', error: '' } }); } catch (e) { trouble(e, (error) => put({ whole: { step: false, note: '', error } })); }
}
const trouble = (e: unknown, say: (t: string) => void) => { if (e instanceof FalError && e.link) put({ link: e.link, shop: null }); say((e as Error).message); };
export async function sculptWhole() {
  const s = get(); put({ whole: { step: true, note: 'Sending the pictures', error: '' } });
  if (s.shop?.via === 'fal') {
    try { const v: Partial<Record<View, Blob | string>> = {}; if (s.redrawn) Object.assign(v, { front: s.redrawn.front, back: s.redrawn.back }); else for (const f of s.figs) if (f.view !== 'skip') v[f.view] = await figShot(f); const j = await falSculpt(s.engine as Engine, true, v); await follow({ ...j, part: 'chest', kind: 'whole', right: false, t: Date.now(), via: 'fal' }); } catch (e) { trouble(e, (error) => put({ whole: { step: false, note: '', error } })); }
    return;
  }
  try { const views: Record<string, object | undefined> = {}; for (const f of s.figs) if (f.view !== 'skip') views[f.view] = await b64(await figShot(f)); if (!views.front) throw new Error('Mark one figure as the front.'); const t = await post('sculpt', { engine: s.engine, fine: true, views }); await follow({ ...t, part: 'chest', kind: 'whole', right: false, t: Date.now() }); } catch (e) { put({ whole: { step: false, note: '', error: (e as Error).message } }); }
}
export function dropPic(id: string) { const p = get().pics.find((q) => q.id === id); if (p) URL.revokeObjectURL(p.url); put((s) => { const pics = s.pics.filter((q) => q.id !== id); return { pics, cuts: s.cuts.filter((c) => c.pic !== id), figs: s.figs.filter((f) => f.pic !== id), on: s.on === id ? (pics[0]?.id ?? '') : s.on, sel: '' }; }); }
export function setCut(id: string, o: Partial<Cut>) { put((s) => ({ cuts: s.cuts.map((c) => (c.id === id ? { ...c, ...o } : c)) })); }
export function addCut(pic: string, box: Cut['box']): string {
  const id = uid(), taken = new Set(get().cuts.map((c) => c.part)), part = (AI_PIECES.find((p) => !taken.has(p)) ?? 'helm') as PartId, mid = box[0] + box[2] / 2;
  put((s) => ({ cuts: [...s.cuts, { id, pic, part, side: PARTS[part].lr ? (mid < 0.5 ? 'R' : 'L') : 'C', view: 'front', box }], sel: id })); return id;
}
export const dropCut = (id: string) => put((s) => ({ cuts: s.cuts.filter((c) => c.id !== id), sel: '' }));

let ctl: AbortController | null = null;
export const stopFind = () => ctl?.abort();
/** Lets the AI put a box around every piece it sees. Boxes you drew yourself stay. */
export async function find() {
  const { ai, pics, finding } = get(); if (!ai || !pics.length || finding) return;
  ctl = new AbortController(); put({ finding: true, error: '' });
  try {
    const small = (await Promise.all(pics.map((p) => shrink(p.blob, 1400)))).filter((b): b is Blob => !!b), t = await ai.find(small, ctl.signal), r = readFind(t, pics.map((p) => p.id));
    if (!r.cuts.length) put({ error: 'No separate pieces were found. Draw a box around each one yourself.' });
    put((s) => ({ cuts: [...s.cuts, ...r.cuts.filter((c) => !s.cuts.some((q) => q.pic === c.pic && q.part === c.part && q.side === c.side))], sew: r.sew.length ? r.sew : s.sew }));
  } catch (e) { const c = e instanceof AiError ? e.code : 'lost'; if (c !== 'stopped') put({ error: c === 'denied' ? 'Claude may not answer for this page. Draw the boxes yourself, or reload to be asked again.' : c === 'busy' ? 'The AI is at its limit for now. Draw the boxes yourself or try later.' : 'The pieces could not be found this time. Try again or draw the boxes yourself.' }); }
  put({ finding: false });
}
/** Reads the AI's list of boxes. Anything odd is left out. */
export function readFind(t: string, pics: string[]): { cuts: Cut[]; sew: string[] } {
  let o: any; try { o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { return { cuts: [], sew: [] }; }
  const cuts: Cut[] = [];
  for (const q of (Array.isArray(o?.pieces) ? o.pieces : []).slice(0, 30)) {
    const pic = pics[Math.round(+q?.picture) - 1], part = AI_PIECES.find((p) => p === q?.piece) as PartId | undefined, b = Array.isArray(q?.box) ? q.box.map((v: unknown) => +(v as number) / 100) : []; if (!pic || !part || b.length !== 4 || b.some((v: number) => !isFinite(v))) continue;
    const x = Math.min(0.98, Math.max(0, b[0])), y = Math.min(0.98, Math.max(0, b[1])), w = Math.min(1 - x, b[2]), h = Math.min(1 - y, b[3]); if (w < 0.015 || h < 0.015) continue;
    cuts.push({ id: uid(), pic, part, side: !PARTS[part].lr ? 'C' : q.side === 'wearer_right' ? 'R' : 'L', view: VIEWS.includes(q.view) ? q.view : 'front', box: [x, y, w, h] });
  }
  return { cuts, sew: (Array.isArray(o?.sew) ? o.sew : []).filter((q: unknown): q is string => typeof q === 'string').map((q: string) => q.slice(0, 80)).slice(0, 6) };
}

/** The boxed piece as a picture of its own, a little wider than the box. */
export async function crop(c: Cut, square = false, tight = false): Promise<Blob> {
  const p = get().pics.find((q) => q.id === c.pic)!, b = await createImageBitmap(p.blob), m = tight ? 0 : 0.05 * Math.max(c.box[2] * p.w, c.box[3] * p.h), x = Math.max(0, c.box[0] * p.w - m), y = Math.max(0, c.box[1] * p.h - m), w = Math.min(p.w - x, c.box[2] * p.w + 2 * m), h = Math.min(p.h - y, c.box[3] * p.h + 2 * m);
  const s = Math.max(1, Math.min(4, 1024 / Math.max(w, h))), W = Math.round(w * s), H = Math.round(h * s), side = Math.max(W, H), k = document.createElement('canvas'); k.width = square ? side : W; k.height = square ? side : H;
  const g = k.getContext('2d')!; g.fillStyle = '#f1f1f1'; g.fillRect(0, 0, k.width, k.height); g.imageSmoothingQuality = 'high'; g.drawImage(b, x, y, w, h, (k.width - W) / 2, (k.height - H) / 2, W, H); b.close();
  if (tight) { const q = [0.02, 0.98].map((f) => g.getImageData(Math.round((k.width - W) / 2 + W * f), Math.round((k.height - H) / 2 + H * 0.02), 1, 1).data), l = Math.ceil((k.width - W) / 2) + 1; for (const [i, d] of q.entries()) { g.fillStyle = `rgb(${d[0]} ${d[1]} ${d[2]})`; g.fillRect(i ? k.width - l : 0, 0, l, k.height); } } // the sides go on in the colour of the sheet, or a generator takes them for a frame
  return new Promise((ok, no) => k.toBlob((q) => (q ? ok(q) : no(new Error('This picture could not be cut.'))), 'image/jpeg', 0.94));
}
export const cutsOf = (s: S, p: PartId) => s.cuts.filter((c) => c.part === p).sort((a, b) => VIEWS.indexOf(a.view) - VIEWS.indexOf(b.view));
const words = (p: PartId, right: boolean) => ({ helm: 'the helmet', gorget: 'the collar or neck guard', chest: 'the chest plate', back: 'the back plate', abdomen: 'the belly plate', belt: 'the belt with its buckle', pauldron: 'one shoulder plate', upperarm: 'one upper arm plate', elbow: 'one elbow plate', forearm: 'one forearm guard', hand: 'one plate for the back of the hand', tasset: 'one hip plate', thigh: 'one thigh plate', knee: 'one knee plate', shin: 'one shin guard', boot: 'one armoured boot' } as Partial<Record<PartId, string>>)[p]! + (PARTS[p].lr ? `, the one on the wearer's ${right ? 'right' : 'left'} side` : '');
export const pieceWords = words;

/** Uses the boxed pictures as they are, one per side. */
export async function useCrops(p: PartId) { const s = get(), sheet: Job['sheet'] = {}; for (const c of cutsOf(s, p)) if (!sheet[c.view]) { const blob = await crop(c, true); sheet[c.view] = { blob, url: URL.createObjectURL(blob) }; } job(p, { sheet, right: cutsOf(s, p)[0]?.side === 'R', error: sheet.front ? '' : 'Mark at least one picture as the front.' }); }
export async function setShot(p: PartId, v: View, f: File | null) { const b = f && (await shrink(f, 2048)); if (f && !b) { job(p, { error: `${f.name} cannot be opened as a picture.` }); return; } const sheet = { ...jobOf(get(), p).sheet }; if (b) sheet[v] = { blob: b, url: URL.createObjectURL(b) }; else delete sheet[v]; job(p, { sheet, error: '' }); }
export function swapSides(p: PartId) { const { left, right, ...rest } = jobOf(get(), p).sheet; job(p, { sheet: { ...rest, ...(right ? { left: right } : {}), ...(left ? { right: left } : {}) } }); }

/** Cuts a 2 by 2 sheet into front, left, back and right. */
export async function splitSheet(b: Blob): Promise<Job['sheet']> {
  const i = await createImageBitmap(b), w = i.width / 2, h = i.height / 2, m = 0.012, out: Job['sheet'] = {};
  for (const [n, v] of (['front', 'left', 'back', 'right'] as View[]).entries()) { const k = document.createElement('canvas'), z = Math.min(2048, Math.round(w * (1 - 2 * m))); k.width = k.height = z; const g = k.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(i, (n % 2) * w + w * m, (n >> 1) * h + h * m, w * (1 - 2 * m), h * (1 - 2 * m), 0, 0, z, z); const blob = await new Promise<Blob | null>((ok) => k.toBlob(ok, 'image/jpeg', 0.94)); if (blob) out[v] = { blob, url: URL.createObjectURL(blob) }; }
  i.close(); return out;
}
export async function takeSheet(p: PartId, f: File) { try { job(p, { sheet: await splitSheet(f), error: '' }); } catch { job(p, { error: `${f.name} cannot be opened as a picture.` }); } }

export type Ticket = { model: string; id: string; part: PartId; kind: 'views' | 'sculpt' | 'whole'; right: boolean; t: number; via?: 'fal'; status?: string; response?: string; /** Where the finished model waits. */ file?: string };
/** Work that was paid for survives a reload. */
const open = { all: (): Ticket[] => { try { return (JSON.parse(localStorage.getItem('suitwright-jobs') ?? '[]') as Ticket[]).filter((q) => Date.now() - q.t < 864e5); } catch { return []; } }, save: (l: Ticket[]) => { try { localStorage.setItem('suitwright-jobs', JSON.stringify(l)); } catch { /* private window */ } } };
const post = async (path: string, body: object) => { const r = await fetch(`ai/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error === 'key' ? 'fal.ai does not accept the key of this server.' : j.error === 'money' ? 'The fal.ai account of this server is out of credit.' : j.error === 'picture' ? 'A picture could not be used. Try another one.' : j.why ? `The service said: ${j.why}` : 'The service could not be reached.'); return j as { model: string; id: string }; };
async function follow(k: Ticket) {
  const job = (p: PartId, o: Partial<Job>) => (k.kind === 'whole' ? put((s) => ({ whole: { step: o.step === null ? false : s.whole.step, note: o.note ?? s.whole.note, error: o.error ?? '' } })) : put((s) => ({ jobs: { ...s.jobs, [p]: { ...jobOf(s, p), ...o } } })));
  open.save([...open.all().filter((q) => q.id !== k.id), k]); let miss = 0; const from = Date.now();
  try {
    for (;;) {
      await new Promise((r) => setTimeout(r, 2500));
      let s: any = null; if (k.via) { if (Date.now() - from > 20 * 60_000) throw new Error('This takes unusually long. The work goes on at fal, so reload this page later to pick it up.'); try { s = await falCheck(k); } catch (e) { if ((e as FalError).link || miss > 5) { if ((e as FalError).link) put({ link: (e as FalError).link, shop: null }); throw e; } await new Promise((r) => setTimeout(r, 4000)); } }
      else s = await fetch(`ai/job?model=${encodeURIComponent(k.model)}&id=${encodeURIComponent(k.id)}`).then((r) => (r.ok ? r.json() : null), () => null);
      if (!s) { if (++miss > 20) throw new Error('The connection broke. The work goes on, so reload this page later to pick it up.'); continue; } miss = 0;
      if (s.state === 'waiting') job(k.part, { note: s.place ? `Waiting, ${s.place} before you` : 'Waiting for a free machine' });
      else if (s.state === 'working') job(k.part, { note: k.kind === 'views' ? 'Drawing the piece from four sides' : 'Sculpting, this takes a few minutes' });
      else if (s.state === 'failed') { open.save(open.all().filter((q) => q.id !== k.id)); throw new Error(`It did not work: ${s.why}`); }
      else if (k.via) { const done = { ...k, file: s.file as string }; open.save([...open.all().filter((q) => q.id !== k.id), done]); put((q) => ({ ready: [...q.ready.filter((t) => t.id !== k.id), done] })); job(k.part, { step: null, note: '' }); return; }
      else {
        job(k.part, { note: 'Bringing it over' }); const r = await fetch(`ai/file?u=${encodeURIComponent(s.file)}`); if (!r.ok) throw new Error('The result could not be fetched. Reload this page to try again.'); const b = await r.blob();
        if (k.kind === 'views') job(k.part, { sheet: await splitSheet(b), right: k.right, step: null, note: '' });
        else if (k.kind === 'whole') { job(k.part, { step: null, note: '' }); void (await import('../ui/Figure')).openFigure(new File([b], 'Sculpted figure.glb')); }
        else await land(k.part, new File([b], `${PARTS[k.part].label} sculpt.glb`), k.right, true);
        open.save(open.all().filter((q) => q.id !== k.id)); return;
      }
    }
  } catch (e) { job(k.part, { step: null, note: '', error: (e as Error).message }); }
}
export async function drawViews(p: PartId, note = '') {
  const s = get(), cuts = cutsOf(s, p), right = cuts[0]?.side === 'R'; job(p, { step: 'views', note: 'Sending the pictures', error: '', right });
  try { const pictures = await Promise.all((await Promise.all(cuts.slice(0, 6).map((c) => crop(c)))).map(b64)), t = await post('views', { piece: words(p, right), note, pictures }); await follow({ ...t, part: p, kind: 'views', right, t: Date.now() }); } catch (e) { job(p, { step: null, note: '', error: (e as Error).message }); }
}
export async function sculpt(p: PartId) {
  const s = get(), j = jobOf(s, p); job(p, { step: 'sculpt', note: 'Sending the pictures', error: '', done: null });
  if (s.shop?.via === 'fal') { try { const v: Partial<Record<View, Blob>> = {}; for (const q of VIEWS) if (j.sheet[q]) v[q] = j.sheet[q]!.blob; const t = await falSculpt(s.engine as Engine, s.fine, v); await follow({ ...t, part: p, kind: 'sculpt', right: j.right, t: Date.now(), via: 'fal' }); } catch (e) { trouble(e, (error) => job(p, { step: null, note: '', error })); } return; }
  try { const views: Record<string, object | undefined> = {}; for (const v of VIEWS) if (j.sheet[v]) views[v] = await b64(j.sheet[v]!.blob); const t = await post('sculpt', { engine: s.engine, fine: s.fine, views }); await follow({ ...t, part: p, kind: 'sculpt', right: j.right, t: Date.now() }); } catch (e) { job(p, { step: null, note: '', error: (e as Error).message }); }
}
/** A finished sculpt arrives: from the service, or brought over by hand. */
export async function land(p: PartId, f: File, right: boolean, upright: boolean) {
  job(p, { step: 'carve', note: 'Reading the sculpt', error: '', done: null });
  try {
    const app = useApp.getState(); if (app.draftId !== get().draft && activeParts(app.recipe).length) { app.keep(); app.open(bare()); } put({ draft: useApp.getState().draftId });
    const raw = await takeFile(f); job(p, { note: 'Carving it to your body' });
    const r = await wear(raw, p, right, upright); job(p, { step: null, note: '', done: { grams: r.grams, pokes: r.pokes } });
  } catch (e) { job(p, { step: null, note: '', error: (e as Error).message }); }
}

/** Three sculpts of our own, so the way from sculpt to wearable piece can be tried without a generator. */
export async function tryExample() {
  put({ trying: 'Making the example' });
  try {
    const app = useApp.getState(); if (app.draftId !== get().draft && activeParts(app.recipe).length) app.keep(); app.open({ ...bare(), name: 'Reef guard' }); put({ draft: useApp.getState().draftId, jobs: {} });
    for (const p of ['helm', 'pauldron', 'forearm'] as const) { put({ trying: `Carving the ${PARTS[p].label.toLowerCase()} to your body` }); const raw = await makeExample(p); keepRaw(raw); await wear(raw, p, false, true, { two: true, y: 0, h: 20, w: 46 }); }
  } catch (e) { put({ error: (e as Error).message }); }
  put({ trying: '' });
}

/** The viewer brought a finished model over from fal. */
export async function receive(k: Ticket, f: File) { const gone = () => { open.save(open.all().filter((q) => q.id !== k.id)); put((s) => ({ ready: s.ready.filter((q) => q.id !== k.id) })); }; if (k.kind === 'whole') { (await import('../ui/Figure')).openFigure(f); gone(); } else { await land(k.part, f, k.right, true); if (!jobOf(get(), k.part).error) gone(); } }
export const forget = (k: Ticket) => { open.save(open.all().filter((q) => q.id !== k.id)); put((s) => ({ ready: s.ready.filter((q) => q.id !== k.id) })); };
function resume(mine: (k: Ticket) => boolean) { for (const k of open.all().filter(mine)) { if (k.file) put((s) => ({ ready: [...s.ready.filter((q) => q.id !== k.id), k] })); else if (k.kind === 'whole') { put({ whole: { step: true, note: 'Picking up where it was', error: '' } }); void follow(k); } else if (!jobOf(get(), k.part).step) { job(k.part, { step: k.kind, note: 'Picking up where it was', right: k.right }); void follow(k); } } }
export async function relink() { const link = await findLink(), was = get().shop; if (link === 'none') return; put({ link, shop: link === 'ready' ? SHOP : null }); if (link === 'ready' && !was) resume((k) => k.via === 'fal'); return link; }

let looked = false;
export function look() {
  if (looked) return; looked = true;
  void connect().then((ai) => put({ ai }), () => put({ ai: null }));
  void server().then((s) => { if (s?.shop) { put({ shop: s.shop, link: 'none' }); resume((k) => !k.via); } else void relink().then((l) => { if (!l) put({ shop: null, link: 'none' }); }); });
}
