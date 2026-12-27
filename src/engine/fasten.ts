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
    return [{ id, pieces: d.lr ? 2 : 1, perPiece: s.n, width: s.width, length: Math.round(g / 10) * 10, what: s.what }];
  });
}

export function shopping(rig: Rig, r: Recipe, cut: CutPart[], joint: JointId): ShopItem[] {
  const rows = straps(rig, r), metres = (w: number) => rows.filter((x) => x.width === w).reduce((a, x) => a + (x.pieces * x.perPiece * x.length) / 1000, 0), count = (w: number) => rows.filter((x) => x.width === w).reduce((a, x) => a + x.pieces * x.perPiece, 0);
  const joints = cut.reduce((a, c) => a + c.joints, 0), area = cut.reduce((a, c) => a + c.pieces.reduce((q, p) => q + p.area, 0), 0) / 2 / 1e6;
  const out: ShopItem[] = [
    { name: '25 mm webbing or elastic', qty: `${Math.ceil(metres(25) * 1.1)} m`, why: 'Arms, legs and hangers. Use elastic at elbows, knees and shoulders.' },
    { name: '40 mm webbing', qty: `${Math.ceil(metres(40) * 1.1)} m`, why: 'Chest, back and belt.' },
    { name: '25 mm side-release buckles', qty: String(Math.ceil(count(25) * 0.6)), why: 'One per strap that is not elastic.' },
    { name: '40 mm side-release buckles', qty: String(count(40)), why: 'Shoulders, ribs, back and belt.' },
    { name: `EVA foam sheet, ${Math.max(4, Math.round(r.pad * 0.6))} mm`, qty: `${(area * 0.45).toFixed(1)} m²`, why: 'Glued inside in pads, not full coverage, so air can move.' },
    { name: 'Filler primer', qty: `${Math.max(1, Math.ceil(area * 2 / 1.5))} cans`, why: 'Two coats. Sand at 220 grit between them.' },
  ];
  if (joints) {
    if (joint === 'magnet') out.push({ name: 'Neodymium magnets 6 × 3 mm', qty: String(joints * 2), why: 'Two per joint, plus a few spare.' });
    if (joint === 'bolt') out.push({ name: 'M3 × 16 screws', qty: String(joints), why: 'One per joint.' }, { name: 'M3 heat-set inserts, for a 4.1 mm hole', qty: String(joints), why: 'Pressed in with a soldering iron.' });
    if (joint === 'key' || joint === 'pin') out.push({ name: joint === 'key' ? 'Printed bow-tie keys' : 'Printed 5 × 16 mm pins', qty: String(joints), why: 'Included in your download, on one plate.' });
    if (joint !== 'magnet') out.push({ name: 'Glue for the seams', qty: '1 set', why: 'Two-part epoxy, or thick CA glue with activator.' });
  }
  return out;
}

/** Legs first, because you cannot reach them once the chest is on. */
export const WEAR_ORDER: PartId[] = ['boot', 'shin', 'knee', 'thigh', 'belt', 'tasset', 'abdomen', 'gorget', 'chest', 'back', 'upperarm', 'elbow', 'pauldron', 'forearm', 'hand', 'helm', 'visor', 'crest'];
export const sideName = (s: Side) => (s === 'L' ? 'left' : s === 'R' ? 'right' : '');
