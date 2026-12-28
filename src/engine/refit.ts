import { type Rig, type SegId, rigFor } from './body';
import type { Body } from './measures';
import { activeParts, specFor } from './parts';
import { patchSize } from './patch';
import type { PartId, Recipe } from './recipe';
import type { V3 } from './vec';

/** Where on the body a piece has to go around something. */
const GRIP: Partial<Record<PartId, [SegId, (r: Rig) => number][]>> = {
  helm: [['helm', (r) => 0.6 * r.headH]], gorget: [['torso', (r) => 1.05 * r.torsoLen]],
  chest: [['torso', (r) => 0.6 * r.torsoLen], ['torso', (r) => 0.73 * r.torsoLen]], back: [['torso', (r) => 0.6 * r.torsoLen], ['torso', (r) => 0.73 * r.torsoLen]],
  abdomen: [['torso', (r) => 0.36 * r.torsoLen], ['torso', (r) => 0.46 * r.torsoLen]], belt: [['torso', (r) => 0.2 * r.torsoLen]],
  pauldron: [['arm', () => 0]], upperarm: [['arm', (r) => -0.5 * r.joint.upperArm]], elbow: [['fore', () => 0]],
  forearm: [['fore', (r) => -0.22 * r.joint.foreArm], ['fore', (r) => -0.85 * r.joint.foreArm]],
  tasset: [['thigh', (r) => -0.2 * r.joint.thigh]], thigh: [['thigh', (r) => -0.35 * r.joint.thigh], ['thigh', (r) => -0.8 * r.joint.thigh]],
  knee: [['shin', () => 0]], shin: [['shin', (r) => -0.3 * r.joint.shin], ['shin', (r) => -0.85 * r.joint.shin]],
};

export interface RefitRow {
  id: PartId;
  /** Size on you divided by size on the maker. */
  w: number; d: number; l: number;
  /** Air left per side, in mm, if you had scaled the file by body height instead. */
  naive: number;
  verdict: 'pinches' | 'tight' | 'fine' | 'loose';
}

function extents(rig: Rig, r: Recipe, id: PartId): V3 {
  const s = specFor(rig, r, id), lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 8; j++) { const p = s.surf(i / 12, j / 8); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } }
  return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
}

/** What the automatic refit does to each piece, next to what plain scaling would have done. */
export function compareFit(maker: Body, me: Body, r: Recipe): RefitRow[] {
  const A = rigFor(maker), B = rigFor(me), k = me.m.height / maker.m.height;
  const done = new Set<PartId>(['visor', 'crest', 'hand', 'boot']);
  return activeParts(r).filter((p) => !done.has(p) && !r.parts[p]?.file).map((id) => {
    const a = extents(A, r, id), b = extents(B, r, id), pad = r.pad * (id === 'helm' ? 1.5 : 0.9);
    let naive = Infinity;
    for (const [seg, y] of GRIP[id] ?? []) naive = Math.min(naive, k * (A.seg[seg].girth(y(A)) / (2 * Math.PI) + pad) - B.seg[seg].girth(y(B)) / (2 * Math.PI));
    const verdict = naive < 1.5 ? 'pinches' : naive < pad - 4 ? 'tight' : naive > pad + 7 ? 'loose' : 'fine';
    return { id, w: b[0] / a[0], d: b[2] / a[2], l: b[1] / a[1], naive, verdict };
  });
}

/** How alike two builds are, independent of height. 1 = same proportions. */
export function likeness(a: Body, b: Body) {
  const K = ['shoulder', 'chest', 'waist', 'hip', 'inseam', 'thigh', 'bicep'] as const;
  let d = 0;
  for (const k of K) d += (a.m[k] / a.m.height / (b.m[k] / b.m.height) - 1) ** 2;
  return Math.exp(-Math.sqrt(d / K.length) * 9) * Math.exp(-Math.abs(a.m.height - b.m.height) / 900);
}

export { patchSize };
