import { create } from 'zustand';
import { rigFor } from '../engine/body';
import { ask } from '../engine/client';
import { autoPlace, bodyKey, getRaw, type Raw, TURNS } from '../engine/import';
import type { Body } from '../engine/measures';
import { activeParts, PARTS, plainPlate } from '../engine/parts';
import { moved, skinOf, unmade, worn } from '../engine/skins';
import { cfg, DEFAULT_RECIPE, type FileRef, PART_IDS, type PartId, type Recipe } from '../engine/recipe';
import { sitLump } from '../engine/wear';
import { forgetFile, keepRaw } from '../files';
import { useApp } from '../store';

export type From = NonNullable<FileRef['from']>;
export const bare = (): Recipe => ({ ...DEFAULT_RECIPE, name: 'My build', style: 'plain', wear: 0.15, parts: Object.fromEntries(PART_IDS.map((p) => [p, { on: false }])) as Recipe['parts'] });

export const name32 = (s: string) => { let o = ''; for (let k = 0; k < 4; k++) { let h = 0x811c9dc5 ^ (k * 0x9e3779b1); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); o += (h >>> 0).toString(16).padStart(8, '0'); } return o; };
const slotOf = (r: Recipe, id: PartId, right: boolean) => (right && cfg(r, id).fileR ? 'fileR' : 'file') as 'file' | 'fileR';

/** The foot's own frame lies on its back: up on the leg is forward there. */
const BOOT = TURNS.findIndex((R) => [1, 0, 0, 0, 0, -1, 0, 1, 0].every((v, i) => Math.abs(R[i] - v) < 0.01));
/** How a solid file starts out on the body. `upright` when it is known to stand with its front forward, as generators deliver it. */
export function seatLump(raw: Raw, body: Body, r: Recipe, id: PartId, right: boolean, upright: boolean): Omit<From, 'body'> {
  const rig = rigFor(body), plate = plainPlate(rig, r, id), rot = upright ? (id === 'boot' ? BOOT : 0) : autoPlace(raw, plate, right).rot, s = sitLump(raw, rig, r, id, rot, right, plate);
  return { id: raw.id, name: raw.name, rot, size: s.size, pos: s.pos, flip: right, room: 0, wall: 5 };
}
/** Carves a sculpt to the wearer and puts it on the suit. The sculpt itself is kept, so it can be done again. */
export async function carve(id: PartId, from: Omit<From, 'body'>, o: { grow?: boolean; right?: boolean; was?: FileRef } = {}): Promise<{ pokes: boolean; grams: number; rebuilt: boolean }> {
  const app = useApp.getState(), body = app.body(), r = app.recipe, draft = app.draftId, key = bodyKey(rigFor(body)), as = name32(JSON.stringify([from, key, r.pad, r.wall, id])), how = { room: from.room, wall: from.wall, grow: o.grow, eyes: from.eyes, open: from.open }, seat = { rot: from.rot, unit: 1, size: from.size, pos: from.pos, flip: from.flip };
  const got = (await ask({ t: 'wear', body, recipe: r, id, src: from.id, seat, how, name: from.name, as }).done)[0]; if (!got || !('worn' in got)) throw new Error('This piece could not be carved.');
  const w = got.worn; keepRaw(w.raw);
  const now = useApp.getState(); if (now.draftId !== draft) return w.report; // another suit was opened in the meantime
  const c = cfg(now.recipe, id), slot = o.right ? 'fileR' : slotOf(now.recipe, id, from.flip && !!c.file && !c.file.from?.flip), old = c[slot], f: FileRef = { id: w.raw.id, name: from.name, rot: 0, unit: 1, size: 1, pos: w.pos, flip: false, madeFor: Math.round(body.m.height), follow: 1, areas: old?.from?.id === from.id ? undefined : old?.areas, own: old?.from?.id === from.id ? old.own : !!w.raw.rgb || undefined, from: { ...from, size: w.size, body: key }, ...(o.was?.url || old?.url ? { url: o.was?.url ?? old?.url } : {}) };
  now.part(id, { on: true, [slot]: f }, `carve${id}`);
  if (old?.from && old.id !== f.id) forgetFile(old.id);
  return w.report;
}
/** Drops a solid file onto a piece: seats it, carves it and says what to look at. */
export async function wear(raw: Raw, id: PartId, right: boolean, upright: boolean, eyes?: From['eyes']) {
  const app = useApp.getState(), both = right && PARTS[id].lr && !!cfg(app.recipe, id).file;
  return carve(id, { ...seatLump(raw, app.body(), app.recipe, id, right, upright), ...(id === 'helm' && eyes ? { eyes } : {}) }, { grow: true, right: both });
}
export const sourceOf = (f?: FileRef) => (f?.from ? getRaw(f.from.id) : undefined);

/** Slots whose print shape is missing or was made for another body. */
export function toMake(r: Recipe, body: Body): { id: PartId; slot: 'file' | 'fileR'; f: FileRef }[] {
  const key = bodyKey(rigFor(body)), out: { id: PartId; slot: 'file' | 'fileR'; f: FileRef }[] = [];
  for (const id of activeParts(r)) for (const slot of ['file', 'fileR'] as const) { const f = cfg(r, id)[slot]; if (f?.from?.look && skinOf(f) && (unmade(f) || f.from.body !== key)) out.push({ id, slot, f }); }
  return out;
}
interface Making { at: number; of: number; what: string; error: string }
export const useMaking = create<Making>(() => ({ at: 0, of: 0, what: '', error: '' }));
let halt = false; export const stopMaking = () => { halt = true; };
/** Works out the closed, hollow shape of each piece for the printer. The screen keeps showing the original. */
export async function makeShapes() {
  if (useMaking.getState().of) return; halt = false; const app = useApp.getState(), body = app.body(), rig = rigFor(body), key = bodyKey(rig), draft = app.draftId, list = toMake(app.recipe, body), bad: string[] = [], small = Math.min(screen.width, screen.height) < 700;
  for (const [n, { id, slot, f }] of list.entries()) {
    if (halt || useApp.getState().draftId !== draft) break; const what = PARTS[id].label + (cfg(app.recipe, id).fileR ? (slot === 'fileR' ? ', right' : ', left') : ''), from = f.from!; useMaking.setState({ at: n + 1, of: list.length, what, error: '' });
    try {
      const r = useApp.getState().recipe, w = worn(rig, r, skinOf(f)!), t = moved(w, from), pos = new Float32Array(w.pos.length); for (let i = 0; i < pos.length; i += 3) pos.set(t.p([w.pos[i], w.pos[i + 1], w.pos[i + 2]]), i);
      const got = (await ask({ t: 'print', body, recipe: r, id, pos, line: w.line.map(t.p), how: { room: from.room, wall: from.wall, eyes: from.eyes }, name: from.name, as: name32(JSON.stringify([from, key, r.pad, id])), most: small ? 4e6 : 9e6 }).done)[0]; if (!got || !('worn' in got)) throw new Error('empty');
      keepRaw(got.worn.raw); const now = useApp.getState(); if (now.draftId !== draft) break; const c = cfg(now.recipe, id)[slot]; if (JSON.stringify(c?.from) !== JSON.stringify(from)) continue; // changed in the meantime, made again next time
      if (!unmade(f)) forgetFile(f.id); now.part(id, { [slot]: { ...f, id: got.worn.raw.id, rot: 0, unit: 1, size: 1, pos: got.worn.pos, flip: false, madeFor: Math.round(body.m.height), from: { ...from, body: key, ...(got.worn.report.narrow && from.halves === undefined ? { halves: true } : {}) } } }, 'shapes');
    } catch { bad.push(what); }
  }
  useMaking.setState({ at: 0, of: 0, what: '', error: bad.length ? `No print shape could be made for: ${bad.join('; ')}.` : '' });
}
/** Opens a piece in a front and a back half. The shape itself stays the same. */
export function halve(id: PartId, slot: 'file' | 'fileR', halves: boolean) { const app = useApp.getState(), f = cfg(app.recipe, id)[slot]; if (f?.from) app.part(id, { [slot]: { ...f, from: { ...f.from, halves } } }); }
/** Moves, turns or resizes an original piece. Shows at once, the print shape follows later. */
export function adjust(id: PartId, slot: 'file' | 'fileR', o: Partial<From>) { const app = useApp.getState(), f = cfg(app.recipe, id)[slot]; if (!f?.from) return; if (!unmade(f)) forgetFile(f.id); app.part(id, { [slot]: { ...f, id: f.from.id, from: { ...f.from, ...o } } }, `adjust${id}`); }
