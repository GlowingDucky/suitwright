import type { Body } from './measures';
import { type Bone, type Rig, type Segment, type Side, rigFor } from './body';
import { type Feature, type PatchSpec, type Solid, type Zone, bounds, buildPatch, loft, merge, mirror, patchSize, ZONES } from './patch';
import { type Flat, flatten } from './flat';
import { corners, distance, outline, reach } from './marks';
import { addRaw, bodyKey, type FitReport, fitFile, getRaw, type Raw, viewOf } from './import';
import { skinOf, unmade, worn } from './skins';
import { type PartId, type Recipe, type StyleId, cfg, isOn, PART_IDS, type FileRef } from './recipe';
import { type V3, add, cross, dot, lerp, mul, norm, rad, smooth, sub } from './vec';

export interface PartDef {
  id: PartId; label: string; code: string; bone: Bone; lr: boolean; group: 'Head' | 'Torso' | 'Arms' | 'Legs';
  /** How it stays on. */
  worn: string;
  /** Straps per piece; girth is where on the body the strap runs. */
  straps?: { n: number; width: 25 | 40; girth?: [keyof Rig['seg'], (r: Rig) => number]; fixed?: number; what: string };
}

export const PARTS: Record<PartId, PartDef> = {
  helm: { id: 'helm', label: 'Helmet', code: 'HE', bone: 'head', lr: false, group: 'Head', worn: 'Foam pads at brow, crown and nape. Pull it on from above.' },
  visor: { id: 'visor', label: 'Visor', code: 'VI', bone: 'head', lr: false, group: 'Head', worn: 'Sits behind the helmet opening on four M3 screws or hot glue. Print in clear PETG or cut from tinted sheet.' },
  crest: { id: 'crest', label: 'Crest', code: 'CR', bone: 'head', lr: false, group: 'Head', worn: 'Glued to the helmet. Use magnets if you travel with it.' },
  gorget: { id: 'gorget', label: 'Collar', code: 'GO', bone: 'chest', lr: false, group: 'Torso', worn: 'Opens at the back with one strap. Goes on before the chest plate.', straps: { n: 1, width: 25, fixed: 160, what: 'closes the collar at the nape' } },
  chest: { id: 'chest', label: 'Chest plate', code: 'CH', bone: 'chest', lr: false, group: 'Torso', worn: 'Hangs from two shoulder straps shared with the back plate, and closes at the ribs with two side straps.', straps: { n: 4, width: 40, fixed: 220, what: 'two over the shoulders, two at the ribs' } },
  back: { id: 'back', label: 'Back plate', code: 'BA', bone: 'chest', lr: false, group: 'Torso', worn: 'Shares its straps with the chest plate.' },
  abdomen: { id: 'abdomen', label: 'Abdomen', code: 'AB', bone: 'waist', lr: false, group: 'Torso', worn: 'Hangs inside the chest plate on elastic, so you can still bend. One strap around the back.', straps: { n: 1, width: 40, girth: ['torso', (r) => 0.46 * r.torsoLen], what: 'around the lower back' } },
  belt: { id: 'belt', label: 'Belt', code: 'BE', bone: 'torso', lr: false, group: 'Torso', worn: 'Threads onto a 40 mm webbing belt that closes at the back. Carries the hip plates.', straps: { n: 1, width: 40, girth: ['torso', (r) => 0.2 * r.torsoLen], what: 'full waist belt' } },
  pauldron: { id: 'pauldron', label: 'Shoulder', code: 'SH', bone: 'clav', lr: true, group: 'Arms', worn: 'Snaps to the chest shoulder strap, with an elastic loop around the arm.', straps: { n: 1, width: 25, girth: ['arm', (r) => -0.4 * r.joint.upperArm], what: 'elastic arm loop' } },
  upperarm: { id: 'upperarm', label: 'Upper arm', code: 'UA', bone: 'arm', lr: true, group: 'Arms', worn: 'One elastic strap around the inside of the arm. Hangs from the shoulder piece so it cannot slide.', straps: { n: 1, width: 25, girth: ['arm', (r) => -0.6 * r.joint.upperArm], what: 'around the inside of the arm' } },
  elbow: { id: 'elbow', label: 'Elbow', code: 'EL', bone: 'elbow', lr: true, group: 'Arms', worn: 'Wide elastic behind the joint so it follows the bend.', straps: { n: 1, width: 25, girth: ['fore', () => 0], what: 'elastic, stretches with the bend' } },
  forearm: { id: 'forearm', label: 'Forearm', code: 'FA', bone: 'fore', lr: true, group: 'Arms', worn: 'Two straps on the inside of the arm. Slide in hand first.', straps: { n: 2, width: 25, girth: ['fore', (r) => -0.4 * r.joint.foreArm], what: 'below the elbow and above the wrist' } },
  hand: { id: 'hand', label: 'Hand plate', code: 'HA', bone: 'hand', lr: true, group: 'Arms', worn: 'Glue or sew to the back of a glove.' },
  tasset: { id: 'tasset', label: 'Hip plate', code: 'HP', bone: 'tasset', lr: true, group: 'Legs', worn: 'Hangs from the belt on two webbing loops and swings when you walk.', straps: { n: 2, width: 25, fixed: 140, what: 'hanging loops to the belt' } },
  thigh: { id: 'thigh', label: 'Thigh', code: 'TH', bone: 'thigh', lr: true, group: 'Legs', worn: 'Two straps behind the leg, plus a hanger strap to the belt that carries the weight.', straps: { n: 2, width: 25, girth: ['thigh', (r) => -0.5 * r.joint.thigh], what: 'behind the thigh' } },
  knee: { id: 'knee', label: 'Knee', code: 'KN', bone: 'knee', lr: true, group: 'Legs', worn: 'Wide elastic behind the joint. Snaps to the shin so it does not slide down.', straps: { n: 1, width: 40, girth: ['shin', () => 0], what: 'elastic behind the knee' } },
  shin: { id: 'shin', label: 'Shin', code: 'SN', bone: 'shin', lr: true, group: 'Legs', worn: 'Two straps behind the calf. Rests on the shoe, so it cannot drop.', straps: { n: 2, width: 25, girth: ['shin', (r) => -0.35 * r.joint.shin], what: 'behind the calf' } },
  boot: { id: 'boot', label: 'Boot cover', code: 'BO', bone: 'foot', lr: true, group: 'Legs', worn: 'Elastic under the sole in front of the heel. Glue an anti-slip pad under it.', straps: { n: 1, width: 25, fixed: 260, what: 'elastic under the sole' } },
};

const PEAK: Record<StyleId, number> = { vanguard: 14, paladin: 30, lamellar: 9, exo: 0, chitin: 38, plain: 12 };
const CHEV: Record<StyleId, number> = { vanguard: 0.75, paladin: 0.5, lamellar: 0.25, exo: 0, chitin: 1, plain: 0 };

interface Ctx { rig: Rig; r: Recipe; id: PartId; st: StyleId; k: number; peak: number; chev: number; w: number; d: number; l: number; room: number; bulk: number; top: Fn; low: Fn }
function ctxFor(rig: Rig, r: Recipe, id: PartId): Ctx {
  const c = cfg(r, id), st = c.style ?? r.style;
  return {
    rig, r, id, st, k: r.relief, peak: PEAK[st] * r.point * (rig.body.m.height / 1780), chev: CHEV[st] * (0.35 + 0.65 * r.point),
    w: c.w ?? 1, d: c.d ?? 1, l: c.l ?? 1, room: c.room ?? 0, bulk: r.bulk, top: curve(c.top), low: curve(c.low),
  };
}

type Fn = (x: number) => number;
/** Smooth line through 7 handles spread over the width. */
export const curve = (v?: number[]): Fn => { if (!v || v.every((x) => !x)) return () => 0; const n = v.length - 1; return (s) => { const x = Math.min(n - 1e-6, Math.max(0, s * n)), i = Math.floor(x), f = x - i, p = (k: number) => v[Math.min(n, Math.max(0, k))], a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2); return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }; };
interface TubeOpt { seg: Segment; y0: number; y1: number; mid: number; span: number | Fn; low?: Fn; top?: Fn; closed?: boolean }

/** Maps the unit grid onto a stretch of a body segment. Interior lines bow with `chev`; the outline does not. */
function tube(c: Ctx, o: TubeOpt): PatchSpec['surf'] {
  const m = (o.y0 + o.y1) / 2, h = ((o.y1 - o.y0) / 2) * c.l, y0 = m - h, y1 = m + h;
  const span = typeof o.span === 'number' ? () => o.span as number : o.span;
  return (s, t) => {
    const q = Math.abs(2 * s - 1), tt = t + c.chev * 0.42 * (q - 0.5) * t * (1 - t);
    const y = lerp(y0 + (o.low?.(s) ?? 0) - c.low(s), y1 + (o.top?.(s) ?? 0) + c.top(s), tt), th = rad(o.mid + (s - 0.5) * span(tt));
    const p = o.seg.point(y, th), g = o.seg.at(y);
    return [g.cx + (p[0] - g.cx) * c.w, y, g.cz + (p[2] - g.cz) * c.d];
  };
}

/** Cap over a joint: a dome that runs straight down into a skirt of `drop` mm. */
function dome(c: Ctx, o: { c: V3; dir: V3; rx: number; ry: number; rs: number; up: number; down: number; drop: number; side: number }): PatchSpec['surf'] {
  const S = cross([0, 1, 0], o.dir), kx = Math.abs(o.dir[0]) > 0.5 ? c.w : c.d, ks = Math.abs(o.dir[0]) > 0.5 ? c.d : c.w;
  const A = rad(o.up) * o.ry, B = o.drop + rad(o.down) * o.ry, D = (A + B) * c.l;
  return (s, t) => {
    const q = Math.abs(2 * s - 1), tt = t + c.chev * 0.42 * (q - 0.5) * t * (1 - t);
    const v = lerp(-B * c.l - c.low(s), D - B * c.l + c.top(s), tt), psi = rad(lerp(-o.side, o.side, s)), cp = Math.cos(psi);
    let a = 0, y = v;
    if (v > 0 || o.drop === 0) { a = v / o.ry; y = o.ry * Math.sin(a); }
    const f = o.rx * kx * cp * Math.cos(a);
    return add(add(add(o.c, mul(o.dir, f)), [0, y, 0]), mul(S, o.rs * ks * Math.sin(psi) * (0.35 + 0.65 * Math.cos(a))));
  };
}

/** Cut-back on the inside of the elbow, where two plates would otherwise meet. */
const crook = (s: number, at: number) => Math.exp(-(((s - at) / 0.17) ** 2));
const bump = (s: number, t: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, t))) * (0.4 + 0.6 * Math.sin(Math.PI * s));
const tri = (s: number) => 1 - Math.abs(2 * s - 1);

/** Webbing slots at both edges, real size whatever the plate measures. */
const slots = (W: number, H: number, at: number[], width = 27): Feature[] =>
  at.flatMap((t) => [10 / W, 1 - 15.5 / W].map((s) => ({ k: 'hole' as const, s0: s, s1: s + 5.5 / W, t0: t - width / 2 / H, t1: t + width / 2 / H })));

const pl = (s0: number, s1: number, t0: number, t1: number, h: number, zone?: Zone, bevel = 2.4): Feature => ({ k: 'plate', s0, s1, t0, t1, h, zone, bevel });
/** The same plate on both sides of the centre line. */
const duo = (s0: number, s1: number, t0: number, t1: number, h: number, zone?: Zone, bevel?: number): Feature[] => [pl(s0, s1, t0, t1, h, zone, bevel), pl(1 - s1, 1 - s0, t0, t1, h, zone, bevel)];
const hole = (s0: number, s1: number, t0: number, t1: number): Feature => ({ k: 'hole', s0, s1, t0, t1 });

function limb(c: Ctx, long: boolean): Feature[] {
  const k = c.k;
  switch (c.st) {
    case 'plain': return [];
    case 'vanguard': return [
      { k: 'rim', w: 5, h: 0.8 * k, zone: 'secondary' },
      ...duo(0.1, 0.36, 0.1, 0.9, 1.7 * k), pl(0.4, 0.6, 0.06, 0.94, 2.6 * k, 'secondary'),
      pl(0.435, 0.565, 0.56, 0.86, 2 * k, 'primary'), ...(long ? [pl(0.485, 0.515, 0.16, 0.5, -1.6, 'glow', 0.8)] : []),
      ...duo(0.15, 0.31, 0.2, 0.25, -1.4, 'trim', 0.8), ...duo(0.15, 0.31, 0.29, 0.34, -1.4, 'trim', 0.8),
    ];
    case 'paladin': return [
      { k: 'ridge', s: 0.5, w: 0.5, h: 6 * k }, { k: 'flutes', s0: 0.2, s1: 0.8, t0: 0.16, t1: 0.7, n: 6, h: 2.2 * k },
      pl(-1, 2, 0.76, 0.8, 1.6 * k, 'trim', 1.4), { k: 'rim', w: 7, h: 2.2 * k, zone: 'trim' },
    ];
    case 'lamellar': return [
      { k: 'lames', t0: 0.04, t1: 0.96, n: long ? 7 : 4, h: 3.4 * k, band: 'secondary' },
      ...duo(0.24, 0.27, 0.05, 0.95, 1.6, 'trim', 1), { k: 'rim', w: 4.5, h: 1.4 * k, zone: 'trim', sides: 'lr' },
    ];
    case 'exo': return [
      ...duo(0.06, 0.4, 0.06, 0.94, 3 * k, undefined, 4), pl(0.44, 0.56, 0.04, 0.96, 1 * k, 'secondary'),
      pl(0.46, 0.54, 0.12, 0.3, 4 * k, 'trim', 3), ...duo(0.13, 0.33, 0.62, 0.66, -2, 'secondary', 1), ...duo(0.13, 0.33, 0.7, 0.74, -2, 'secondary', 1),
      ...(long ? [0.42, 0.5, 0.58].map((t) => hole(0.475, 0.525, t, t + 0.035)) : []), ...duo(0.1, 0.36, 0.14, 0.34, 1.6 * k, undefined, 3),
    ];
    case 'chitin': return [
      { k: 'ridge', s: 0.5, w: 0.34, h: 7 * k }, { k: 'lames', t0: 0.03, t1: 0.97, n: long ? 5 : 3, h: 5 * k, band: 'trim' }, ...duo(-1, 0.1, -1, 2, 0.8, 'secondary', 2),
    ];
  }
}

function torso(c: Ctx, front: boolean): Feature[] {
  const k = c.k;
  switch (c.st) {
    case 'plain': return [];
    case 'vanguard': return front ? [
      { k: 'rim', w: 6, h: 1 * k, zone: 'secondary' }, ...duo(0.1, 0.445, 0.48, 0.86, 3.4 * k, undefined, 5), ...duo(0.15, 0.4, 0.56, 0.78, 1.4 * k, undefined, 3),
      pl(0.462, 0.538, 0.3, 0.82, 2.4 * k, 'secondary'), pl(0.482, 0.518, 0.52, 0.74, -1.8, 'glow', 1),
      ...duo(0.13, 0.44, 0.27, 0.42, 2.2 * k, 'secondary', 3), ...duo(0.17, 0.44, 0.09, 0.22, 1.8 * k, undefined, 3), ...duo(0.13, 0.2, 0.62, 0.66, -1.6, 'trim', 0.8),
    ] : [
      { k: 'rim', w: 6, h: 1 * k, zone: 'secondary' }, pl(0.44, 0.56, 0.08, 0.92, 4 * k, 'secondary', 4), ...[0.2, 0.36, 0.52, 0.68].map((t) => pl(0.46, 0.54, t, t + 0.1, 2.4 * k, undefined, 2.5)),
      ...duo(0.12, 0.41, 0.46, 0.86, 3 * k, undefined, 5), ...duo(0.16, 0.41, 0.12, 0.4, 2 * k, undefined, 4), ...duo(0.2, 0.37, 0.24, 0.28, -1.6, 'glow', 0.9),
    ];
    case 'paladin': return [
      { k: 'ridge', s: 0.5, w: 0.42, h: (front ? 11 : 5) * k }, { k: 'flutes', s0: 0.14, s1: 0.86, t0: 0.05, t1: 0.42, n: 9, h: 2.6 * k },
      pl(-1, 2, 0.45, 0.48, 1.8 * k, 'trim', 1.3), ...duo(0.16, 0.42, 0.55, 0.84, 1.6 * k, 'secondary', 3), { k: 'rim', w: 9, h: 2.6 * k, zone: 'trim' },
    ];
    case 'lamellar': return [
      { k: 'lames', t0: 0.03, t1: 0.52, n: 5, h: 4 * k, band: 'secondary' }, pl(0.07, 0.93, 0.56, 0.9, 2.4 * k, undefined, 4), ...duo(0.2, 0.224, 0.04, 0.52, 1.8, 'trim', 1),
      pl(0.44, 0.56, 0.62, 0.8, 2.4 * k, 'trim', 4), { k: 'rim', w: 5, h: 1.4 * k, zone: 'trim' },
    ];
    case 'exo': return front ? [
      ...duo(0.08, 0.46, 0.46, 0.88, 4.5 * k, undefined, 6), pl(0.36, 0.64, 0.1, 0.4, 5 * k, 'secondary', 6), ...[0.15, 0.21, 0.27, 0.33].map((t) => hole(0.41, 0.59, t, t + 0.025)),
      ...duo(0.1, 0.32, 0.1, 0.38, 2.4 * k, undefined, 4), ...duo(0.14, 0.24, 0.72, 0.8, 2.4 * k, 'trim', 2.5), pl(0.485, 0.515, 0.46, 0.88, -1.4, 'glow', 1),
    ] : [
      pl(0.3, 0.7, 0.3, 0.86, 9 * k, 'secondary', 8), ...duo(0.34, 0.47, 0.38, 0.78, 5 * k, undefined, 5), ...duo(0.08, 0.26, 0.3, 0.8, 3 * k, undefined, 5), pl(0.2, 0.8, 0.08, 0.24, 3 * k, undefined, 5), ...duo(0.375, 0.435, 0.5, 0.54, 2 * k, 'trim', 1.4),
    ];
    case 'chitin': return [
      { k: 'ridge', s: 0.5, w: 0.3, h: (front ? 9 : 12) * k }, { k: 'lames', t0: 0.02, t1: 0.72, n: 5, h: 6 * k, band: 'trim' }, ...duo(-1, 0.09, -1, 2, 1, 'secondary', 2),
    ];
  }
}

function cap(c: Ctx, big: boolean): Feature[] {
  const k = c.k;
  switch (c.st) {
    case 'plain': return [];
    case 'vanguard': return [{ k: 'rim', w: 6, h: 1 * k, zone: 'secondary' }, pl(0.14, 0.86, 0.3, 0.9, 2.8 * k, undefined, 4), pl(0.24, 0.76, 0.42, 0.8, 1.8 * k, undefined, 4), pl(0.12, 0.88, 0.09, 0.22, 2.2 * k, 'secondary', 3), ...(big ? [pl(0.42, 0.58, 0.5, 0.56, -1.6, 'glow', 0.9)] : []), ...duo(0.3, 0.36, 0.12, 0.19, 1.4 * k, 'trim', 1.4)];
    case 'paladin': return [{ k: 'ridge', s: 0.5, w: 0.4, h: 7 * k }, { k: 'flutes', s0: 0.16, s1: 0.84, t0: 0.3, t1: 0.88, n: 7, h: 2.2 * k }, ...(big ? [{ k: 'lames', t0: 0.02, t1: 0.28, n: 2, h: 4 * k } as Feature] : []), { k: 'rim', w: 7, h: 2.2 * k, zone: 'trim' }];
    case 'lamellar': return [{ k: 'lames', t0: 0.03, t1: big ? 0.8 : 0.95, n: big ? 5 : 3, h: 4 * k, band: 'secondary' }, ...duo(0.22, 0.245, 0.04, 0.8, 1.6, 'trim', 1), { k: 'rim', w: 4.5, h: 1.3 * k, zone: 'trim', sides: 'lr' }];
    case 'exo': return [pl(0.1, 0.9, 0.12, 0.88, 4 * k, undefined, 6), pl(0.36, 0.64, 0.26, 0.7, 3 * k, 'secondary', 4), pl(0.44, 0.56, 0.4, 0.56, 2 * k, 'trim', 3), ...duo(0.18, 0.28, 0.34, 0.62, -2, 'secondary', 1.4)];
    case 'chitin': return [{ k: 'ridge', s: 0.5, w: 0.3, h: 12 * k }, { k: 'lames', t0: 0.02, t1: 0.86, n: big ? 4 : 2, h: 6 * k, band: 'trim' }];
  }
}

function band(c: Ctx): Feature[] {
  const k = c.k;
  switch (c.st) {
    case 'plain': return [];
    case 'vanguard': return [{ k: 'rim', w: 5, h: 1 * k, zone: 'secondary', sides: 'bt' }, pl(0.42, 0.58, 0.1, 0.9, 4 * k, 'secondary', 4), pl(0.46, 0.54, 0.36, 0.64, -1.6, 'glow', 1), ...duo(0.12, 0.24, 0.16, 0.84, 3 * k, undefined, 3), ...duo(0.27, 0.38, 0.16, 0.84, 3 * k, undefined, 3)];
    case 'paladin': return [{ k: 'rim', w: 6, h: 2 * k, zone: 'trim', sides: 'bt' }, { k: 'ridge', s: 0.5, w: 0.08, h: 6 * k }, pl(0.44, 0.56, 0.2, 0.8, 2.4 * k, 'trim', 3)];
    case 'lamellar': return [{ k: 'lames', t0: 0.04, t1: 0.96, n: 2, h: 3.4 * k, band: 'secondary' }, pl(0.45, 0.55, 0.08, 0.92, 4 * k, 'trim', 4)];
    case 'exo': return [...[0.1, 0.24, 0.62, 0.76].map((s) => pl(s, s + 0.12, 0.08, 0.92, 7 * k, undefined, 4)), pl(0.42, 0.58, 0.04, 0.96, 6 * k, 'secondary', 5), pl(0.47, 0.53, 0.3, 0.7, 2.4 * k, 'trim', 3)];
    case 'chitin': return [{ k: 'lames', t0: 0.03, t1: 0.97, n: 2, h: 5 * k, band: 'trim' }, { k: 'ridge', s: 0.5, w: 0.14, h: 8 * k }];
  }
}

/** Holes in the face of a blank helmet that count as eyes. */
export const eyeMarks = (r: Recipe) => (cfg(r, 'helm').marks ?? []).filter((m) => m.hole && m.y > 0.3 && m.y < 0.72 && Math.abs(m.x - 0.5) < 0.2);
/** The window around those eyes, so the visor behind them is the right size. */
function ownEyes(r: Recipe, spec: PatchSpec): [number, number, number, number] {
  const F = flatten(spec); let a = 1, b = 0, lo = 1, hi = 0;
  for (const m of eyeMarks(r)) {
    const an = rad(m.rot), cs = Math.cos(an), sn = Math.sin(an), pts = m.k === 'poly' ? outline(m).map(([x, y]) => [x * m.w, y * m.w]) : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [(x * m.w) / 2, (y * m.h) / 2]);
    for (const [x, y] of pts) { const u = m.x + x * cs - y * sn, v = m.y + ((x * sn + y * cs) * F.W) / F.H; for (const q of m.twin ? [u, 1 - u] : [u]) { const [s, t] = F.inv(q, v); a = Math.min(a, s); b = Math.max(b, s); lo = Math.min(lo, t); hi = Math.max(hi, t); } }
  }
  return [Math.max(0.24, a), Math.min(0.76, b), Math.max(0.3, lo), Math.min(0.84, hi)];
}
function helmSpec(c: Ctx): { spec: PatchSpec; eyes: [number, number, number, number] | null } {
  const { rig, st, k } = c, hh = rig.headH, seg = rig.seg.helm;
  const front = (s: number) => Math.exp(-(((s - 0.5) / 0.13) ** 2));
  const drop = { vanguard: 4, paladin: 16, lamellar: 0, exo: 0, chitin: 22, plain: 6 }[st];
  const open = st === 'lamellar';
  const surf = tube({ ...c, chev: { vanguard: 0.5, paladin: 0.35, lamellar: 0, exo: 0, chitin: 1.25, plain: 0 }[st] * (0.5 + 0.5 * c.r.point) * 3 }, {
    seg, y0: -0.2 * hh, y1: seg.y1, mid: 0, span: 360, low: (s) => -drop * front(s) + (open ? 0 : 10 * Math.exp(-(((Math.abs(s - 0.5) - 0.25) / 0.09) ** 2))),
  });
  const jaw = { vanguard: 13, paladin: 26, lamellar: 0, exo: 12, chitin: 20, plain: 9 }[st] * (0.6 + c.bulk);
  const off = (s: number, t: number) => c.r.pad + 5 + c.room + c.bulk * 5 + jaw * front(s) * (1 - smooth((t - 0.16) / 0.36)) + (st === 'chitin' ? 26 * Math.exp(-(((s < 0.5 ? s : 1 - s) / 0.1) ** 2)) * smooth((t - 0.35) / 0.3) * (1 - smooth((t - 0.8) / 0.2)) : 0);
  const fin = c.r.crest === 'fin';
  let f: Feature[], eyes: [number, number, number, number] | null = [0.335, 0.665, 0.5, 0.645];
  if (st === 'plain') {
    eyes = [0.36, 0.64, 0.5, 0.63];
    f = cfg(c.r, 'helm').slit === false && eyeMarks(c.r).length ? [] : [hole(...eyes)];
  }
  else if (st === 'vanguard') f = [
    { k: 'rim', w: 7, h: 1.6 * k, zone: 'secondary', sides: 'b' }, pl(0.3, 0.7, 0.465, 0.68, 3 * k, 'secondary', 3), hole(...eyes),
    ...duo(0.2, 0.285, 0.36, 0.68, 5 * k, 'secondary', 4), ...duo(0.225, 0.262, 0.46, 0.58, 2, 'glow', 2), ...duo(0.33, 0.45, 0.12, 0.38, 2.6 * k, undefined, 4), pl(0.465, 0.535, 0.1, 0.42, 3.4 * k, 'secondary', 4),
    ...duo(0.36, 0.42, 0.18, 0.21, -1.5, 'trim', 0.8), ...duo(0.36, 0.42, 0.25, 0.28, -1.5, 'trim', 0.8), ...(fin ? [] : [pl(0.44, 0.56, 0.71, 0.93, 2.6 * k, undefined, 4)]), pl(-1, 0.16, 0.3, 0.62, 2.6 * k, undefined, 4), pl(0.84, 2, 0.3, 0.62, 2.6 * k, undefined, 4),
  ];
  else if (st === 'paladin') {
    eyes = [0.385, 0.615, 0.555, 0.605];
    f = [
      { k: 'ridge', s: 0.5, w: 0.13, h: (fin ? 0 : 9) * k }, { k: 'rim', w: 9, h: 2.4 * k, zone: 'trim', sides: 'b' }, pl(0.36, 0.64, 0.525, 0.635, 2.4 * k, 'trim', 2), hole(0.385, 0.488, 0.555, 0.605), hole(0.512, 0.615, 0.555, 0.605),
      ...[0.14, 0.21, 0.28, 0.35].flatMap((t) => [0.41, 0.43, 0.45].flatMap((s) => [hole(s, s + 0.009, t, t + 0.03), hole(1 - s - 0.009, 1 - s, t, t + 0.03)])),
      ...duo(0.23, 0.27, 0.42, 0.58, 4 * k, 'trim', 4), { k: 'flutes', s0: 0.03, s1: 0.33, t0: 0.66, t1: 0.95, n: 5, h: 1.8 * k }, { k: 'flutes', s0: 0.67, s1: 0.97, t0: 0.66, t1: 0.95, n: 5, h: 1.8 * k },
    ];
  } else if (st === 'lamellar') {
    eyes = null;
    f = [
      hole(0.375, 0.625, -1, 0.62), { k: 'lames', t0: 0.02, t1: 0.4, n: 4, h: 5 * k, band: 'secondary' }, pl(0.28, 0.72, 0.645, 0.7, 15, 'trim', 5), { k: 'flutes', s0: 0, s1: 1, t0: 0.72, t1: 0.96, n: 14, h: 2.2 * k }, pl(-1, 2, 0.43, 0.48, 1.6 * k, 'trim', 1.4),
      ...duo(0.3, 0.355, 0.1, 0.6, 2.4 * k, undefined, 3),
    ];
  } else if (st === 'exo') {
    eyes = [0.375, 0.625, 0.505, 0.625];
    f = [
      pl(0.35, 0.65, 0.47, 0.66, 6 * k, 'secondary', 5), hole(0.375, 0.478, 0.505, 0.625), hole(0.522, 0.625, 0.505, 0.625), pl(0.42, 0.58, 0.08, 0.4, 14 * k, 'secondary', 9), ...[0.15, 0.21, 0.27, 0.33].map((t) => hole(0.455, 0.545, t, t + 0.022)),
      ...duo(0.2, 0.3, 0.2, 0.68, 6 * k, undefined, 6), ...duo(0.235, 0.268, 0.42, 0.56, 3 * k, 'trim', 3), ...(fin ? [] : [pl(0.46, 0.54, 0.7, 0.95, 7 * k, 'secondary', 5)]), pl(-1, 0.14, 0.24, 0.66, 5 * k, undefined, 6), pl(0.86, 2, 0.24, 0.66, 5 * k, undefined, 6), { k: 'rim', w: 8, h: 1.6 * k, zone: 'secondary', sides: 'b' },
    ];
  } else {
    eyes = [0.35, 0.65, 0.5, 0.63];
    f = [
      { k: 'ridge', s: 0.5, w: 0.1, h: (fin ? 0 : 10) * k }, pl(0.335, 0.492, 0.475, 0.655, 2.4 * k, 'trim', 2), pl(0.508, 0.665, 0.475, 0.655, 2.4 * k, 'trim', 2), hole(0.35, 0.478, 0.5, 0.63), hole(0.522, 0.65, 0.5, 0.63),
      { k: 'lames', t0: 0.02, t1: 0.4, n: 4, h: 4.5 * k, band: 'secondary' }, ...[0.415, 0.44, 0.465].flatMap((s) => [hole(s, s + 0.008, 0.16, 0.3), hole(1 - s - 0.008, 1 - s, 0.16, 0.3)]),
    ];
  }
  return { spec: { surf, off, thick: c.r.wall, closed: true, pole: true, features: f }, eyes };
}

/** A point `h` mm above the outer wall, with its normal. */
function skinPoint(p: PatchSpec, s: number, t: number, h = 0): { p: V3; n: V3 } {
  const e = 2e-3, n = norm(cross(sub(p.surf(s + e, t), p.surf(s - e, t)), sub(p.surf(s, t + e), p.surf(s, t - e))));
  return { p: add(p.surf(s, t), mul(n, p.off(s, t) + p.thick + h)), n };
}

function crest(c: Ctx, sp: number): Solid {
  const { spec } = helmSpec(c), kind = c.r.crest, z: Zone = 'trim';
  if (kind === 'fin') {
    const path: [number, number][] = [];
    for (let i = 0; i <= 14; i++) path.push([0.5, lerp(0.72, 0.975, i / 14)]);
    for (let i = 0; i <= 18; i++) path.push([0, lerp(0.975, 0.42, i / 18)]);
    const rings = path.map(([s, t], i) => {
      const { p, n } = skinPoint(spec, s, t, -0.4), u = i / (path.length - 1);
      const h = 4 + 62 * (0.5 + c.bulk) * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.8), w = lerp(5, 9, Math.sin(Math.PI * u));
      const q = add(p, add(mul(n, h), [0, 0, -h * 0.35 * u]));
      return [[-w, ...p.slice(1)], [w, ...p.slice(1)], [w * 0.75, ...lerp3(p, q, 0.5)], [w * 0.22, ...q.slice(1)], [-w * 0.22, ...q.slice(1)], [-w * 0.75, ...lerp3(p, q, 0.5)]] as V3[];
    });
    return loft(rings, z);
  }
  if (kind === 'halo') {
    const at = (u: number) => { const a = 2 * Math.abs(u - 0.5), t = lerp(0.97, 0.3, a); return skinPoint(spec, u < 0.5 ? 0.25 : 0.75, t, 0).p; };
    const top = at(0.5)[1];
    const P = (u: number): V3 => { const p = at(u), m = Math.abs(u - 0.5) < 0.02; return [m ? 0 : p[0], m ? top + 1 : p[1], -6]; };
    const n2 = (u: number): V3 => norm([P(u)[0], (P(u)[1] - c.rig.headH * 0.45) * 0.9, 0]);
    const patch: PatchSpec = {
      surf: (s, t) => { const u = s, ray = 1 + 0.5 * tri((s * 13) % 1); return add(P(u), mul(n2(u), t * (34 + 22 * c.bulk) * (0.35 + 0.65 * Math.sin(Math.PI * s)) * lerp(1, ray, t))); },
      off: () => 0, thick: 5, base: z, features: [{ k: 'flutes', s0: 0, s1: 1, t0: 0.15, t1: 1, n: 13, h: 2 }, { k: 'rim', w: 4, h: 1.5, zone: 'primary', sides: 'b' }],
    };
    return buildPatch(patch, sp);
  }
  const make = (side: 1 | -1) => {
    const horn = kind === 'horns', a = skinPoint(spec, 0.5 + side * (horn ? 0.13 : 0.215), horn ? 0.8 : 0.66, -1.2);
    const L = (horn ? 150 : 185) * (0.7 + 0.6 * c.bulk), N = 22, rings: V3[][] = [];
    let p = a.p, dir = a.n;
    const bend: V3 = horn ? [side * 0.02, 1, 0.18] : [side * 0.12, 0.85, -0.62];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      dir = norm(add(mul(dir, 1), mul(bend, 0.16)));
      const e1 = norm(cross(dir, [0, 0, 1])), e2 = norm(cross(dir, e1));
      const r1 = horn ? lerp(19, 1.6, Math.pow(u, 0.85)) : lerp(3.4, 1.8, u), r2 = horn ? r1 * 1.05 : lerp(24, 3, Math.pow(u, 1.3));
      const m = 14, ring: V3[] = [];
      for (let j = 0; j < m; j++) { const t = (j / m) * Math.PI * 2; ring.push(add(p, add(mul(e1, r1 * Math.cos(t)), mul(e2, r2 * Math.sin(t))))); }
      rings.push(ring);
      p = add(p, mul(dir, L / N));
    }
    return loft(rings, z);
  };
  return merge([make(1), make(-1)]);
}
const lerp3 = (a: V3, b: V3, t: number): [number, number] => [lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** The pattern a piece is drawn on. Its scale does not change when only the outline is pulled. */
export function flatFor(rig: Rig, r: Recipe, id: PartId): Flat {
  const c = cfg(r, id), p = plateFor(rig, r, id);
  return flatten(p, c.top || c.low ? plateFor(rig, { ...r, parts: { ...r.parts, [id]: { ...c, top: undefined, low: undefined } } }, id) : p);
}
/** Which way a spot on a plate faces, in the frame of its bone. */
export function plateNormal(rig: Rig, r: Recipe, id: PartId, s: number, t: number): V3 { const p = plateFor(rig, r, id).surf, e = 1e-3; return norm(cross(sub(p(s + e, t), p(s - e, t)), sub(p(s, t + e), p(s, t - e)))); }
/** Plate definition for every piece except the crest, with whatever was drawn on it. */
export function specFor(rig: Rig, r: Recipe, id: PartId): PatchSpec {
  const p = plateFor(rig, r, id), l = cfg(r, id).marks;
  if (!l?.length || id === 'visor') return p;
  const F = flatFor(rig, r, id), { W, H } = F;
  return { ...p, features: [...p.features, ...l.map((m): Feature => {
    const q = reach(m), one = (x: number) => F.near(x, m.y, q + 3 / W, (q * W + 3) / H), D = distance(m, W, H);
    return { k: 'mark', d: (s, t) => D(...F.at(s, t)), up: m.up, bevel: m.bevel, zone: m.zone >= 0 && !m.hole ? ZONES[m.zone] : undefined, hole: m.hole, dome: m.dome, box: m.twin ? [...one(m.x), ...one(1 - m.x)] : one(m.x), corners: corners(m, W, H).map(([u, v]) => F.inv(u, v)) };
  })] };
}
function plateFor(rig: Rig, r: Recipe, id: PartId): PatchSpec {
  const c = ctxFor(rig, r, id), { seg, joint: j, torsoLen: L } = rig, pad = r.pad + c.room, wall = r.wall, B = c.bulk;
  const out = (surf: PatchSpec['surf'], off: PatchSpec['off'], f: (W: number, H: number) => Feature[]): PatchSpec => {
    const { W, H } = patchSize(surf);
    return { surf, off, thick: wall, features: f(W, H) };
  };
  const pk = (s: number, m = 1) => c.peak * m * Math.pow(tri(s), 1.2);
  switch (id) {
    case 'helm': return helmSpec(c).spec;
    case 'visor': {
      const h = ctxFor(rig, r, 'helm'), { spec, eyes } = helmSpec(h), e = h.st === 'plain' && cfg(r, 'helm').slit === false && eyeMarks(r).length ? ownEyes(r, spec) : (eyes ?? [0.36, 0.64, 0.4, 0.6]), ms = 0.016, mt = 0.03;
      const s = (x: number) => lerp(e[0] - ms, e[1] + ms, x), t = (x: number) => lerp(e[2] - mt, e[3] + mt, x);
      return { surf: (x, y) => spec.surf(s(x), t(y)), off: (x, y) => spec.off(s(x), t(y)) - 3, thick: 2, base: 'glow', features: [] };
    }
    case 'gorget': {
      const surf = tube(c, { seg: seg.torso, y0: 0.978 * L, y1: 1.1 * L, mid: 0, span: 322, low: (s) => -4 - pk(s, 1) - 14 * Math.exp(-(((s - 0.5) / 0.16) ** 2)), top: (s) => 4 - 8 * tri(s) });
      return out(surf, (_, t) => Math.max(5, pad * 0.6) + 5 * t * t + B * 3, (W, H) => [...(c.st === 'plain' ? [] : [{ k: 'rim', w: 5, h: 1.6 * c.k, zone: c.st === 'exo' ? 'secondary' : 'trim', sides: 'bt' } as Feature]), ...(c.st === 'lamellar' || c.st === 'chitin' ? [{ k: 'lames', t0: 0.1, t1: 0.88, n: 2, h: 3 * c.k } as Feature] : []), ...(c.st === 'vanguard' ? duo(0.16, 0.42, 0.24, 0.72, 2 * c.k, undefined, 3) : []), ...slots(W, H, [0.5], 27)]);
    }
    case 'chest': {
      const surf = tube(c, {
        seg: seg.torso, y0: 0.545 * L, y1: 0.945 * L, mid: 0, span: (t) => lerp(158, 134, smooth((t - 0.4) / 0.6)), low: (s) => -pk(s) - 4,
        top: (s) => { const q = Math.abs(2 * s - 1); return -0.07 * L * (1 - smooth(q / 0.46)) - 0.035 * L * smooth((q - 0.8) / 0.2); },
      });
      return out(surf, (s, t) => pad + 7 * (1 - smooth(t / 0.3)) + B * 16 * bump(s, t), (W, H) => [...torso(c, true), ...slots(W, H, [0.16], 42)]);
    }
    case 'back': {
      const surf = tube(c, {
        seg: seg.torso, y0: 0.5 * L, y1: 0.95 * L, mid: 180, span: (t) => lerp(158, 134, smooth((t - 0.45) / 0.55)), low: (s) => -pk(s, 0.7),
        top: (s) => { const q = Math.abs(2 * s - 1); return -0.02 * L * (1 - smooth(q / 0.5)) - 0.035 * L * smooth((q - 0.8) / 0.2); },
      });
      return out(surf, (s, t) => pad + B * 14 * bump(s, t), (W, H) => [...torso(c, false), ...slots(W, H, [0.24], 42)]);
    }
    case 'abdomen': {
      const surf = tube(c, { seg: seg.torso, y0: 0.3 * L, y1: 0.585 * L, mid: 0, span: (t) => lerp(168, 150, t), low: (s) => 4 - pk(s, 0.6) });
      return out(surf, () => pad * 0.75, (W, H) => [...(c.st === 'plain' ? [] : c.st === 'exo' || c.st === 'vanguard' ? [{ k: 'lames', t0: 0.03, t1: 0.7, n: 3, h: 3.2 * c.k, band: 'secondary' } as Feature, pl(0.42, 0.58, 0.05, 0.66, 2 * c.k, 'secondary', 3)] : [{ k: 'lames', t0: 0.02, t1: 0.74, n: 4, h: 4 * c.k, band: c.st === 'lamellar' ? 'secondary' : 'trim' } as Feature]), ...slots(W, H, [0.4], 42)]);
    }
    case 'belt': {
      const surf = tube({ ...c, chev: 0 }, { seg: seg.torso, y0: 0.14 * L, y1: 0.255 * L, mid: 0, span: 316, low: (s) => -pk(s, 0.7) * Math.exp(-(((s - 0.5) / 0.12) ** 2)) });
      return out(surf, () => pad * 0.9 + 3, (W, H) => [...band(c), ...slots(W, H, [0.5], 42)]);
    }
    case 'pauldron': {
      const R = rig.deltoidR + pad * 0.85, g = 1 + 0.16 * B;
      const surf = dome(c, { c: [-6, 7, 0], dir: [1, 0, 0], rx: R * 1.1 * g, ry: R * 1.08 * g, rs: R * 1.16 * g, up: 96, down: 0, drop: 0.34 * j.upperArm, side: 82 });
      return out(surf, (s, t) => 2 + (9 + c.peak * 0.45 * tri(s)) * (1 - smooth(t / 0.45)) + 9 * B * (1 - t), () => cap(c, true));
    }
    case 'upperarm': {
      const surf = tube(c, { seg: seg.arm, y0: -0.84 * j.upperArm, y1: -0.36 * j.upperArm, mid: 96, span: 226, low: (s) => 34 * crook(s, 0.1) - pk(s, 0.5), top: (s) => pk(s, 0.4) });
      return out(surf, (s, t) => pad * 0.75 + B * 6 * bump(s, t), (W, H) => [...limb(c, false), ...slots(W, H, [0.5])]);
    }
    case 'elbow': {
      const R = rig.elbowR + pad * 0.8, g = 1 + 0.2 * B;
      const surf = dome(c, { c: [0, 0, 0], dir: [0, 0, -1], rx: R * 1.22 * g, ry: R * 1.15 * g, rs: R * 1.12, up: 52, down: 52, drop: 0, side: 72 });
      return out(surf, (s, t) => 1 + c.peak * 0.3 * tri(s) * tri(t), (W, H) => [...cap(c, false), ...slots(W, H, [0.5])]);
    }
    case 'forearm': {
      const surf = tube(c, { seg: seg.fore, y0: -0.93 * j.foreArm, y1: -0.16 * j.foreArm, mid: 90, span: 288, top: (s) => pk(s, 0.7) - 40 * crook(s, 0.19), low: (s) => -pk(s, 0.35) });
      return out(surf, (s, t) => pad * 0.75 + (3 + 8 * B) * smooth((t - 0.5) / 0.5) * (1 - 0.7 * crook(s, 0.19)) + 3 * smooth((0.2 - t) / 0.2) + B * 5 * bump(s, t), (W, H) => [...limb(c, true), ...slots(W, H, [0.2, 0.78])]);
    }
    case 'hand': {
      const hl = rig.body.m.height * 0.104, surf = tube(c, { seg: seg.hand, y0: -0.6 * hl, y1: -0.02 * hl, mid: 90, span: 168, low: (s) => -pk(s, 0.4) });
      return out(surf, (_, t) => 5 + 3 * t, () => [...cap(c, false)]);
    }
    case 'tasset': {
      const surf = tube(c, { seg: seg.thigh, y0: -0.44 * j.thigh, y1: 14, mid: 50, span: (t) => lerp(84, 96, t), low: (s) => -pk(s, 1.3), top: (s) => 10 * (s - 0.5) });
      return out(surf, (_, t) => pad + 15 + (6 + 12 * B) * (1 - t), (W, H) => [...cap(c, true), { k: 'hole', s0: 0.2, s1: 0.2 + 27 / W, t0: 1 - 15 / H, t1: 1 - 9.5 / H }, { k: 'hole', s0: 0.8 - 27 / W, s1: 0.8, t0: 1 - 15 / H, t1: 1 - 9.5 / H }]);
    }
    case 'thigh': {
      const surf = tube(c, { seg: seg.thigh, y0: -0.86 * j.thigh, y1: -0.31 * j.thigh, mid: 22, span: 238, low: (s) => 6 - pk(s, 0.3), top: (s) => pk(s, 0.5) + 14 * (s - 0.5) });
      return out(surf, (s, t) => pad * 0.85 + B * 9 * bump(s, t), (W, H) => [...limb(c, true), ...slots(W, H, [0.24, 0.74])]);
    }
    case 'knee': {
      const R = rig.kneeR + pad * 0.85, g = 1 + 0.12 * B;
      const surf = dome(c, { c: [0, 2, 0], dir: [0, 0, 1], rx: R * 1.2 * g, ry: R * 1.12 * g, rs: R * 1.12, up: 58, down: 58, drop: 0, side: 76 });
      return out(surf, (s, t) => 1 + c.peak * 0.32 * tri(s) * tri(t), (W, H) => [...cap(c, true), ...slots(W, H, [0.5], 42)]);
    }
    case 'shin': {
      const surf = tube(c, { seg: seg.shin, y0: -0.93 * j.shin, y1: -0.15 * j.shin, mid: 0, span: 288, top: (s) => pk(s, 1), low: (s) => 10 * tri(s) });
      return out(surf, (s, t) => pad * 0.75 + (3 + 5 * B) * smooth((t - 0.6) / 0.4) + 9 * smooth((0.28 - t) / 0.28) + B * 7 * bump(s, t), (W, H) => [...limb(c, true), ...slots(W, H, [0.2, 0.76])]);
    }
    case 'boot': {
      const F = rig.body.m.foot, open = tube({ ...c, chev: c.chev * 0.6 }, { seg: seg.foot, y0: -0.735 * F, y1: -0.02 * F, mid: 0, span: (t) => lerp(214, 196, t), top: (s) => 26 * (1 - tri(s)) });
      // The foot ends in a small blunt ring. The rows bunch up towards it and then close it like a toe cap.
      const surf: typeof open = (s, t) => {
        if (t >= 0.16) return open(s, t);
        if (t >= 0.04) return open(s, 0.16 * (1 - Math.cos(((t - 0.04) / 0.12) * (Math.PI / 2))));
        const f = 0.06 + 0.94 * (t / 0.04), p = open(s, 0), l = open(0, 0), r = open(1, 0); return [lerp((l[0] + r[0]) / 2, p[0], f), p[1] - 2 * (1 - f), lerp((l[2] + r[2]) / 2, p[2], f)];
      };
      return out(surf, (_, t) => 5 + 4 * smooth((t - 0.7) / 0.3), () => (c.st === 'plain' ? [] : [{ k: 'lames', t0: 0.34, t1: 0.96, n: c.st === 'exo' ? 2 : 4, h: 3 * c.k, band: c.st === 'paladin' || c.st === 'chitin' ? 'trim' : 'secondary' }, pl(-1, 2, 0.1, 0.3, 2 * c.k, c.st === 'exo' ? 'secondary' : undefined, 3)]));
    }
    default: throw new Error(`No plate for ${id}`);
  }
}

export interface Built { key: string; id: PartId; side: Side; bone: string; solid: Solid }

const reports = new WeakMap<Solid, FitReport>();
export const reportOf = (s: Solid) => reports.get(s);
/** An original surface as a file reference that already sits where the screen shows it. */
function onBody(rig: Rig, r: Recipe, id: PartId, f: FileRef): { f: FileRef; raw: Raw } | null {
  const s = skinOf(f); if (!s || !f.from) return null; const w = worn(rig, r, s), b = bounds(plainPlate(rig, r, id).pos), pos = [0, 1, 2].map((k) => w.mid[k] - (b.lo[k] + b.hi[k]) / 2 + f.from!.pos[k]) as FileRef['pos'];
  return { raw: w.raw, f: { ...f, rot: f.from.rot, unit: 1, size: f.from.size, pos, flip: false, from: { ...f.from, body: bodyKey(rig) } } };
}
/** The recipe with every such surface as an ordinary file, for work that happens elsewhere and does not know the originals. */
export function drawn(rig: Rig, r: Recipe): Recipe {
  const parts = { ...r.parts }; for (const p of PART_IDS) for (const k of ['file', 'fileR'] as const) { const f = parts[p]?.[k]; if (!f || !unmade(f)) continue; const q = onBody(rig, r, p, f); if (!q) continue; const id = `${f.id.slice(0, 20)}${bodyKey(rig).replace(/[^0-9a-f]/g, '0').padStart(12, '0').slice(-12)}`; if (!getRaw(id)) addRaw({ ...q.raw, id }); parts[p] = { ...parts[p]!, [k]: { ...q.f, id, from: { ...q.f.from!, look: undefined } } }; }
  return { ...r, parts };
}
/** A brought-along file bent to the body, or null when this device does not have it. */
function fromFile(rig: Rig, r: Recipe, id: PartId, right: boolean, spacing = 5): Solid | null {
  const c = cfg(r, id), f0 = right ? c.fileR : c.file, own = f0 && unmade(f0) ? onBody(rig, r, id, f0) : null, f = own?.f ?? f0, all = own?.raw ?? (f && getRaw(f.id)), raw = all && (spacing > 6 ? viewOf(all) : all);
  if (!f || !raw) return null;
  const { solid, report } = fitFile(rig, r, id, f, raw, plainPlate(rig, r, id), { w: c.w ?? 1, d: c.d ?? 1, l: c.l ?? 1, room: c.room ?? 0 });
  reports.set(solid, report); return solid;
}
/** The plate Suitwright would make here: the yardstick a file is laid against. */
export function plainPlate(rig: Rig, r: Recipe, id: PartId): Solid {
  const q: Recipe = { ...r, style: 'plain', crest: r.crest === 'none' ? 'fin' : r.crest, bulk: 0.2, point: 0, parts: {} };
  return id === 'crest' ? crest(ctxFor(rig, q, 'helm'), 18) : buildPatch(plateFor(rig, q, id), 18);
}
export function buildPart(rig: Rig, r: Recipe, id: PartId, spacing: number, right = false): Solid {
  const own = fromFile(rig, r, id, right, spacing) ?? (right ? fromFile(rig, r, id, false, spacing) : null);
  if (own) return own;
  return id === 'crest' ? crest(ctxFor(rig, r, 'helm'), spacing) : buildPatch(specFor(rig, r, id), spacing);
}

export function activeParts(r: Recipe): PartId[] {
  const openFace = (cfg(r, 'helm').style ?? r.style) === 'lamellar';
  return PART_IDS.filter((p) => (isOn(r, p) || (p === 'crest' && !!cfg(r, p).file && cfg(r, p).on)) && !(p === 'visor' && (openFace || !isOn(r, 'helm'))));
}

const made = new WeakMap<Body, Map<string, Built[]>>();
/** All plates of a suit. A plate that did not change since last time is not built again. */
export function buildSuit(body: Body, r: Recipe, spacing = 8, only?: PartId[]): Built[] {
  const rig = rigFor(body), out: Built[] = [], bare = (p: PartId) => ({ ...cfg(r, p), tint: 0 }), all = [spacing, r.style, r.bulk, r.relief, r.point, r.wall, r.pad, r.crest];
  let keep = made.get(body); if (!keep) made.set(body, (keep = new Map()));
  for (const id of only ?? activeParts(r)) {
    const d = PARTS[id], c = cfg(r, id), key = c.file && !getRaw(c.file.id) ? '' : JSON.stringify([id, all, bare(id), d.group === 'Head' ? bare('helm') : 0, c.fileR ? !!getRaw(c.fileR.id) : 0]), old = key && keep.get(key);
    if (old) { keep.delete(key); keep.set(key, old); out.push(...old); continue; }
    const solid = buildPart(rig, r, id, spacing), other = d.lr && c.fileR ? buildPart(rig, r, id, spacing, true) : solid;
    const l: Built[] = !d.lr ? [{ key: id, id, side: 'C', bone: d.bone, solid }] : [{ key: id + 'L', id, side: 'L', bone: d.bone + 'L', solid }, { key: id + 'R', id, side: 'R', bone: d.bone + 'R', solid: mirror(other) }];
    if (c.one && !c.fileR && d.lr) l.splice(c.one === 'L' ? 1 : 0, 1);
    if (key) { if (c.file) for (const k of [...keep.keys()]) if (k.startsWith(`["${id}",[${spacing},`)) keep.delete(k); keep.set(key, l); if (keep.size > 90) keep.delete(keep.keys().next().value!); }
    out.push(...l);
  }
  return out;
}

export { dot };
