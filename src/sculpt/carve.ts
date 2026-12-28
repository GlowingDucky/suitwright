import { rigFor } from '../engine/body';
import { ask } from '../engine/client';
import { autoPlace, bodyKey, getRaw, type Raw, TURNS } from '../engine/import';
import type { Body } from '../engine/measures';
import { PARTS, plainPlate } from '../engine/parts';
import { cfg, DEFAULT_RECIPE, type FileRef, PART_IDS, type PartId, type Recipe } from '../engine/recipe';
import { sitLump } from '../engine/wear';
import { forgetFile, keepRaw } from '../files';
import { useApp } from '../store';

export type From = NonNullable<FileRef['from']>;
export const bare = (): Recipe => ({ ...DEFAULT_RECIPE, name: 'My build', style: 'plain', wear: 0.15, parts: Object.fromEntries(PART_IDS.map((p) => [p, { on: false }])) as Recipe['parts'] });

const name32 = (s: string) => { let o = ''; for (let k = 0; k < 4; k++) { let h = 0x811c9dc5 ^ (k * 0x9e3779b1); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); o += (h >>> 0).toString(16).padStart(8, '0'); } return o; };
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
