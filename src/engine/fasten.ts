import type { Side } from './body';
import { type Rig } from './body';
import type { CutPart, JointId } from './cut';
import { activeParts, PARTS } from './parts';
import type { PartId, Recipe } from './recipe';

/** Share of the limb a strap has to bridge, because the plate covers the rest. */
const GAP: Partial<Record<PartId, number>> = { abdomen: 0.62, belt: 1, pauldron: 0.95, upperarm: 0.42, elbow: 0.65, forearm: 0.28, thigh: 0.42, knee: 0.62, shin: 0.28 };
export interface StrapRow { id: PartId; pieces: number; perPiece: number; width: number; length: number; what: string }
export interface ShopItem { name: string; qty: string; why: string }

export function straps(rig: Rig, r: Recipe): StrapRow[] {
  return activeParts(r).flatMap((id) => {
    const d = PARTS[id], s = d.straps;
    if (!s) return [];
    const g = s.girth ? rig.seg[s.girth[0]].girth(s.girth[1](rig)) * (GAP[id] ?? 1) + (id === 'belt' ? 200 : 130) : s.fixed!;
    return [{ id, pieces: d.lr && !r.parts[id]?.one ? 2 : 1, perPiece: s.n, width: s.width, length: Math.round(g / 10) * 10, what: s.what }];
  });
}

export function shopping(rig: Rig, r: Recipe, cut: CutPart[], joint: JointId, anchored = false): ShopItem[] {
  const rows = straps(rig, r), metres = (w: number) => rows.filter((x) => x.width === w).reduce((a, x) => a + (x.pieces * x.perPiece * x.length) / 1000, 0), count = (w: number) => rows.filter((x) => x.width === w).reduce((a, x) => a + x.pieces * x.perPiece, 0);
  const mags = cut.reduce((a, c) => a + (c.magnets ?? 0), 0), joints = cut.reduce((a, c) => a + c.joints, 0) - (joint === 'magnet' ? 0 : mags), area = cut.reduce((a, c) => a + c.pieces.reduce((q, p) => q + p.area, 0), 0) / 2 / 1e6;
  const out: ShopItem[] = [
    { name: '25 mm webbing or elastic', qty: `${Math.ceil(metres(25) * 1.1)} m`, why: 'Arms, legs and hangers. Use elastic at elbows, knees and shoulders.' },
    { name: '40 mm webbing', qty: `${Math.ceil(metres(40) * 1.1)} m`, why: 'Chest, back and belt.' },
    { name: '25 mm side-release buckles', qty: String(Math.ceil(count(25) * 0.6)), why: 'One per strap that is not elastic.' },
    { name: '40 mm side-release buckles', qty: String(count(40)), why: 'Shoulders, ribs, back and belt.' },
    { name: `EVA foam sheet, ${Math.max(4, Math.round(r.pad * 0.6))} mm`, qty: `${(area * 0.45).toFixed(1)} m²`, why: 'Glued inside in pads, not full coverage, so air can move.' },
    { name: 'Filler primer', qty: ((n) => `${n} ${n === 1 ? 'can' : 'cans'}`)(Math.max(1, Math.ceil(area * 2 / 1.5))), why: 'Two coats. Sand at 220 grit between them.' },
  ];
  if (joints) {
    if (joint === 'magnet') out.push({ name: 'Neodymium magnets 6 × 3 mm', qty: String(joints * 2), why: 'Two per joint, plus a few spare.' });
    if (joint === 'bolt') out.push({ name: 'M3 × 16 screws', qty: String(joints), why: 'One per joint.' }, { name: 'M3 heat-set inserts, for a 4.1 mm hole', qty: String(joints), why: 'Pressed in with a soldering iron.' });
    if (joint === 'key' || joint === 'pin') out.push({ name: joint === 'key' ? 'Printed bow-tie keys' : 'Printed 5 × 16 mm pins', qty: String(joints), why: 'Included in your download, on one plate.' });
    if (joint !== 'magnet') out.push({ name: 'Glue for the seams', qty: '1 set', why: 'Two-part epoxy, or thick CA glue with activator.' });
  }
  if (mags && joint !== 'magnet') out.push({ name: 'Neodymium magnets 6 × 3 mm', qty: String(mags * 2), why: 'For the pieces that open in two halves. Two per joint, plus a few spare.' });
  const own = rows.filter((x) => r.parts[x.id]?.file), n = own.reduce((a, x) => a + x.pieces * x.perPiece * 2, 0);
  if (n && !anchored) out.push({ name: 'Printed strap loops', qty: String(n), why: 'Files you brought have no strap slots. Glue a loop inside at both ends of each strap. Included in your download.' });
  return out.filter((x) => !/^0(\.0)?( |$)/.test(x.qty));
}
/** How many glue-in loops the brought-along pieces need, per webbing width. */
export const loops = (rig: Rig, r: Recipe) => [25, 40].map((w) => straps(rig, r).filter((x) => x.width === w && r.parts[x.id]?.file).reduce((a, x) => a + x.pieces * x.perPiece * 2, 0));

/** Legs first, because you cannot reach them once the chest is on. */
export const WEAR_ORDER: PartId[] = ['boot', 'shin', 'knee', 'thigh', 'belt', 'tasset', 'abdomen', 'gorget', 'chest', 'back', 'upperarm', 'elbow', 'pauldron', 'forearm', 'hand', 'helm', 'visor', 'crest'];
export const sideName = (s: Side) => (s === 'L' ? 'left' : s === 'R' ? 'right' : '');
