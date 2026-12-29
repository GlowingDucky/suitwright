import { create } from 'zustand';
import { rigFor } from '../engine/body';
import { ask, crew, renew } from '../engine/client';
import { autoPlace, bodyKey, getRaw, prepare, type Raw, TURNS } from '../engine/import';
import { bounds } from '../engine/patch';
import type { Body } from '../engine/measures';
import { activeParts, PARTS, plainPlate } from '../engine/parts';
import { moved, skinOf, unmade, worn } from '../engine/skins';
import { cfg, DEFAULT_RECIPE, type FileRef, PART_IDS, type PartId, type Recipe } from '../engine/recipe';
import { sitLump } from '../engine/wear';
import { forgetFile, keepRaw } from '../files';
import { getSkinMat } from '../three/skinmat';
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
/** The relief picture of a material, for the worker. */
async function reliefOf(id: string, n: number): Promise<ImageData | null> {
  const b = getSkinMat(id)?.normal; if (!b) return null;
  try { const k = await createImageBitmap(b, { resizeWidth: n, resizeHeight: n, resizeQuality: 'high', colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(k, 0, 0); k.close(); const d = x.getImageData(0, 0, n, n); c.width = c.height = 0; return d; } catch { return null; } // printed without the fine relief
}
const slotFor = (r: Recipe, id: PartId, side: string) => (side === 'R' && cfg(r, id).fileR ? 'fileR' : 'file') as 'file' | 'fileR';
/** Every plate once: a mirrored pair counts as one, two different sides as two. */
export const checkList = (r: Recipe): { id: PartId; side: 'L' | 'R' | 'C' }[] => activeParts(r).filter((id) => cfg(r, id).file?.from).flatMap((id): { id: PartId; side: 'L' | 'R' | 'C' }[] => (!PARTS[id].lr ? [{ id, side: 'C' }] : cfg(r, id).fileR ? [{ id, side: 'L' }, { id, side: 'R' }] : [{ id, side: cfg(r, id).one ?? 'L' }]));
interface Making { at: number; of: number; what: string; error: string }
export const useMaking = create<Making>(() => ({ at: 0, of: 0, what: '', error: '' }));
let halt = false; export const stopMaking = () => { halt = true; };
/** Works out the closed, hollow shape of each piece for the printer. The screen keeps showing the original. */
export async function makeShapes() {
  if (useMaking.getState().of) return; halt = false; const app = useApp.getState(), body = app.body(), rig = rigFor(body), key = bodyKey(rig), draft = app.draftId, list = toMake(app.recipe, body), bad: string[] = [], small = Math.min(screen.width, screen.height) < 700;
  // Each piece stands on its own, so a computer with cores to spare makes a few at once.
  const cores = navigator.hardwareConcurrency || 2, lanes = small ? 1 : Math.min(3, Math.max(1, Math.floor(cores / 3)), Math.max(1, list.length)), all = checkList(app.recipe).length, tris = small ? 1.6e5 : all > 14 ? 2.4e5 : all > 6 ? 3.4e5 : 5e5, queue = [...list]; let done = 0; const busy = new Set<string>(), tell = () => useMaking.setState({ at: Math.min(list.length, done + 1), of: list.length, what: [...busy].join(' and '), error: '' });
  const lane = async () => {
    let team = crew(1), has = new Set<string>(), made = 0; // a fresh worker every few pieces: the geometry engine never gives memory back
    try {
    for (let q = queue.shift(); q; q = queue.shift()) {
      if (halt || useApp.getState().draftId !== draft) break; const { id, slot, f } = q, what = PARTS[id].label + (cfg(app.recipe, id).fileR ? (slot === 'fileR' ? ', right' : ', left') : ''), from = f.from!; busy.add(what); tell(); if (made++ && made % 4 === 0) { team.close(); team = crew(1); has = new Set(); }
      try {
        const r = useApp.getState().recipe, sk = skinOf(f)!, w = worn(rig, r, sk), t = moved(w, from), pos = new Float32Array(w.pos.length), nrm = new Float32Array(w.pos.length); for (let i = 0; i < pos.length; i += 3) { pos.set(t.p([w.pos[i], w.pos[i + 1], w.pos[i + 2]]), i); nrm.set(t.n([w.nrm![i], w.nrm![i + 1], w.nrm![i + 2]]), i); }
        for (const g of sk.groups) if (!has.has(g.mat)) { has.add(g.mat); const d = await reliefOf(g.mat, small ? 512 : 1024); if (d) await team.ask(0, { t: 'relief', id: g.mat, n: d.width, d: d.data }); }
        const got = (await team.ask(0, { t: 'print', body, recipe: r, id, pos, line: w.line.map(t.p), how: { room: from.room, wall: from.wall, eyes: from.eyes }, name: from.name, as: name32(JSON.stringify([from, key, r.pad, id])), most: small ? 4e6 : 9e6, look: { nrm, uv: sk.uv, groups: sk.groups, tris, depth: from.relief ?? 0.85 } }))[0];
        if (!got || !('worn' in got)) throw new Error('empty');
        keepRaw(got.worn.raw); const now = useApp.getState(); if (now.draftId !== draft) break; const c = cfg(now.recipe, id)[slot], eyes = from.eyes ?? got.worn.eyes;
        if (JSON.stringify(c?.from) === JSON.stringify(from)) { if (!unmade(f)) forgetFile(f.id); fresh.add(id); now.part(id, { [slot]: { ...f, id: got.worn.raw.id, rot: 0, unit: 1, size: 1, pos: got.worn.pos, flip: false, madeFor: Math.round(body.m.height), from: { ...from, ...(eyes ? { eyes } : {}), body: key, ...(got.worn.report.narrow && from.halves === undefined ? { halves: true } : {}) } } }, 'shapes'); } // else changed in the meantime, made again next time
      } catch { bad.push(what); }
      busy.delete(what); done++; tell();
    }
    } finally { team.close(); }
  };
  const fresh = new Set<PartId>(); await Promise.all(Array.from({ length: lanes }, lane));
  // With every piece known, make room to move, and open what you could not get into.
  if (!halt && useApp.getState().draftId === draft && list.length) try {
    const n = list.length; useMaking.setState({ at: n, of: n, what: 'Making room to move' }); renew(); const now = useApp.getState(), got = await ask({ t: 'room', body, recipe: now.recipe, fresh: [...fresh] }, (q) => { if ('say' in q) useMaking.setState({ what: `Making room: ${q.say.toLowerCase()}` }); }).done, room = got.find((q) => 'room' in q);
    if (room && 'room' in room && useApp.getState().draftId === draft) for (const q of room.room) {
      const slot = slotFor(useApp.getState().recipe, q.id, q.side), f = cfg(useApp.getState().recipe, q.id)[slot]; if (!f?.from) continue; const raw = prepare(name32(`${f.id}room${q.lost.toFixed(5)}`), f.name, q.pos, q.idx), b = bounds(q.pos), p = bounds(plainPlate(rig, useApp.getState().recipe, q.id).pos); keepRaw(raw); forgetFile(f.id);
      useApp.getState().part(q.id, { [slot]: { ...f, id: raw.id, pos: b.lo.map((v, k) => (v + b.hi[k]) / 2 - (p.lo[k] + p.hi[k]) / 2) as FileRef['pos'], from: { ...f.from, lost: Math.round(q.lost * 100) } } }, 'shapes');
    }
    renew(); useMaking.setState({ what: 'Checking that you can get in' }); const r = useApp.getState().recipe, seen = checkList(r).filter((q) => !['chest', 'back'].includes(q.id));
    for (const q of await ask({ t: 'check', body, recipe: r, list: seen }).done) if ('check' in q && q.check.on.how === 'halves' && useApp.getState().draftId === draft) { const slot = slotFor(useApp.getState().recipe, q.check.id, q.check.side), f = cfg(useApp.getState().recipe, q.check.id)[slot]; if (f?.from && f.from.halves === undefined) useApp.getState().part(q.check.id, { [slot]: { ...f, from: { ...f.from, halves: true } } }, 'shapes'); }
  } catch (e) { console.warn(e); bad.push('Making room to move'); }
  useMaking.setState({ at: 0, of: 0, what: '', error: bad.length ? `No print shape could be made for: ${bad.join('; ')}.` : '' });
}
/** Opens a piece in a front and a back half. The shape itself stays the same. */
export function halve(id: PartId, slot: 'file' | 'fileR', halves: boolean) { const app = useApp.getState(), f = cfg(app.recipe, id)[slot]; if (f?.from) app.part(id, { [slot]: { ...f, from: { ...f.from, halves } } }); }
/** Moves, turns or resizes an original piece. Shows at once, the print shape follows later. */
export function adjust(id: PartId, slot: 'file' | 'fileR', o: Partial<From>) { const app = useApp.getState(), f = cfg(app.recipe, id)[slot]; if (!f?.from) return; if (!unmade(f)) forgetFile(f.id); app.part(id, { [slot]: { ...f, id: f.from.id, from: { ...f.from, lost: undefined, ...o } } }, `adjust${id}`); }
