import { POSES, planted, type Rig, type Segment, solvePose } from './body';
import { prepare, type Raw } from './import';
import { PARTS } from './parts';
import type { PartId, Recipe } from './recipe';
import { NEAR, padOf, TUBE } from './wear';

/**
 * A whole character in one file: sort its surface into pieces by its skeleton, and turn each piece, which is usually an
 * open skin without thickness, into the kind of solid that `wear.ts` can carve to a body.
 */
export type V3 = [number, number, number];
export const ROLES = ['head', 'neck', 'torso', 'clav', 'upper', 'fore', 'hand', 'thigh', 'shin', 'foot'] as const;
export type Role = (typeof ROLES)[number];
export interface Joint { name: string; up: number; pos: V3 }
/** Points of a limb, from the trunk outward: shoulder, elbow, wrist, fingers or hip, knee, ankle, toes. */
export type Chain = [V3, V3, V3, V3];
export interface Frame { hip: V3; neck: V3; head: V3; arm: { L: Chain; R: Chain }; leg: { L: Chain; R: Chain } }

const words = (n: string) => n.replace(/[^\p{L}\d]+/gu, ' ').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2').replace(/(\d)(\p{L})/gu, '$1 $2').toLowerCase().split(' ').filter(Boolean);
/** What a bone is, going by its name. Modelling programs and studios all have their own habits. */
export function boneRole(name: string): { role?: Role; side?: 'L' | 'R' } {
  const t = words(name), has = (...l: string[]) => l.some((w) => t.includes(w)), side = has('l', 'left', 'lf', 'lft', 'lt') ? 'L' as const : has('r', 'right', 'rt', 'rgt') ? 'R' as const : undefined;
  if (has('ik', 'pole', 'target', 'ctrl', 'control', 'camera', 'weapon', 'gun', 'sword', 'prop', 'attach')) return { side };
  const up = t.some((w) => /upper|^up$|^upr$/.test(w)), low = t.some((w) => /lower|^low$|^fore$|^lwr$/.test(w)), helper = t.some((w) => /roll|twist/.test(w)) && !up && !low; // a helper bone without a clear name follows its parent
  const role: Role | undefined = has('hand', 'finger', 'thumb', 'pinky', 'palm', 'wrist', 'metacarpal', 'knuckle') || (side && has('index')) ? 'hand' : has('foot', 'ankle', 'toe', 'toes', 'heel', 'ball') ? 'foot'
    : has('forearm', 'lowerarm', 'elbow', 'ulna', 'radius') || (has('arm') && low) ? 'fore' : has('calf', 'shin', 'knee', 'tibia', 'lowerleg') || (has('leg') && low) ? 'shin'
    : has('upperarm', 'uparm', 'bicep', 'humerus') || (has('arm') && !helper && !has('clavicle', 'end', 'cuff')) ? 'upper' : has('thigh', 'femur', 'upperleg', 'upleg') || (has('leg') && up) || (side && has('hip')) ? 'thigh' : has('leg') && !helper ? 'shin'
    : has('clavicle', 'clav', 'collar', 'collarbone', 'scapula') || (side && has('shoulder')) ? 'clav' : has('head', 'skull', 'jaw', 'face', 'eye', 'brow', 'eyelid') ? 'head' : has('neck') ? 'neck'
    : has('spine', 'chest', 'torso', 'rib', 'ribs', 'back', 'abdomen', 'belly', 'stomach', 'waist', 'pelvis', 'hips', 'hip', 'breast', 'root', 'cog') ? 'torso' : undefined;
  return { role, side };
}
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a: V3) => Math.hypot(...a), mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k], cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: V3) => mul(a, 1 / (len(a) || 1)), clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Role of every bone and where the joints are, or null when this is not the skeleton of a figure on two legs. */
export function readRig(J: Joint[]): { role: Role[]; side: ('L' | 'R' | '')[]; frame: Frame } | null {
  const found = J.map((j) => boneRole(j.name)), kids: number[][] = J.map(() => []); J.forEach((j, i) => { if (j.up >= 0) kids[j.up].push(i); });
  const below = (i: number, ok: (r?: Role) => boolean): boolean => kids[i].some((k) => ok(found[k].role) || below(k, ok));
  for (const s of ['L', 'R'] as const) { // "leg, knee, foot" and "shoulder, elbow, wrist" name the bone after the joint above it
    const any = (r: Role) => found.some((f) => f.role === r && f.side === s);
    if (!any('thigh')) { const i = found.findIndex((f, k) => f.role === 'shin' && f.side === s && below(k, (r) => r === 'shin')); if (i >= 0) found[i].role = 'thigh'; }
    if (!any('upper')) { const l = found.map((_, k) => k).filter((k) => found[k].role === 'clav' && found[k].side === s && below(k, (r) => r === 'fore')); if (l.length) found[l[l.length - 1]].role = 'upper'; }
  }
  const role: Role[] = [], side: ('L' | 'R' | '')[] = [], look = (i: number): void => { if (role[i]) return; const f = found[i], p = J[i].up; if (f.role) { role[i] = f.role; side[i] = ['head', 'neck', 'torso'].includes(f.role) ? '' : (f.side ?? (p >= 0 ? (look(p), side[p]) : '')); } else if (p >= 0) { look(p); role[i] = role[p]; side[i] = side[p]; } else { role[i] = 'torso'; side[i] = ''; } };
  J.forEach((_, i) => look(i));
  // The first bone of its kind on the way down marks the joint.
  const depth = J.map((_, i) => { let d = 0; for (let k = J[i].up; k >= 0; k = J[k].up) d++; return d; }), first = (r: Role, s?: 'L' | 'R') => { let b = -1; for (let i = 0; i < J.length; i++) if (found[i].role === r && (!s || found[i].side === s) && (b < 0 || depth[i] < depth[b])) b = i; return b < 0 ? null : J[b].pos; };
  const end = (r: Role, s: 'L' | 'R', from: V3) => { let far = from; for (let i = 0; i < J.length; i++) if (role[i] === r && side[i] === s && len(sub(J[i].pos, from)) > len(sub(far, from))) far = J[i].pos; return far; };
  const limb = (a: Role, b: Role, c: Role, s: 'L' | 'R'): Chain | null => { const p = first(a, s), q = first(b, s), r = first(c, s); if (!p || !q || !r) return null; const e = end(c, s, r); return [p, q, r, len(sub(e, r)) < len(sub(r, q)) * 0.15 ? add(r, mul(sub(r, q), 0.35)) : e]; };
  const aL = limb('upper', 'fore', 'hand', 'L'), aR = limb('upper', 'fore', 'hand', 'R'), lL = limb('thigh', 'shin', 'foot', 'L'), lR = limb('thigh', 'shin', 'foot', 'R'); if (!aL || !aR || !lL || !lR) return null;
  const mid = (a: V3, b: V3) => mul(add(a, b), 0.5), hip = mid(lL[0], lR[0]), sh = mid(aL[0], aR[0]), neck = first('neck') ?? add(sh, mul(sub(sh, hip), 0.08)), head = first('head') ?? add(neck, mul(sub(sh, hip), 0.15));
  return { role, side, frame: { hip, neck, head, arm: { L: aL, R: aR }, leg: { L: lL, R: lR } } };
}
/** Turns the figure to face forward with its feet down, in millimetres of somebody of ordinary height. */
export function upright(f: Frame): { m: [V3, V3, V3]; k: number; o: V3 } {
  const main = (v: V3): V3 => { const i = [0, 1, 2].reduce((a, b) => (Math.abs(v[b]) > Math.abs(v[a]) ? b : a)); return [0, 1, 2].map((k) => (k === i ? Math.sign(v[i]) : 0)) as V3; };
  const y = main(sub(f.neck, f.hip)), wide = add(sub(f.arm.L[0], f.arm.R[0]), sub(f.leg.L[0], f.leg.R[0])); let x = unit(sub(wide, mul(y, dot(wide, y)))); const snap = main(x); if (dot(x, snap) > 0.985) x = snap;
  const ankle = mul(add(f.leg.L[2], f.leg.R[2]), 0.5);
  return { m: [x, y, cross(x, y)], k: 1400 / Math.max(1e-9, dot(sub(f.neck, ankle), y)), o: f.hip };
}
export const turned = (t: ReturnType<typeof upright>, p: V3): V3 => { const d = sub(p, t.o); return [dot(d, t.m[0]) * t.k, dot(d, t.m[1]) * t.k, dot(d, t.m[2]) * t.k]; };
export const turnFrame = (t: ReturnType<typeof upright>, f: Frame): Frame => { const g = (p: V3) => turned(t, p), c = (l: Chain) => l.map(g) as Chain; return { hip: g(f.hip), neck: g(f.neck), head: g(f.head), arm: { L: c(f.arm.L), R: c(f.arm.R) }, leg: { L: c(f.leg.L), R: c(f.leg.R) } }; };
/** Joints of a figure without a skeleton that stands straight with its arms out or hanging, from its outline alone. */
export function guessFrame(p: Float32Array): Frame {
  let lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], p[i]); hi[k] = Math.max(hi[k], p[i]); }
  const H = hi[1] - lo[1], cx = (lo[0] + hi[0]) / 2, at = (y: number) => lo[1] + y * H, far = { L: [0, 0, 0] as V3, R: [0, 0, 0] as V3 }; let nl = 0, nr = 0, zc = 0, nz = 0;
  for (let i = 0; i < p.length; i += 3) { if (p[i] > hi[0] - 0.03 * H) { far.L = add(far.L, [p[i], p[i + 1], p[i + 2]]); nl++; } if (p[i] < lo[0] + 0.03 * H) { far.R = add(far.R, [p[i], p[i + 1], p[i + 2]]); nr++; } if (Math.abs(p[i] - cx) < 0.08 * H && p[i + 1] > at(0.55) && p[i + 1] < at(0.8)) { zc += p[i + 2]; nz++; } }
  const z = nz ? zc / nz : (lo[2] + hi[2]) / 2, arm = (s: 'L' | 'R', q: number): Chain => { const tip = mul(far[s], 1 / Math.max(1, s === 'L' ? nl : nr)), a: V3 = [cx + q * 0.105 * H, at(0.815), z], d = sub(tip, a); return [a, add(a, mul(d, 0.42)), add(a, mul(d, 0.76)), tip]; }, leg = (q: number): Chain => [[cx + q * 0.052 * H, at(0.52), z], [cx + q * 0.06 * H, at(0.285), z], [cx + q * 0.066 * H, at(0.045), z - 0.01 * H], [cx + q * 0.07 * H, at(0.01), z + 0.1 * H]];
  return { hip: [cx, at(0.52), z], neck: [cx, at(0.845), z], head: [cx, at(0.875), z], arm: { L: arm('L', 1), R: arm('R', -1) }, leg: { L: leg(1), R: leg(-1) } };
}
/** Moves guessed joints to the middle of the limb that is really there, slice by slice. */
export function refineFrame(p: Float32Array, f0: Frame): Frame {
  let f = f0; const n = p.length / 9, step = Math.max(1, Math.floor(n / 60000)), mids: V3[] = []; for (let i = 0; i < n; i += step) mids.push([(p[i * 9] + p[i * 9 + 3] + p[i * 9 + 6]) / 3, (p[i * 9 + 1] + p[i * 9 + 4] + p[i * 9 + 7]) / 3, (p[i * 9 + 2] + p[i * 9 + 5] + p[i * 9 + 8]) / 3]);
  const q = (l: number[], t: number) => l[Math.floor(clamp(t, 0, 0.999) * l.length)], middle = (l: V3[]): V3 | null => (l.length < 24 ? null : [0, 1, 2].map((k) => { const s = l.map((v) => v[k]).sort((a, b) => a - b); return (q(s, 0.08) + q(s, 0.92)) / 2; }) as V3);
  for (let turn = 0; turn < 4; turn++) {
    const by = new Map<number, V3[]>(); for (const m of mids) { const c = roleAt(f, m), l = by.get(c); if (l) l.push(m); else by.set(c, [m]); }
    const of = (s: 'L' | 'R', ...r: Role[]) => r.flatMap((x) => by.get(ROLES.indexOf(x) * 2 + (s === 'R' ? 1 : 0)) ?? []), g: Frame = { ...f, arm: { ...f.arm }, leg: { ...f.leg } };
    for (const s of ['L', 'R'] as const) {
      const a = [...f.arm[s]] as Chain, P = of(s, 'upper', 'fore', 'hand'); { const u = unit(sub(a[3], a[0])), l = P.map((v) => dot(sub(v, a[0]), u)).sort((x, y) => x - y); if (l.length > 40) { const t = clamp(q(l, 0.995), len(sub(a[3], a[0])) * 0.9, len(sub(a[3], a[0])) * 1.3), m = middle(P.filter((v) => dot(sub(v, a[0]), u) > t * 0.9)); if (m) a[3] = add(m, mul(u, t - dot(sub(m, a[0]), u))); } }
      const d = sub(a[3], a[0]), D = dot(d, d), cut = (t: number, w: number) => middle(P.filter((v) => Math.abs(dot(sub(v, a[0]), d) / D - t) < w)), on = (m: V3 | null, t: number, was: V3): V3 => { if (!m) return was; const e = t - dot(sub(m, a[0]), d) / D; return add(m, mul(d, e)); }; // back to exactly this far down the arm
      const e = on(cut(0.42, 0.06), 0.42, a[1]), w = on(cut(0.76, 0.05), 0.76, a[2]), u = on(cut(0.24, 0.05), 0.24, add(a[0], mul(sub(a[1], a[0]), 0.57))), top = add(e, mul(sub(u, e), 0.42 / 0.18)), half = (x: V3, y: V3) => mul(add(x, y), 0.5); g.arm[s] = [half(a[0], [clamp(top[0], a[0][0] - 45, a[0][0] + 45), a[0][1], clamp(top[2], a[0][2] - 45, a[0][2] + 45)]), e, w, a[3]];
      const l = f.leg[s], K = of(s, 'thigh', 'shin', 'foot'), H = l[0][1] - l[2][1], at = (y: number, was: V3): V3 => { const m = middle(K.filter((v) => Math.abs(v[1] - y) < H * 0.035)); return m ? [m[0], y, m[2]] : was; }, hip = at(l[0][1] - H * 0.12, l[0]), knee = at(l[1][1], l[1]), ank = at(l[2][1] + H * 0.09, l[2]);
      g.leg[s] = [[clamp(hip[0] + (hip[0] - knee[0]) * 0.3, l[0][0] - 12, l[0][0] + 12), l[0][1], clamp(hip[2], l[0][2] - 8, l[0][2] + 8)], knee, [ank[0], l[2][1], ank[2]], [l[3][0] + ank[0] - l[2][0], l[3][1], Math.max(l[3][2], ank[2] + 60)]];
    }
    f = g;
  }
  return f;
}
const seg = (p: V3, a: V3, b: V3) => { const d = sub(b, a); return dot(sub(p, a), d) / Math.max(1e-9, dot(d, d)); }, toSeg = (p: V3, a: V3, b: V3) => len(sub(p, add(a, mul(sub(b, a), clamp(seg(p, a, b), 0, 1)))));
/** Role of a point by the bone it is closest to, for figures without a skeleton. */
export function roleAt(f: Frame, p: V3): number {
  let best = 1e9, r: Role = 'torso', s = 0; const arm = len(sub(f.arm.L[1], f.arm.L[0])), t = (q: Role, side: number, d: number) => { if (d < best) { best = d; r = q; s = side; } };
  t('head', 0, toSeg(p, add(f.head, [0, arm * 0.25, 0]), add(f.head, [0, arm, 0])) * 0.9); t('torso', 0, toSeg(p, f.hip, sub(f.neck, [0, arm * 0.3, 0])) * 0.62);
  t('neck', 0, toSeg(p, sub(f.neck, [0, arm * 0.12, 0]), add(f.head, [0, arm * 0.06, 0])) * 0.8);
  (['L', 'R'] as const).forEach((q, i) => { const a = f.arm[q], l = f.leg[q]; t('upper', i, toSeg(p, a[0], a[1])); t('fore', i, toSeg(p, a[1], a[2])); t('hand', i, toSeg(p, a[2], a[3])); t('thigh', i, toSeg(p, l[0], l[1])); t('shin', i, toSeg(p, l[1], l[2])); t('foot', i, toSeg(p, l[2], l[3])); });
  return ROLES.indexOf(r) * 2 + s;
}

export const FIGURE_PARTS: PartId[] = ['helm', 'gorget', 'chest', 'back', 'abdomen', 'belt', 'pauldron', 'upperarm', 'elbow', 'forearm', 'hand', 'tasset', 'thigh', 'knee', 'shin', 'boot'];
const at = (p: PartId, side: number) => FIGURE_PARTS.indexOf(p) * 2 + side;
/** The piece a bit of surface belongs to. `size` is how much of its limb it covers. */
function partFor(f: Frame, role: Role, side: number, c: V3, size: number, start: number): number {
  const s = side ? 'R' : 'L', trunk = () => { const q = (c[1] - f.hip[1]) / (f.neck[1] - f.hip[1]), z = f.hip[2] + (f.neck[2] - f.hip[2]) * clamp(q, 0, 1); return q > 0.95 && Math.abs(c[0] - f.neck[0]) < Math.abs(f.arm.L[0][0] - f.neck[0]) * 0.62 ? at('gorget', 0) : q > 0.44 ? at(c[2] > z ? 'chest' : 'back', 0) : q > 0.27 ? at('abdomen', 0) : at('belt', 0); };
  const [a, b] = role === 'thigh' ? [f.leg[s][0], f.leg[s][1]] : role === 'shin' ? [f.leg[s][1], f.leg[s][2]] : role === 'fore' ? [f.arm[s][1], f.arm[s][2]] : [f.arm[s][0], f.arm[s][1]], t = seg(c, a, b);
  switch (role) {
    case 'head': return at('helm', 0);
    case 'neck': return at('gorget', 0);
    case 'torso': return trunk();
    case 'clav': return Math.abs(c[0] - f.neck[0]) > Math.abs(f.arm[s][0][0] - f.neck[0]) * 0.72 ? at('pauldron', side) : trunk();
    case 'upper': return start < 0.28 && t < 0.52 ? at('pauldron', side) : at('upperarm', side);
    case 'fore': return t < 0.2 && size < 0.55 ? at('elbow', side) : at('forearm', side);
    case 'hand': return at('hand', side);
    case 'thigh': return t < 0.4 && size < 0.62 ? at('tasset', side) : t > 0.84 && size < 0.5 ? at('knee', side) : at('thigh', side);
    case 'shin': return t < 0.18 && size < 0.55 ? at('knee', side) : at('shin', side);
    default: return at('boot', side);
  }
}
/** Cuts triangles in two where one piece ends and the next begins, so the edge is a clean line and not a row of teeth. */
export function cleanCuts(g: { pos: Float32Array; nrm: Float32Array; uv: Float32Array; code: Uint8Array; layer: Uint8Array }, f: Frame): typeof g {
  const ro = (r: Role, s = 0) => ROLES.indexOf(r) * 2 + s, planes: { o: V3; n: V3; of: Set<number>; to?: [number, number]; r: number }[] = [], h = f.neck[1] - f.hip[1];
  (['L', 'R'] as const).forEach((s, i) => { const joint = (c: Chain, k: number, a: Role, b: Role) => { const n = unit(add(unit(sub(c[k], c[k - 1])), unit(sub(c[k + 1], c[k])))); planes.push({ o: a === 'shin' ? add(c[k], [0, len(sub(c[2], c[1])) * 0.03, 0]) : c[k], n: a === 'shin' ? [0, -1, 0] : n, of: new Set([ro(a, i), ro(b, i)]), to: [ro(a, i), ro(b, i)], r: len(sub(c[k], c[k - 1])) * 0.75 }); }; joint(f.arm[s], 1, 'upper', 'fore'); joint(f.arm[s], 2, 'fore', 'hand'); joint(f.leg[s], 1, 'thigh', 'shin'); joint(f.leg[s], 2, 'shin', 'foot'); });
  const trunk = new Set([ro('torso'), ro('clav', 0), ro('clav', 1), ro('neck')]); for (const q of [0.27, 0.44, 0.95]) planes.push({ o: [0, f.hip[1] + h * q, 0], n: [0, 1, 0], of: trunk, r: 1e9 }); planes.push({ o: f.hip, n: unit([0, f.hip[2] - f.neck[2], h]), of: trunk, r: 1e9 });
  let { pos, nrm, uv, code, layer } = g;
  for (const pl of planes) {
    const nt = code.length, P: number[] = [], N: number[] = [], U: number[] = [], C: number[] = [], L: number[] = [], kill = new Uint8Array(nt), next = code.slice();
    for (let i = 0; i < nt; i++) {
      if (!pl.of.has(code[i])) continue; const o = i * 9, d = [0, 1, 2].map((k) => (pos[o + k * 3] - pl.o[0]) * pl.n[0] + (pos[o + k * 3 + 1] - pl.o[1]) * pl.n[1] + (pos[o + k * 3 + 2] - pl.o[2]) * pl.n[2]);
      if (Math.max(...d) < -pl.r || Math.min(...d) > pl.r) continue; if (Math.hypot(pos[o] - pl.o[0], pos[o + 1] - pl.o[1], pos[o + 2] - pl.o[2]) > pl.r * 1.4) continue;
      const lo = Math.min(...d), hi = Math.max(...d); if (hi <= 0.05 || lo >= -0.05) { if (pl.to) next[i] = pl.to[hi <= 0.05 ? 0 : 1]; continue; }
      kill[i] = 1; for (const side of [-1, 1]) { // the part on this side has three or four corners
        const v: number[][] = []; for (let k = 0; k < 3; k++) { const a = k, b = (k + 1) % 3, get = (j: number) => [pos[o + j * 3], pos[o + j * 3 + 1], pos[o + j * 3 + 2], nrm[o + j * 3], nrm[o + j * 3 + 1], nrm[o + j * 3 + 2], uv[i * 6 + j * 2], uv[i * 6 + j * 2 + 1]]; if (d[a] * side >= 0) v.push(get(a)); if (d[a] * d[b] < 0) { const t = d[a] / (d[a] - d[b]), A = get(a), B = get(b); v.push(A.map((x, m) => x + (B[m] - x) * t)); } }
        for (let k = 1; k + 1 < v.length; k++) { for (const q of [v[0], v[k], v[k + 1]]) { P.push(q[0], q[1], q[2]); N.push(q[3], q[4], q[5]); U.push(q[6], q[7]); } C.push(pl.to ? pl.to[side < 0 ? 0 : 1] : code[i]); L.push(layer[i]); }
      }
    }
    const keep: number[] = []; for (let i = 0; i < nt; i++) if (!kill[i]) keep.push(i); const m = keep.length, all = m + C.length; if (m === nt) { code = next; continue; }
    const p2 = new Float32Array(all * 9), n2 = new Float32Array(all * 9), u2 = new Float32Array(all * 6), c2 = new Uint8Array(all), l2 = new Uint8Array(all); keep.forEach((i, j) => { p2.set(pos.subarray(i * 9, i * 9 + 9), j * 9); n2.set(nrm.subarray(i * 9, i * 9 + 9), j * 9); u2.set(uv.subarray(i * 6, i * 6 + 6), j * 6); c2[j] = next[i]; l2[j] = layer[i]; }); p2.set(P, m * 9); n2.set(N, m * 9); u2.set(U, m * 6); c2.set(C, m); l2.set(L, m); pos = p2; nrm = n2; uv = u2; code = c2; layer = l2;
  }
  return { pos, nrm, uv, code, layer };
}
/**
 * Gives every triangle a piece: 2 × place in FIGURE_PARTS, plus 1 on the right. Loose shells stay whole, spikes and rivets
 * go with the plate they sit on, and a skin that runs over several limbs is cut where the joints are.
 */
export function splitFigure(p: Float32Array, code: Uint8Array, layer: Uint8Array, f: Frame, shells?: Int32Array): Uint8Array {
  const nt = code.length, out = new Uint8Array(nt), up = new Int32Array(nt).map((_, i) => i), root = (i: number) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }, all: Map<number, number>[] = [];
  // Points count as one only when they are the same to a fiftieth of a millimetre: plates that cross must stay apart.
  for (let i = 0; i < nt; i++) for (let k = 0; k < 3; k++) { const o = i * 9 + k * 3, seen = (all[layer[i]] ??= new Map()), h = ((Math.round(p[o] * 50) + 100000) * 200003 + Math.round(p[o + 1] * 50) + 100000) * 200003 + Math.round(p[o + 2] * 50) + 100000, j = seen.get(h); if (j === undefined) seen.set(h, i); else { const a = root(i), b = root(j); if (a !== b) up[Math.max(a, b)] = Math.min(a, b); } }
  interface Bit { area: number; by: Map<number, number>; c: V3; lo: V3; hi: V3; front: number; list: number[] }
  const bits = new Map<number, Bit>(), mid = new Float32Array(nt * 3), area = new Float32Array(nt), zAt = (y: number) => f.hip[2] + (f.neck[2] - f.hip[2]) * clamp((y - f.hip[1]) / (f.neck[1] - f.hip[1]), 0, 1);
  for (let i = 0; i < nt; i++) {
    const o = i * 9, u: V3 = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]], v: V3 = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]], A = (area[i] = len(cross(u, v)) / 2 + 1e-6), r = root(i); let b = bits.get(r); if (!b) bits.set(r, (b = { area: 0, by: new Map(), c: [0, 0, 0], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], front: 0, list: [] }));
    b.area += A; b.by.set(code[i], (b.by.get(code[i]) ?? 0) + A); b.list.push(i); for (let k = 0; k < 3; k++) { const m = (mid[i * 3 + k] = (p[o + k] + p[o + 3 + k] + p[o + 6 + k]) / 3); b.c[k] += m * A; b.lo[k] = Math.min(b.lo[k], p[o + k], p[o + 3 + k], p[o + 6 + k]); b.hi[k] = Math.max(b.hi[k], p[o + k], p[o + 3 + k], p[o + 6 + k]); } if (mid[i * 3 + 2] > zAt(mid[i * 3 + 1])) b.front += A;
  }
  const small: Bit[] = [], near = new Map<number, number[]>(), cell = 24, key = (x: number, y: number, z: number) => (x + 500) * 1e6 + (y + 500) * 1e3 + z + 500;
  for (const b of bits.values()) {
    for (let k = 0; k < 3; k++) b.c[k] /= b.area; if (len(sub(b.hi, b.lo)) < 85 && bits.size > 1) { small.push(b); continue; }
    let top = 0, most = 0; for (const [c, a] of b.by) if (a > most) { most = a; top = c; }
    const role = ROLES[top >> 1], s = top & 1 ? 'R' : 'L', on = (r: string, o: string) => role === r && (b.by.get(ROLES.indexOf(o as Role) * 2 + (top & 1)) ?? 0) / b.area, whole = most / b.area > 0.72 && !((on('shin', 'foot') || on('foot', 'shin') || 0) > 0.06), ends = role === 'thigh' ? [f.leg[s][0], f.leg[s][1]] : role === 'shin' ? [f.leg[s][1], f.leg[s][2]] : role === 'fore' ? [f.arm[s][1], f.arm[s][2]] : [f.arm[s][0], f.arm[s][1]]; let t0 = 9, t1 = -9;
    if (whole) for (const i of b.list) { const t = seg([mid[i * 3], mid[i * 3 + 1], mid[i * 3 + 2]], ends[0], ends[1]); if (t < t0) t0 = t; if (t > t1) t1 = t; }
    const share = b.front / b.area, both = whole && role === 'torso' && share > 0.17 && share < 0.83, one = whole && !both ? partFor(f, role, top & 1, b.c, t1 - t0, t0) : -1;
    for (const i of b.list) { const m: V3 = [mid[i * 3], both ? b.c[1] : mid[i * 3 + 1], mid[i * 3 + 2]]; out[i] = one >= 0 ? one : both ? partFor(f, 'torso', 0, m, 1, 0) : (() => { const q = code[i], R = ROLES[q >> 1], S = q & 1 ? 'R' : 'L', a = f.arm[S]; return partFor(f, R, q & 1, m, 1, R === 'upper' && seg(m, a[0], a[1]) < 0.4 ? 0 : 1); })(); const g = key(Math.floor(mid[i * 3] / cell), Math.floor(mid[i * 3 + 1] / cell), Math.floor(mid[i * 3 + 2] / cell)), l = near.get(g); if (l) l.push(i); else near.set(g, [i]); }
  }
  for (const b of small) { // follows what it sits on
    let best = -1, d = 1e9; for (let r = 0; r < 5 && best < 0; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === r || r === 1) for (const i of near.get(key(Math.floor(b.c[0] / cell) + x, Math.floor(b.c[1] / cell) + y, Math.floor(b.c[2] / cell) + z)) ?? []) { const e = Math.hypot(mid[i * 3] - b.c[0], mid[i * 3 + 1] - b.c[1], mid[i * 3 + 2] - b.c[2]); if (e < d) { d = e; best = i; } }
    let top = 0, most = 0; for (const [c, a] of b.by) if (a > most) { most = a; top = c; } const own = best >= 0 ? out[best] : partFor(f, ROLES[top >> 1], top & 1, b.c, 0.3, 0.1); for (const i of b.list) out[i] = own;
  }
  if (shells) { let n = 0; for (const b of bits.values()) { for (const i of b.list) shells[i] = n; n++; } }
  return out;
}

/** A scrap of a strap beside the neck is no shoulder plate. It moves with the trunk, not with the arm, so it goes to the chest and the back. Changes `part` for the triangles that are worn. */
export function scraps(p: Float32Array, part: Uint8Array, worn: (i: number) => boolean, f: Frame): Uint8Array {
  const tall = Math.max(1, f.neck[1] - (f.leg.L[2][1] + f.leg.R[2][1]) / 2), sum = [0, 0], own = [at('pauldron', 0), at('pauldron', 1)], out = part.slice();
  for (let i = 0; i < part.length; i++) { const s = own.indexOf(part[i]); if (s < 0 || !worn(i)) continue; const o = i * 9; sum[s] += len(cross([p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]], [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]])) / 2; }
  for (const s of [0, 1]) if (sum[s] > 0 && sum[s] < (tall * tall) / 60) for (let i = 0; i < part.length; i++) if (part[i] === own[s]) { const y = (p[i * 9 + 1] + p[i * 9 + 4] + p[i * 9 + 7]) / 3, z = (p[i * 9 + 2] + p[i * 9 + 5] + p[i * 9 + 8]) / 3; out[i] = at(z > f.hip[2] + (f.neck[2] - f.hip[2]) * clamp((y - f.hip[1]) / (f.neck[1] - f.hip[1]), 0, 1) ? 'chest' : 'back', 0); }
  return out;
}

/** Loose parts that hang down away from the legs or the back, the way skirts, capes and tabards do. */
export function hangs(p: Float32Array, shell: Int32Array, code: Uint8Array, f: Frame): number[] {
  const n = shell.length, sum = new Map<number, [number, number, number, number]>(), hip = f.hip[1], tall = f.neck[1] - (f.leg.L[2][1] + f.leg.R[2][1]) / 2, line = (c: Chain, y: number): V3 => { for (let i = 0; i < 3; i++) if (y >= c[i + 1][1] || i === 2) { const t = clamp((c[i][1] - y) / Math.max(1, c[i][1] - c[i + 1][1]), 0, 1); return add(c[i], mul(sub(c[i + 1], c[i]), t)); } return c[3]; };
  // Some figures have legs like trees. What counts as away from the leg follows from how thick the legs are.
  const near = (m: V3) => Math.min(...(['L', 'R'] as const).map((q) => { const c = line(f.leg[q], m[1]); return Math.hypot(m[0] - c[0], m[2] - c[2]); })), leg: number[] = []; for (let i = 0; i < n; i += 7) if (code[i] >> 1 === ROLES.indexOf('shin')) leg.push(near([p[i * 9], p[i * 9 + 1], p[i * 9 + 2]])); leg.sort((a, b) => a - b); const away = Math.max(tall * 0.105, (leg[leg.length >> 1] ?? 0) * 1.7);
  for (let i = 0; i < n; i++) {
    const o = i * 9, u: V3 = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]], v: V3 = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]], A = len(cross(u, v)), m: V3 = [(p[o] + p[o + 3] + p[o + 6]) / 3, (p[o + 1] + p[o + 4] + p[o + 7]) / 3, (p[o + 2] + p[o + 5] + p[o + 8]) / 3], s = sum.get(shell[i]) ?? [0, 0, 1e9, -1e9]; s[0] += A; s[2] = Math.min(s[2], m[1]); s[3] = Math.max(s[3], m[1]);
    if (m[1] < hip - tall * 0.1 && m[1] > f.leg.L[2][1]) { if (near(m) > away) s[1] += A; }
    else if (m[1] < f.neck[1] - tall * 0.12 && m[2] < Math.min(f.hip[2], f.neck[2]) - tall * 0.2) s[1] += A; // a cape behind the back
    sum.set(shell[i], s);
  }
  return [...sum].filter(([, [a, far, lo, hi]]) => a > (tall * tall) / 600 && far / a > 0.3 && hi - lo > tall * 0.17).map(([s]) => s);
}

type M4 = ArrayLike<number>;
const app = (m: M4, p: V3): V3 => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const back = (m: M4, p: V3): V3 => { const d: V3 = [p[0] - m[12], p[1] - m[13], p[2] - m[14]]; return [m[0] * d[0] + m[1] * d[1] + m[2] * d[2], m[4] * d[0] + m[5] * d[1] + m[6] * d[2], m[8] * d[0] + m[9] * d[1] + m[10] * d[2]]; };
/** The shortest turn that makes a limb hang straight down. */
function hanging(a: V3, b: V3): (p: V3) => V3 { const d = unit(sub(b, a)), ax = cross(d, [0, -1, 0]), s = len(ax), c = -d[1]; if (s < 1e-6) return (p) => p; const k = mul(ax, 1 / s); return (p) => add(add(mul(p, c), mul(cross(k, p), s)), mul(k, dot(k, p) * (1 - c))); }

export interface Piece { part: PartId; side: 'L' | 'R'; /** How far a shoulder piece turns with the arm: 1 when it hangs on the arm, 0 when it sits on the trunk. */ turn?: number; /** Lowest and highest point of the head of the figure, to place a mask that covers only the face. */ head?: [number, number] }
type M3 = [V3, V3, V3]; // rows
const at3 = (m: M3, v: V3): V3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)], mul3 = (a: M3, b: M3): M3 => a.map((r) => [0, 1, 2].map((c) => r[0] * b[0][c] + r[1] * b[1][c] + r[2] * b[2][c]) as V3) as M3, rot = (m: M4): M3 => [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]], turnBack = (m: M3): M3 => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]], rows = (f: (p: V3) => V3): M3 => turnBack([f([1, 0, 0]), f([0, 1, 0]), f([0, 0, 1])]);
/** Part of a turn: the same axis, a share of the angle. */
function partly(m: M3, t: number): M3 {
  const c = clamp((m[0][0] + m[1][1] + m[2][2] - 1) / 2, -1, 1), a = Math.acos(c); if (a < 1e-4 || t >= 0.999) return m; const k = unit([m[2][1] - m[1][2], m[0][2] - m[2][0], m[1][0] - m[0][1]]), A = a * t, C = Math.cos(A), S = Math.sin(A);
  return rows((p) => add(add(mul(p, C), mul(cross(k, p), S)), mul(k, dot(k, p) * (1 - C))));
}
export interface Fit { /** Points in the frame of the bone that carries the piece. */ pos: Float32Array; nrm?: Float32Array; /** The line a solid is filled up to. */ line: V3[]; /** Mirrored on the way, so the triangles run the other way round. */ flipped: boolean }
/**
 * Puts a piece of the figure on the wearer. The whole figure keeps one scale, so a big shoulder stays in proportion to the
 * chest. Only the length of each limb is matched, and a piece grows a little where the body would not fit behind it.
 */
export function fitSurface(rig: Rig, r: Recipe, f0: Frame, q: Piece, pos: Float32Array, nrm?: Float32Array): Fit {
  const flip = q.side === 'R' && PARTS[q.part].lr, mir = (v: V3): V3 => (flip ? [-v[0], v[1], v[2]] : v), arm = (flip ? f0.arm.R : f0.arm.L).map(mir) as Chain, leg = (flip ? f0.leg.R : f0.leg.L).map(mir) as Chain, j = rig.joint, id = q.part, L = (c: Chain, i: number) => len(sub(c[i + 1], c[i]));
  const back1 = (j.head[1] - j.hip[1]) / Math.max(1, f0.head[1] - f0.hip[1]), wide = j.shoulder[0] / Math.max(1, Math.abs(f0.arm.L[0][0] - f0.arm.R[0][0]) / 2), all = [back1, wide, j.thigh / L(leg, 0), j.shin / L(leg, 1), (j.upperArm + j.foreArm) / (L(arm, 0) + L(arm, 1))].sort((a, b) => a - b), g = all[2];
  const M = solvePose(rig, planted(rig, POSES.stand)) as Record<string, M4>, name = PARTS[id].bone + (PARTS[id].lr ? 'L' : ''), bone = M[name], inv = turnBack(rot(bone)), W = (m: M3) => mul3(inv, m);
  // Everything comes down to one matrix and two points: where it was fixed on the figure, and where that is on the wearer.
  let A: M3, from: V3, to: V3, line: V3[];
  const limb = (a: V3, b: V3, own: number, on: string, u0: number, u1: number, long: boolean) => { const R = rows(hanging(a, b)), s: V3 = [g, long ? own / len(sub(b, a)) : g, g]; A = W(mul3(rot(M[on]), [mul(R[0], s[0]), mul(R[1], s[1]), mul(R[2], s[2])])); from = a; to = back(bone, app(M[on], [0, 0, 0])); line = [u0, u1].map((u) => add(a, mul(sub(b, a), u))); };
  if (id === 'upperarm') limb(arm[0], arm[1], j.upperArm, 'armL', -0.5, 1.4, true); else if (id === 'forearm') limb(arm[1], arm[2], j.foreArm, 'foreL', -0.5, 1.5, true); else if (id === 'elbow') limb(arm[1], arm[2], j.foreArm, 'foreL', -0.12, 0.12, false);
  else if (id === 'hand') limb(arm[2], arm[3], 1, 'handL', 0, 0.85, false); else if (id === 'thigh') limb(leg[0], leg[1], j.thigh, 'thighL', -0.4, 1.4, true); else if (id === 'tasset') limb(leg[0], leg[1], j.thigh, 'thighL', -0.1, 0.6, false);
  else if (id === 'shin') limb(leg[1], leg[2], j.shin, 'shinL', -0.4, 1.4, true); else if (id === 'knee') limb(leg[1], leg[2], j.shin, 'shinL', -0.1, 0.1, false);
  else if (id === 'pauldron') { const R = partly(mul3(rot(M.armL), rows(hanging(arm[0], arm[1]))), q.turn ?? 1); A = W(R.map((v) => mul(v, g)) as M3); from = arm[0]; to = back(bone, app(M.armL, [0, 0, 0])); line = [0.02, 0.6].map((u) => add(arm[0], mul(sub(arm[1], arm[0]), u))); }
  else if (id === 'boot') { // figures often stand with their feet turned out, and their toe bones do not always say so
    let mx = 0, mz = 0, xx = 0, xz = 0, zz = 0; const n = pos.length / 3; for (let i = 0; i < pos.length; i += 3) { const v = mir([pos[i], 0, pos[i + 2]]); mx += v[0] / n; mz += v[2] / n; } for (let i = 0; i < pos.length; i += 3) { const v = mir([pos[i], 0, pos[i + 2]]), x = v[0] - mx, z = v[2] - mz; xx += x * x; xz += x * z; zz += z * z; }
    const bone2 = Math.atan2(leg[3][0] - leg[2][0], leg[3][2] - leg[2][2]), h = Math.hypot(xx - zz, 2 * xz), long2 = (xx + zz + h) / Math.max(1e-6, xx + zz - h); let a = 0.5 * Math.atan2(2 * xz, zz - xx); while (a - bone2 > Math.PI / 2) a -= Math.PI; while (bone2 - a > Math.PI / 2) a += Math.PI; if (long2 < 1.5 || Math.abs(a - bone2) > 0.8) a = bone2;
    const F = M.footL, to2 = Math.atan2(-F[4], -F[6]), t = to2 - a, C = Math.cos(t) * g, Sn = Math.sin(t) * g; A = W([[C, 0, Sn], [0, g, 0], [-Sn, 0, C]]); from = leg[2]; to = back(bone, app(M.shinL, [0, -j.shin, 0])); const toe: V3 = [leg[3][0], leg[2][1] - (leg[2][1] - leg[3][1]) * 0.6, leg[3][2]]; line = [add(leg[2], [0, L(leg, 1) * 0.5, 0]), leg[2], add(leg[2], mul(sub(leg[2], toe), 0.25)), toe]; }
  else if (id === 'helm') { A = [[g, 0, 0], [0, g, 0], [0, 0, g]]; from = f0.head; to = [0, 0, 0]; let lo = 1e9, hi = -1e9, z = 0; for (let i = 0; i < pos.length; i += 3) { lo = Math.min(lo, pos[i + 1]); hi = Math.max(hi, pos[i + 1]); z += pos[i + 2]; } z /= pos.length / 3; line = [[f0.head[0], lo - (hi - lo) * 0.2, z], [f0.head[0], lo + (hi - lo) * 0.62, z]]; }
  else { const h = f0.neck[1] - f0.hip[1]; A = [[(g + wide) / 2, 0, 0], [0, back1, 0], [0, 0, g]]; from = f0.hip; to = [0, j.hip[1], j.hip[2]]; line = [[f0.hip[0], f0.hip[1] - h * 0.6, f0.hip[2]], f0.hip, f0.neck, [f0.neck[0], f0.neck[1] + h * 0.3, f0.neck[2]]]; }
  const go = (v: V3): V3 => add(at3(A!, sub(v, from!)), to!), n = pos.length, p = new Float32Array(n);
  for (let i = 0; i < n; i += 3) { const v = go(mir([pos[i], pos[i + 1], pos[i + 2]])); p[i] = v[0]; p[i + 1] = v[1]; p[i + 2] = v[2]; }
  const S = settle(rig, r, id, p, q.head && [(q.head[0] - f0.head[1]) * g, (q.head[1] - f0.head[1]) * g]), out = line!.map((v) => (id === 'helm' ? S.move(go(v)) : S.move2(go(v)))); let m: Float32Array | undefined;
  if (nrm) { const c0 = turnBack(A!), C: M3 = turnBack([cross(c0[1], c0[2]), cross(c0[2], c0[0]), cross(c0[0], c0[1])]), k = S.k; m = new Float32Array(n); for (let i = 0; i < n; i += 3) { const v = at3(C, mir([nrm[i], nrm[i + 1], nrm[i + 2]])), u = unit(S.round ? [v[0] / k, v[1], v[2] / k] : v); m[i] = u[0]; m[i + 1] = u[1]; m[i + 2] = u[2]; } }
  return { pos: p, nrm: m, line: out, flipped: flip };
}
/** Widens a piece until the body fits behind it, within reason, or narrows one that would hang loose. Changes `p`. */
function settle(rig: Rig, r: Recipe, id: PartId, p: Float32Array, head?: [number, number]): { k: number; round: boolean; move: (v: V3) => V3; move2: (v: V3) => V3 } {
  const helm = id === 'helm', tube = helm ? 'head' as const : TUBE[id], M = solvePose(rig, planted(rig, POSES.stand)) as Record<string, M4>, bone = M[PARTS[id].bone + (PARTS[id].lr ? 'L' : '')], segs = tube ? [{ s: rig.seg[tube], m: null as M4 | null }] : (NEAR[id] ?? []).filter(([s]) => s !== 'torso').map(([s, b]) => ({ s: rig.seg[s], m: M[b] })), pad = padOf(r, id, 0) + (helm ? 2.5 : 3), NL = 16, NA = 32, jump = Math.max(1, Math.floor(p.length / 3 / 50000)) * 3, H = rig.headH;
  const most = helm ? 1.45 : tube && tube !== 'torso' ? 1.18 : 1.1; let size = 1, off: V3 = [0, 0, 0]; const mid: V3 = [0, H * 0.5, 0], scale = (k: number) => { for (let i = 0; i < p.length; i += 3) { if (helm) for (let a = 0; a < 3; a++) p[i + a] = mid[a] + (p[i + a] - mid[a]) * k; else if (tube) { const s = segs[0].s, c = s.at(clamp(p[i + 1], s.y0, s.y1)); p[i] = c.cx + (p[i] - c.cx) * k; p[i + 2] = c.cz + (p[i + 2] - c.cz) * k; } else for (let a = 0; a < 3; a++) p[i + a] *= k; } size *= k; if (helm) off = off.map((v, a) => mid[a] + (v - mid[a]) * k) as V3; };
  const shift = (d: V3) => { for (let i = 0; i < p.length; i++) p[i] += d[i % 3]; off = add(off, d); };
  // A mask covers only the face. It is placed by the face, not by the crown it does not have.
  let mask = false; if (helm) { const seen = new Uint8Array(36), c = rig.seg.head.at(H * 0.5); for (let i = 0; i < p.length; i += jump) if (p[i + 1] > H * 0.15 && p[i + 1] < H * 0.8 && Math.hypot(p[i] - c.cx, p[i + 2] - c.cz) > H * 0.2) seen[Math.floor(((Math.atan2(p[i] - c.cx, p[i + 2] - c.cz) / Math.PI + 1) / 2) * 35.99)] = 1; mask = seen.reduce((a, v) => a + v, 0) < 23; }
  const byFace = () => {
    if (head) { const k = clamp(H / Math.max(60, head[1] - head[0]), 0.85, 1.3); scale(k); shift([0, H / 2 - (mid[1] + ((head[0] + head[1]) / 2 - mid[1]) * k), 0]); }
    const gap: number[] = []; for (let i = 0; i < p.length; i += jump) if (p[i + 1] > H * 0.1 && p[i + 1] < H * 0.8 && Math.abs(p[i]) < H * 0.22) { const c = rig.seg.head.at(p[i + 1]), th = Math.atan2(p[i] - c.cx, p[i + 2] - c.cz); if (Math.abs(th) < 0.7) { const k = rig.seg.head.point(p[i + 1], th); gap.push(p[i + 2] - k[2]); } }
    if (gap.length > 20) { gap.sort((a, b) => a - b); shift([0, 0, clamp(9 - gap[Math.floor(gap.length * 0.12)], -80, 80)]); }
    return { k: size, round: false, move: (v: V3): V3 => add(mul(v, size), off), move2: (v: V3): V3 => v };
  };
  if (mask) return byFace(); const first = helm && head ? p.slice() : null;
  for (let turn = 0; turn < 12; turn++) {
    if (helm) { // the shell above the crown, spikes and crests aside, sits just over the padding
      const tops = new Map<number, number>(); for (let i = 0; i < p.length; i += jump) if (Math.hypot(p[i], p[i + 2]) < H * 0.24) { const k = Math.round(p[i] / 9) * 100 + Math.round(p[i + 2] / 9); if (!((tops.get(k) ?? -1e9) >= p[i + 1])) tops.set(k, p[i + 1]); }
      const l = [...tops.values()].sort((a, b) => a - b); if (l.length > 8) { const d = H + pad + 4 - l[Math.floor(l.length * 0.35)]; shift([0, clamp(d, -40, 60), 0]); }
    }
    const gaps: number[] = [], front: number[] = [], rear: number[] = [], ring: number[][] = [[], [], [], []]; let R = 0;
    for (const { s, m } of segs) {
      const far = new Float32Array(NL * NA).fill(NaN), skin = new Float32Array(NL * NA), y0 = helm ? H * 0.2 : s.y0, y1 = helm ? H * 0.86 : s.y1;
      for (let i = 0; i < p.length; i += jump) { let v: V3 = [p[i], p[i + 1], p[i + 2]]; if (m) v = back(m, app(bone, v)); if (v[1] < y0 || v[1] > y1) continue; const c = s.at(v[1]), x = v[0] - c.cx, z = v[2] - c.cz, th = Math.atan2(x, z), a = ((Math.round((th / (Math.PI * 2)) * NA) % NA) + NA) % NA, l = Math.min(NL - 1, Math.floor(((v[1] - y0) / (y1 - y0 + 1e-6)) * NL)), e = Math.hypot(x, z), o = l * NA + a; if (!(far[o] >= e)) { far[o] = e; const k = s.point(v[1], th); skin[o] = Math.hypot(k[0] - c.cx, k[2] - c.cz); } }
      far.forEach((e, o) => { if (e > 0) { const d = e - skin[o] - pad, a = o % NA; if (d < -60) return; gaps.push(d); R += e; ring[a <= 4 || a >= NA - 4 ? 0 : Math.abs(a - NA / 2) <= 4 ? 1 : a > NA / 2 ? 2 : 3].push(d); if (a <= 4 || a >= NA - 4) front.push(d); if (Math.abs(a - NA / 2) <= 4) rear.push(d); } });
    }
    if (gaps.length < 10) break; const by = (l: number[], t: number) => l.sort((a, b) => a - b)[Math.floor(l.length * t)], mean = R / gaps.length, tight = by(gaps, helm ? 0.035 : 0.12), half = by(gaps, 0.5);
    if (helm && front.length > 6 && rear.length > 6) { const d = (by(rear, 0.2) - by(front, 0.2)) / 2; if (Math.abs(d) > 1.5 && Math.abs(off[2]) < 45) shift([0, 0, clamp(d, -15, 15)]); }
    // Joints of a figure are often a little off, so a sleeve is first centred on the limb.
    if (tube && !helm && tube !== 'torso' && turn < 5 && ring.every((l) => l.length > 5)) { const m = ring.map((l) => by(l, 0.5)), dx = clamp((m[2] - m[3]) / 2, -14, 14), dz = clamp((m[1] - m[0]) / 2, -14, 14); if (Math.hypot(dx, dz) > 1.5 && Math.hypot(off[0], off[2]) < 60) { shift([dx, 0, dz]); continue; } }
    if (tight < -0.8 && size < most) scale(Math.min(most / size, 1 + clamp(-tight / mean, 0.008, 0.1))); else if (tube && !helm && half > 45 && tight > 8 && size > 0.8) scale(1 - clamp(Math.min(half - 42, tight - 6) / mean, 0.008, 0.08)); else if (!helm || turn > 3) break;
  }
  // A face under a loose hood gives the search above nothing to hold on to. When the piece ends up well above your head, the face decides.
  if (first && head && Math.abs(((head[0] + head[1]) / 2) * size + off[1] - H / 2) > H * 0.2 && p.reduce((m, v, i) => (i % 3 === 1 && v > m ? v : m), 0) > H * 1.5) { p.set(first); size = 1; off = [0, 0, 0]; return byFace(); }
  if (id === 'boot') { // your own shoe has to go in, heel to toe
    const F = rig.body.m.foot; let lo = 1e9, hi = -1e9, w = 0; for (let i = 0; i < p.length; i += 3) { w = Math.max(w, Math.abs(p[i])); if (p[i + 2] < -rig.joint.ankleY + 34) continue; lo = Math.min(lo, p[i + 1]); hi = Math.max(hi, p[i + 1]); } if (hi < lo) { lo = -F * 0.735; hi = F * 0.27; } // measured above the sole, where the toes are
    const k = clamp((F * 1.005 + 16) / Math.max(1, hi - lo), 1, 1.45), kx = clamp(Math.max((F * 0.19 + 6) / Math.max(1, w), 1 + (k - 1) * 0.7), 1, 1.4), toe = -F * 0.735 - 8 - lo * k, heel = F * 0.27 + 8 - hi * k, dy = toe < 0 && heel <= toe ? toe : heel > 0 && toe >= heel ? heel : toe < 0 || heel > 0 ? (toe + heel) / 2 : 0;
    for (let i = 0; i < p.length; i += 3) { p[i] *= kx; p[i + 1] = p[i + 1] * k + dy; p[i + 2] *= kx; }
  }
  const front = id === 'chest' || id === 'back', wall = 3.5;
  if (tube && !helm) press(p, segs[0].s, null, null, id === 'belt' ? 7 : pad + wall - 3, id === 'belt' ? 4 : pad - 1.5, front ? { y: rig.torsoLen * 0.8, x: rig.joint.shoulder[0] * 0.55 } : undefined); else if (helm) press(p, rig.seg.head, null, null, pad + wall - 3, pad - 1.5, undefined, H * 0.06); else for (const q of segs) press(p, q.s, q.m, bone, pad + wall - 6, 4);
  return { k: size, round: !!tube && !helm, move: (v) => add(mul(v, size), off), move2: (v) => add(v, off) };
}
/**
 * Bulges a piece softly wherever it would lie closer to the body than wall and padding need. The outline moves as a whole,
 * so details keep their shape, and floors of deep grooves are held just above the padding.
 */
function press(p: Float32Array, s: Segment, m: M4 | null, bone: M4 | null, clear: number, under: number, arms?: { y: number; x: number }, from = -1e9) {
  const NL = 26, NA = 48, n = p.length / 3, loc = new Float32Array(n * 3); let lo = 1e9, hi = -1e9; const ok = new Uint8Array(n), Y0 = Math.max(s.y0, from), Y1 = s.y1, skins = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v: V3 = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]; if (m) v = back(m, app(bone!, v)); const past = v[1] < Y0 ? Y0 - v[1] : v[1] > Y1 ? v[1] - Y1 : 0; if (past > (m ? 0 : 160)) continue; if (arms && v[1] > arms.y && Math.abs(v[0]) > arms.x) continue; const y = clamp(v[1], Y0, Y1), c = s.at(y), x = v[0] - c.cx, z = v[2] - c.cz, e = Math.hypot(x, z); if (e < 1e-3) continue; const th = Math.atan2(x, z), k = s.point(y, th); skins[i] = Math.hypot(k[0] - c.cx, k[2] - c.cz); if (m && e > skins[i] + 90) continue; ok[i] = past > 4 ? 2 : 1; if (past > 4) skins[i] = past; loc[i * 3] = th; loc[i * 3 + 1] = y; loc[i * 3 + 2] = e; lo = Math.min(lo, y); hi = Math.max(hi, y); }
  if (hi - lo < 4) return; const cy = (y: number) => ((y - lo) / (hi - lo)) * (NL - 1), ca = (th: number) => ((th / (Math.PI * 2) + 1) % 1) * NA, far = new Float32Array(NL * NA).fill(-1e9);
  for (let i = 0; i < n; i++) if (ok[i] === 1) { const l = Math.round(cy(loc[i * 3 + 1])), a = Math.round(ca(loc[i * 3])) % NA, d = loc[i * 3 + 2] - skins[i]; far[l * NA + a] = Math.max(far[l * NA + a], d); }
  const deep = m ? -30 : -55, want = far.map((d) => (d > deep ? Math.max(0, clear - d) : -1)); // what lies deep inside the body is not a plate that covers it if (!want.some((v) => v > 0.3)) { if (!under) return; }
  const at = (g: Float32Array, l: number, a: number) => g[clamp(l, 0, NL - 1) * NA + ((a + NA) % NA)]; let g = Float32Array.from(want, (v) => Math.max(0, v)); // a cell without any surface asks for nothing
  g = g.map((_, i) => { const l = Math.floor(i / NA), a = i % NA; let b = 0; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) b = Math.max(b, at(g, l + x, a + y)); return b; });
  for (let t = 0; t < 5; t++) { g = g.map((_, i) => { const l = Math.floor(i / NA), a = i % NA; return at(g, l, a) * 0.4 + (at(g, l - 1, a) + at(g, l + 1, a) + at(g, l, a - 1) + at(g, l, a + 1)) * 0.15; }); if (t < 3) g = g.map((v, i) => Math.max(v, want[i])); }
  for (let i = 0; i < n; i++) if (ok[i]) {
    const th = loc[i * 3], e = loc[i * 3 + 2], l = cy(loc[i * 3 + 1]), a = ca(th), l0 = Math.floor(l), a0 = Math.floor(a), u = l - l0, w = a - a0, out = (at(g, l0, a0) * (1 - w) + at(g, l0, a0 + 1) * w) * (1 - u) + (at(g, l0 + 1, a0) * (1 - w) + at(g, l0 + 1, a0 + 1) * w) * u, lim = skins[i] + under; let q = e + out; if (ok[i] === 2) q = e + out * (1 - skins[i] / 160); else if (e - skins[i] < deep) continue; else if (q < lim) q = Math.max(skins[i] + 1.5, lim - 0.08 * (lim - q)); if (Math.abs(q - e) < 0.02) continue;
    let v: V3 = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]; if (m) v = back(m, app(bone!, v)); const k = (q - e) / e, c = s.at(loc[i * 3 + 1]); v = [v[0] + (v[0] - c.cx) * k, v[1], v[2] + (v[2] - c.cz) * k]; if (m) v = back(bone!, app(m, v)); p[i * 3] = v[0]; p[i * 3 + 1] = v[1]; p[i * 3 + 2] = v[2];
  }
}

const NONE = 9e9;
/**
 * Fills everything between a surface and a line inside it. Works for open skins, doubled layers and shells that cross each
 * other, because only "is there surface further out" counts. The outside follows the triangles to a fraction of the grid.
 */
export function fillTo(p: Float32Array, rgb: Uint8Array | undefined, line: V3[], most: number): { pos: Float32Array; idx: Uint32Array; rgb?: Uint8Array; cell: number } {
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i] < lo[k]) lo[k] = p[i]; if (p[i] > hi[k]) hi[k] = p[i]; }
  const on = (v: V3): V3 => { let b = line[0], d = 1e18; for (let i = 0; i < line.length - 1; i++) { const a = line[i], t = clamp(seg(v, a, line[i + 1]), 0, 1), q = add(a, mul(sub(line[i + 1], a), t)), e = sub(v, q), l = dot(e, e); if (l < d) { d = l; b = q; } } return b; };
  const step = Math.max(1, Math.floor(p.length / 9000)) * 3; for (let i = 0; i < p.length; i += step) { const q = on([p[i], p[i + 1], p[i + 2]]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } }
  const size = hi.map((v, k) => v - lo[k]), h = Math.max(1.1, Math.cbrt((size[0] * size[1] * size[2]) / most)), o = lo.map((v) => v - 3.5 * h), D = size.map((v) => Math.ceil(v / h) + 8), X = D[0], Y = D[0] * D[1], N = Y * D[2], B = new Uint8Array(N), F = new Float32Array(N).fill(NONE), C = rgb ? new Uint8Array(N * 3) : undefined;
  const cellAt = (x: number, y: number, z: number) => Math.round((x - o[0]) / h) + X * Math.round((y - o[1]) / h) + Y * Math.round((z - o[2]) / h);
  const a: V3 = [0, 0, 0], b: V3 = [0, 0, 0], c: V3 = [0, 0, 0], R = 1.6 * h;
  for (let i = 0; i < p.length; i += 9) {
    for (let k = 0; k < 3; k++) { a[k] = p[i + k]; b[k] = p[i + 3 + k]; c[k] = p[i + 6 + k]; }
    const ab = sub(b, a), ac = sub(c, a), bc = sub(c, b), nr = cross(ab, ac), A2 = len(nr); if (A2 < 1e-9) continue; const n = mul(nr, 1 / A2), g = Math.max(1, Math.ceil(Math.max(len(ab), len(ac), len(bc)) / (h * 0.72)));
    // Fill: a line of cells from the middle out to just under the surface.
    for (let u = 0; u <= g; u++) for (let v = 0; v <= g - u; v++) { const s = u / g, t = v / g, x: V3 = [a[0] + ab[0] * s + ac[0] * t, a[1] + ab[1] * s + ac[1] * t, a[2] + ab[2] * s + ac[2] * t], q = on(x), d = sub(x, q), l = len(d) - 0.45 * h; if (l <= 0) continue; const m = Math.ceil(l / (h * 0.8)), e = mul(d, l / len(d) / m); for (let w = 0; w <= m; w++) B[cellAt(q[0] + e[0] * w, q[1] + e[1] * w, q[2] + e[2] * w)] = 1; }
    if (A2 / g < 0.02 * h) continue; // a sliver has no direction worth trusting, its neighbours cover the same place
    // Close to the surface: how far, and on which side of it.
    const mid: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], out = sub(mid, on(mid)), turn = dot(n, out) < -0.12 * len(out) ? -1 : 1, i0 = [0, 1, 2].map((k) => Math.max(1, Math.ceil((Math.min(a[k], b[k], c[k]) - R - o[k]) / h))), i1 = [0, 1, 2].map((k) => Math.min(D[k] - 2, Math.floor((Math.max(a[k], b[k], c[k]) + R - o[k]) / h)));
    const d00 = dot(ab, ab), d01 = dot(ab, ac), d11 = dot(ac, ac), den = d00 * d11 - d01 * d01;
    for (let z = i0[2]; z <= i1[2]; z++) for (let y = i0[1]; y <= i1[1]; y++) for (let x = i0[0]; x <= i1[0]; x++) {
      const vx = o[0] + x * h - a[0], vy = o[1] + y * h - a[1], vz = o[2] + z * h - a[2], pd = vx * n[0] + vy * n[1] + vz * n[2]; if (pd > R || pd < -R) continue;
      const d20 = vx * ab[0] + vy * ab[1] + vz * ab[2], d21 = vx * ac[0] + vy * ac[1] + vz * ac[2]; let s = (d11 * d20 - d01 * d21) / den, t = (d00 * d21 - d01 * d20) / den;
      if (s < 0 || t < 0 || s + t > 1) { // nearest point on the rim
        const t1 = clamp(d20 / d00, 0, 1), t2 = clamp(d21 / d11, 0, 1), t3 = clamp(((vx - ab[0]) * bc[0] + (vy - ab[1]) * bc[1] + (vz - ab[2]) * bc[2]) / dot(bc, bc), 0, 1), e1 = (vx - ab[0] * t1) ** 2 + (vy - ab[1] * t1) ** 2 + (vz - ab[2] * t1) ** 2, e2 = (vx - ac[0] * t2) ** 2 + (vy - ac[1] * t2) ** 2 + (vz - ac[2] * t2) ** 2, e3 = (vx - ab[0] - bc[0] * t3) ** 2 + (vy - ab[1] - bc[1] * t3) ** 2 + (vz - ab[2] - bc[2] * t3) ** 2;
        if (e1 <= e2 && e1 <= e3) { s = t1; t = 0; } else if (e2 <= e3) { s = 0; t = t2; } else { s = 1 - t3; t = t3; }
      }
      const dx = vx - ab[0] * s - ac[0] * t, dy = vy - ab[1] * s - ac[1] * t, dz = vz - ab[2] * s - ac[2] * t, dd = Math.sqrt(dx * dx + dy * dy + dz * dz); if (dd > R) continue;
      // Beside an edge the steeper of the two faces decides the side: it is the one that really looks this way.
      const g0 = x + X * y + Y * z, was = F[g0], lean = Math.abs(pd) / (dd + 1e-9), score = dd + (1 - lean) * 0.02 * h; if (was !== NONE && Math.abs(was) <= score) continue;
      F[g0] = (pd * turn >= 0 ? 1 : -1) * Math.max(score, 1e-5); if (C) for (let k = 0; k < 3; k++) C[g0 * 3 + k] = rgb![i + k] * (1 - s - t) + rgb![i + 3 + k] * s + rgb![i + 6 + k] * t;
    }
  }
  // Away from the surface only filled or not filled counts. Softened, so that cut sides come out smooth.
  let S = Uint8Array.from(B, (v) => v * 240); for (let go = 0; go < 2; go++) for (const q of [1, X, Y]) { const T = new Uint8Array(N); for (let i = q; i < N - q; i++) T[i] = (S[i - q] + 2 * S[i] + S[i + q] + 2) >> 2; S = T; }
  const flag = new Uint8Array(C ? N : 0);
  for (let z = 1; z < D[2] - 1; z++) for (let y = 1; y < D[1] - 1; y++) for (let x = 1; x < X - 1; x++) {
    const i = x + X * y + Y * z, d = F[i]; if (d === NONE) { F[i] = ((120 - S[i]) / 120) * 1.6 * h; continue; } if (C) flag[i] = 1;
    const v: V3 = [o[0] + x * h, o[1] + y * h, o[2] + z * h], e = sub(v, on(v)), l = len(e) || 1, k = (2.2 * h) / l, j = cellAt(clamp(v[0] + e[0] * k, o[0], o[0] + (X - 1) * h), clamp(v[1] + e[1] * k, o[1], o[1] + (D[1] - 1) * h), clamp(v[2] + e[2] * k, o[2], o[2] + (D[2] - 1) * h));
    if (B[j] || S[i] > 205) F[i] = -Math.max(Math.abs(d), 0.5 * h); else if (S[i] < 42) F[i] = Math.max(Math.abs(d), 0.35 * h); // far from the filled edge a stray face has no say
  }
  for (let i = 0; i < N; i++) if (F[i] === NONE) F[i] = 1.6 * h;
  return { ...nets(F, D, o, h, C, flag), cell: h };
}
/** Skin of a field of distances, one point per cell that the surface passes through. */
function nets(F: Float32Array, D: number[], o: number[], h: number, C?: Uint8Array, flag?: Uint8Array): { pos: Float32Array; idx: Uint32Array; rgb?: Uint8Array } {
  const X = D[0], Y = X * D[1], pos: number[] = [], idx: number[] = [], col: number[] = []; let was = new Int32Array(Y).fill(-1), now = new Int32Array(Y).fill(-1);
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], O = [0, 1, X, X + 1, Y, Y + 1, Y + X, Y + X + 1], val = new Float32Array(8);
  const quad = (a: number, b: number, c: number, d: number, turn: boolean) => { if (turn) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let z = 0; z < D[2] - 1; z++) {
    now.fill(-1);
    for (let y = 0; y < D[1] - 1; y++) for (let x = 0; x < X - 1; x++) {
      const i = x + X * y + Y * z; let m = 0; for (let k = 0; k < 8; k++) if ((val[k] = F[i + O[k]]) < 0) m |= 1 << k; if (m === 0 || m === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0; for (const [a, b] of E) { const s = val[a] < 0, t = val[b] < 0; if (s === t) continue; const u = val[a] / (val[a] - val[b]); sx += (a & 1) + ((b & 1) - (a & 1)) * u; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * u; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * u; n++; }
      const v = pos.length / 3; now[x + X * y] = v; pos.push(o[0] + (x + sx / n) * h, o[1] + (y + sy / n) * h, o[2] + (z + sz / n) * h);
      if (C) { let b = -1, d = 9e9; for (let k = 0; k < 8; k++) if (flag![i + O[k]] && Math.abs(val[k]) < d) { d = Math.abs(val[k]); b = i + O[k]; } if (b < 0) col.push(38, 42, 44); else col.push(C[b * 3], C[b * 3 + 1], C[b * 3 + 2]); }
      const s0 = val[0] < 0;
      if (y > 0 && z > 0 && s0 !== val[1] < 0) quad(was[x + X * (y - 1)], was[x + X * y], v, now[x + X * (y - 1)], !s0);
      if (x > 0 && z > 0 && s0 !== val[2] < 0) quad(was[x - 1 + X * y], now[x - 1 + X * y], v, was[x + X * y], !s0);
      if (x > 0 && y > 0 && s0 !== val[4] < 0) quad(now[x - 1 + X * (y - 1)], now[x + X * (y - 1)], v, now[x - 1 + X * y], !s0);
    }
    [was, now] = [now, was];
  }
  // Only the big solid counts: closed pockets inside and crumbs are dropped.
  const nv = pos.length / 3, up = new Int32Array(nv).map((_, i) => i), root = (i: number) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }; for (let i = 0; i < idx.length; i += 3) { const a = root(idx[i]); for (const q of [idx[i + 1], idx[i + 2]]) { const b = root(q); if (b !== a) up[b] = a; } }
  const vol = new Map<number, number>(); for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], r = root(idx[i]); vol.set(r, (vol.get(r) ?? 0) + (pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) + pos[a + 1] * (pos[b + 2] * pos[c] - pos[b] * pos[c + 2]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])) / 6); }
  const most = Math.max(0, ...vol.values()), to = new Int32Array(nv).fill(-1), P: number[] = [], K: number[] = [], I: number[] = [];
  for (let i = 0; i < idx.length; i++) { const v = idx[i]; if ((vol.get(root(v)) ?? 0) < Math.max(300, most * 0.02)) continue; if (to[v] < 0) { to[v] = P.length / 3; P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); if (C) K.push(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]); } I.push(to[v]); }
  return { pos: Float32Array.from(P), idx: Uint32Array.from(I), ...(C ? { rgb: Uint8Array.from(K) } : {}) };
}

/** One fitted piece as a solid that can be hollowed, around its own middle, and where that middle is. */
export function solidPiece(p: Float32Array, line: V3[], id: string, name: string, most = 6e6): { raw: Raw; middle: V3; /** Size of the cells it was made from, mm. */ cell: number } {
  const s = fillTo(p, undefined, line, most); if (s.idx.length < 300) throw new Error('There is too little surface here to make a piece of.');
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (let i = 0; i < s.pos.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], s.pos[i]); hi[k] = Math.max(hi[k], s.pos[i]); }
  return { raw: prepare(id, name, s.pos, s.idx, s.rgb), middle: lo.map((v, k) => (v + hi[k]) / 2) as V3, cell: s.cell };
}
