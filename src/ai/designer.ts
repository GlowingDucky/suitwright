import { create } from 'zustand';
import type { PartId, Recipe } from '../engine/recipe';
import { uid, useApp } from '../store';
import { turnaround } from '../three/thumbs';
import { type Ai, AiError, type Ask, asText, connect, type Fail } from './connect';
import { applyLine, type Done, empty, toLines } from './lines';

export interface Version { id: string; label: string; recipe: Recipe }
interface S {
  /** undefined while looking, null when this page has no AI. */
  ai: Ai | null | undefined;
  words: string; follow: 'close' | 'mood'; /** Up to four pictures: different sides, or different sources. */
  pictures: { blob: Blob; url: string }[];
  /** Only these pieces, or none for a full suit. */
  only: PartId[];
  busy: null | { kind: 'new' | 'change'; pieces: PartId[]; writing: boolean };
  /** The piece that came in last, with a count so the same piece can arrive twice. */
  last: { id: PartId; n: number } | null;
  draft: string; versions: Version[]; at: string; done: Done | null; error: { code: Fail | 'said'; text: string; kept: boolean } | null;
}
export const useAi = create<S>(() => ({ ai: undefined, words: '', follow: 'mood', pictures: [], only: [], busy: null, last: null, draft: '', versions: [], at: '', done: null, error: null }));
const put = useAi.setState, get = useAi.getState;
export const look = () => { if (get().ai === undefined) void connect().then((ai) => put({ ai }), () => put({ ai: null })); };

const SAY: Record<Fail, string> = {
  off: 'No AI is connected to this page.', denied: 'Claude may not answer for this page. Reload it if you want to be asked again.',
  busy: 'Too many requests at the moment, or your Claude limit is reached. Try again in a few minutes.', today: 'You have used all AI designs for today. Tomorrow you get new ones.',
  signin: 'You are signed out. Sign in and try again.', picture: 'This picture cannot be sent. Try another JPG or PNG, or describe it in words.',
  refused: 'The AI will not make this one. Describe your idea in another way.', lost: 'The connection broke.', stopped: '',
};

/** Pictures are made smaller here, which also drops the place and time a phone hides in them. */
export async function shrink(f: Blob, most: number): Promise<Blob | null> {
  try {
    const b = await createImageBitmap(f), k = Math.min(1, most / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
    const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height); b.close();
    return await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
  } catch { return null; }
}
/** Adds pictures. False when one of them could not be read. */
export async function addPictures(l: File[]) {
  let ok = true; for (const f of l) { const blob = await shrink(f, 1400); if (!blob) { ok = false; continue; } put((s) => ({ pictures: s.pictures.length < 4 ? [...s.pictures, { blob, url: URL.createObjectURL(blob) }] : s.pictures })); } return ok;
}
export function dropPicture(url: string) { URL.revokeObjectURL(url); put((s) => ({ pictures: s.pictures.filter((p) => p.url !== url) })); }

let ctl: AbortController | null = null;
export const stop = () => ctl?.abort();

async function run(kind: 'new' | 'change', words: string, label: string, answer: (a: Ask, on: (t: string) => void, s: AbortSignal) => Promise<boolean>, pictures: boolean) {
  if (get().busy) return;
  const app = useApp.getState(), body = app.body(), before = { recipe: app.recipe, origin: app.origin, draftId: app.draftId, past: app.past }, q = get();
  ctl = new AbortController(); const signal = ctl.signal;
  put({ busy: { kind, pieces: [], writing: false }, error: null, ...(kind === 'new' ? { done: null } : {}) });
  const ask: Ask = { words, follow: q.follow, pictures: pictures ? q.pictures.map((p) => p.blob) : [], only: kind === 'new' ? q.only : [] };
  let recipe: Recipe;
  if (kind === 'new') { if (app.past.length && app.draftId !== get().draft) app.keep(); recipe = empty(); app.open(recipe); put({ draft: useApp.getState().draftId }); }
  else { recipe = app.recipe; app.edit((r) => ({ ...r }), 'ai' + Date.now()); ask.design = toLines(recipe); if (pictures) ask.render = await turnaround(body, recipe); }
  const mine = useApp.getState().draftId, lines = { n: 0 }; let got = 0, done: Done | null = null, no = '';
  const take = (l: string) => {
    const s = applyLine(recipe, l); if (!s || useApp.getState().draftId !== mine) return;
    if (s.no !== undefined) { no = s.no; return; } if (s.done) { done = s.done; return; }
    recipe = s.recipe; got++; useApp.setState({ recipe });
    if (s.piece) put((v) => ({ last: { id: s.piece!, n: (v.last?.n ?? 0) + 1 }, busy: v.busy && { ...v.busy, writing: true, pieces: [...v.busy.pieces.filter((p) => p !== s.piece), s.piece!] } }));
  };
  const feed = (all: string, end = false) => { const l = all.split('\n'), stopAt = end ? l.length : l.length - 1; for (; lines.n < stopAt; lines.n++) take(l[lines.n]); };
  let whole = '', cut = false, code: Fail | null = null;
  try { cut = await answer(ask, (t) => { whole = t; if (!signal.aborted) feed(t); }, signal); feed(whole, true); } catch (e) { code = e instanceof AiError ? e.code : 'lost'; if (code !== 'refused') feed(whole, true); }
  ctl = null;
  const pieces = get().busy?.pieces.length ?? 0, nothing = kind === 'new' ? pieces === 0 : got === 0;
  if (nothing && kind === 'new' && useApp.getState().draftId === mine) useApp.setState(before);
  if (!nothing) { const v: Version = { id: uid(), label, recipe }; put((s) => ({ versions: [...(kind === 'new' ? [] : s.versions), v].slice(-8), at: v.id, done: done ?? (kind === 'new' ? { note: '', sew: [] } : s.done) })); }
  const text = no || (code ? SAY[code] : nothing ? 'The answer held no design. Try again, or say it in other words.' : cut ? 'The answer was cut short. Ask for the missing pieces below.' : '');
  put({ busy: null, error: text ? { code: no ? 'said' : (code ?? 'lost'), text, kept: !nothing } : null });
}

const short = (w: string) => { const t = w.trim().replace(/\s+/g, ' '); return t.length > 34 ? t.slice(0, 32).trimEnd() + '…' : t; };
export function start() { const { ai, words } = get(); if (ai) void run('new', words, 'First version', ai.ask, ai.pictures); }
export function change(words: string, label = short(words)) { const { ai } = get(); if (ai) void run('change', words, label, ai.ask, ai.pictures); }
/** An answer from an AI chat of the visitor's own, played back line by line. */
export function paste(text: string) {
  void run('new', get().words, 'First version', async (_a, on, s) => { const l = text.split('\n'); let all = ''; for (const q of l) { if (s.aborted) throw new AiError('stopped'); all += q + '\n'; on(all); if (q.trim()) await new Promise((r) => setTimeout(r, 170)); } return false; }, false);
}
export const askText = () => { const { words, follow, pictures, only } = get(); return asText({ words, follow, pictures: pictures.map((p) => p.blob), only }); };
export function pick(v: Version) { useApp.getState().edit(() => v.recipe, 'version' + v.id); put({ at: v.id }); }
