import type { Manifold } from 'manifold-3d';
import { type Rig, type SegId, solvePose, planted, POSES } from './body';
import { prepare, type Raw, TURNS } from './import';
import { plainPlate } from './parts';
import type { FileRef, PartId, Recipe } from './recipe';
import type { MF } from './solid';
import { look } from './build';
import type { Solid } from './patch';
import { clamp, type V3 } from './vec';

/**
 * Sculpts from a generator or a modelling program are solid lumps, or shells as thick as they happen to be. This turns
 * one into something to put on: right size, in place, with the shape of the body plus padding taken out. The outside
 * is not touched, so all detail stays.
 */
export type Seat = Pick<FileRef, 'rot' | 'unit' | 'size' | 'pos' | 'flip'>;
type Box = { lo: V3; hi: V3 };
const boxOf = (p: ArrayLike<number>): Box => { const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { if (p[i + k] < lo[k]) lo[k] = p[i + k]; if (p[i + k] > hi[k]) hi[k] = p[i + k]; } return { lo, hi }; };
const mid = (b: Box) => b.lo.map((v, k) => (v + b.hi[k]) / 2) as V3;
/** Room between skin and plate, the same everywhere in the app. */
export const padOf = (r: Recipe, id: PartId, room: number) => r.pad * (id === 'helm' ? 1 : 0.85) + (id === 'helm' ? 4 : 0) + room;

/** Pieces that wrap a limb, with the part of the body inside them. */
export const TUBE: Partial<Record<PartId, SegId>> = { helm: 'helm', gorget: 'torso', chest: 'torso', back: 'torso', abdomen: 'torso', belt: 'torso', upperarm: 'arm', forearm: 'fore', thigh: 'thigh', shin: 'shin' };
/** Which body parts can be in the way of a piece, as skin and the bone that carries it. */
export const NEAR: Partial<Record<PartId, [SegId, string][]>> = {
  pauldron: [['arm', 'armL'], ['torso', 'chest']], elbow: [['arm', 'armL'], ['fore', 'foreL']], hand: [['hand', 'handL'], ['fore', 'foreL']], tasset: [['thigh', 'thighL'], ['torso', 'torso']], knee: [['thigh', 'thighL'], ['shin', 'shinL']], boot: [['foot', 'footL'], ['shin', 'shinL']],
};

/** How full a mesh is: a shell takes up a few percent of its box, a lump about half. */
export function fullness(raw: Pick<Raw, 'pos' | 'idx'>): number {
  const { pos: p, idx } = raw, b = boxOf(p); let v = 0;
  for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, c = idx[i + 1] * 3, d = idx[i + 2] * 3; v += p[a] * (p[c + 1] * p[d + 2] - p[c + 2] * p[d + 1]) + p[a + 1] * (p[c + 2] * p[d] - p[c] * p[d + 2]) + p[a + 2] * (p[c] * p[d + 1] - p[c + 1] * p[d]); }
  return Math.abs(v / 6) / b.lo.reduce((a, l, k) => a * Math.max(1e-6, b.hi[k] - l), 1);
}
export const isLump = (raw: Raw) => fullness(raw) > 0.24;

/** Points of a seated file, in the frame of the bone that carries the piece. Without a middle it lands on the blank plate. */
export function seated(raw: Raw, s: Seat, plate: Solid): Float32Array {
  const n = raw.pos.length / 3, p = new Float32Array(n * 3), R = TURNS[s.rot] ?? TURNS[0], u = s.unit * s.size, f = s.flip ? -1 : 1;
  for (let i = 0; i < n; i++) { const x = raw.pos[i * 3] * f, y = raw.pos[i * 3 + 1], z = raw.pos[i * 3 + 2]; for (let k = 0; k < 3; k++) p[i * 3 + k] = (R[k * 3] * x + R[k * 3 + 1] * y + R[k * 3 + 2] * z) * u; }
  const a = mid(boxOf(p)), b = mid(boxOf(plate.pos));
  for (let i = 0; i < n * 3; i++) p[i] += b[i % 3] - a[i % 3] + s.pos[i % 3];
  return p;
}

/** Size and place at which a solid sculpt clears the body, starting from the way it was turned. */
export function sitLump(raw: Raw, rig: Rig, r: Recipe, id: PartId, rot: number, flip: boolean, plate = plainPlate(rig, r, id)): Seat {
  const step = Math.max(1, Math.floor(raw.pos.length / 3 / 40000)), few = new Float32Array(Math.ceil(raw.pos.length / 3 / step) * 3);
  for (let i = 0, j = 0; i < raw.pos.length / 3; i += step, j++) for (let k = 0; k < 3; k++) few[j * 3 + k] = raw.pos[i * 3 + k];
  const full = boxOf(raw.pos); few.set(full.lo, 0); if (few.length > 5) few.set(full.hi, 3); // keeps the box exact
  const lite = { ...raw, pos: few } as Raw, size = (b: Box) => b.hi.map((v, k) => v - b.lo[k]), at0 = size(boxOf(seated(lite, { rot, unit: 1, size: 1, pos: [0, 0, 0], flip }, plate))), want = size(boxOf(plate.pos));
  // Ornaments make a sculpt wider than the plate below it, so height counts double.
  let s = Math.exp((Math.log(want[0] / at0[0]) + 2 * Math.log(want[1] / at0[1]) + Math.log(want[2] / at0[2])) / 4); const pos: V3 = [0, 0, 0], seg = TUBE[id] ? rig.seg[TUBE[id]!] : null;
  if (seg) {
    const pad = padOf(r, id, 0) + r.wall * 1.15, NL = 18, NA = 36;
    for (let it = 0; it < 16; it++) {
      const p = seated(lite, { rot, unit: 1, size: s, pos, flip }, plate), b = boxOf(p), far = new Float32Array(NL * NA).fill(NaN);
      if (id === 'helm') { const roof = rig.headH + pad; pos[1] += clamp(roof + 6 - b.hi[1], -4, 30) * (b.hi[1] < roof + 6 ? 1 : 0); }
      for (let i = 0; i < p.length; i += 3) { const y = p[i + 1], g = seg.at(y), dx = p[i] - g.cx, dz = p[i + 2] - g.cz, l = Math.floor(((y - b.lo[1]) / (b.hi[1] - b.lo[1] + 1e-6)) * NL), a = ((Math.round((Math.atan2(dx, dz) / (Math.PI * 2)) * NA) % NA) + NA) % NA, q = Math.hypot(dx, dz), j = l * NA + a; if (!(far[j] >= q)) far[j] = q; }
      const gap: number[] = [], sx = [0, 0], sz = [0, 0]; let seen = 0, all = 0;
      for (let l = 1; l < NL - 1; l++) { const y = b.lo[1] + ((l + 0.5) / NL) * (b.hi[1] - b.lo[1]); if (id === 'helm' && (y > rig.headH * 0.72 || y < rig.headH * 0.1)) continue; for (let a = 0; a < NA; a++) { all++; const q = far[l * NA + a]; if (!(q > 0)) continue; seen++; const th = (a / NA) * Math.PI * 2, k = seg.point(y, th), g = seg.at(y), e = q - Math.hypot(k[0] - g.cx, k[2] - g.cz) - pad; gap.push(e); const x = Math.sin(th), z = Math.cos(th); if (Math.abs(x) > 0.7) { sx[x > 0 ? 0 : 1] += Math.min(e, 25); } if (Math.abs(z) > 0.7) { sz[z > 0 ? 0 : 1] += Math.min(e, 25); } } }
      if (gap.length < 12) break; gap.sort((x, y) => x - y); const tight = gap[Math.floor(gap.length * 0.07)], round = seen / all > 0.8, w = Math.max(60, want[0]);
      if (round) { const n = gap.length / 4; pos[0] = clamp(pos[0] - clamp((sx[0] - sx[1]) / n / 2, -8, 8), -60, 60); pos[2] = clamp(pos[2] - clamp((sz[0] - sz[1]) / n / 2, -8, 8), -60, 60); s = clamp(s * (1 - clamp(tight / w, -0.05, 0.03)), 1e-6, 1e9); } else {
        const out = id === 'back' ? -1 : 1; pos[2] = clamp(pos[2] - out * clamp(tight, -12, 12) * 0.8, -120, 120);
      }
      if (Math.abs(tight) < 0.6 && it > 4) break;
    }
  } else s *= 1.06;
  return { rot, unit: 1, size: s, pos, flip };
}

const tube = (mf: MF, rings: V3[][]): Manifold => {
  const n = rings[0].length, m = rings.length, pos: number[] = [], tri: number[] = [];
  for (const r of rings) for (const p of r) pos.push(...p);
  for (const r of [rings[0], rings[m - 1]]) pos.push(...([0, 1, 2].map((k) => r.reduce((a, p) => a + p[k], 0) / n)));
  for (let i = 0; i < m - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n; tri.push(a, b, d, a, d, c); }
  for (let j = 0; j < n; j++) tri.push(n * m, (j + 1) % n, j, n * m + 1, (m - 1) * n + j, (m - 1) * n + ((j + 1) % n));
  return new mf.Manifold(new mf.Mesh({ numProp: 3, vertProperties: new Float32Array(pos), triVerts: new Uint32Array(tri) }));
};
/** The body with padding around it, as the solid that has to be free inside a piece. */
function bodyCore(mf: MF, rig: Rig, id: PartId, pad: number, box: Box, way = true): Manifold {
  const NA = 64, ring = (id2: SegId, y: number, th: number, g: number): V3 => { const q = rig.seg[id2].point(y, th), c = rig.seg[id2].at(y), x = q[0] - c.cx, z = q[2] - c.cz, l = Math.hypot(x, z) || 1; return [q[0] + (x / l) * g, q[1], q[2] + (z / l) * g]; };
  if (TUBE[id]) {
    const helm = id === 'helm', bare = helm && !way, sid = bare ? 'head' : TUBE[id]!, seg = rig.seg[sid], y0 = bare ? seg.y0 - pad * 0.5 : box.lo[1] - 30, y1 = helm ? rig.headH * 0.995 : box.hi[1] + 30, NR = 56, rings: V3[][] = [];
    for (let i = 0; i <= NR; i++) { const y = helm && i > NR - 22 ? y1 - (y1 - rig.headH * 0.62) * (1 - Math.sin(((i - (NR - 22)) / 22) * (Math.PI / 2))) : y0 + ((helm ? rig.headH * 0.62 : y1) - y0) * (i / (helm ? NR - 22 : NR)); rings.push(Array.from({ length: NA }, (_, j) => ring(sid, y, (j / NA) * Math.PI * 2, pad))); }
    if (helm) {
      // A helmet goes on from above, so nothing below the widest part of the head may be narrower than that part.
      if (!bare) for (let i = NR - 1; i >= 0; i--) { const a = rings[i], b = rings[i + 1], c = seg.at(rig.headH * 0.5); for (let j = 0; j < NA; j++) { const ra = Math.hypot(a[j][0] - c.cx, a[j][2] - c.cz), rb = Math.hypot(b[j][0] - c.cx, b[j][2] - c.cz); if (i < NR - 14 && ra < rb) { a[j][0] = b[j][0]; a[j][2] = b[j][2]; } } }
      const top = rings[NR]; rings.push(top.map((p) => [seg.at(y1).cx + (p[0] - seg.at(y1).cx) * 0.6, rig.headH + pad * 0.8, seg.at(y1).cz + (p[2] - seg.at(y1).cz) * 0.6] as V3), top.map((p) => [seg.at(y1).cx + (p[0] - seg.at(y1).cx) * 0.25, rig.headH + pad, seg.at(y1).cz + (p[2] - seg.at(y1).cz) * 0.25] as V3));
    }
    if (!bare) return tube(mf, rings);
    // Only the head and neck themselves: a helmet that closes under the chin opens in halves instead.
    const top = rig.seg.torso.y1, L = top / 1.19, dz = rig.joint.head[2], y2 = rig.headH * 0.3, y3 = Math.min(box.lo[1] - 30, -40), column = Array.from({ length: 13 }, (_, i) => { const y = y3 + ((y2 - y3) * i) / 12; return Array.from({ length: NA }, (_, j): V3 => { const q = ring('torso', clamp(rig.joint.head[1] + y, L * 1.04, top), (j / NA) * Math.PI * 2, pad); return [q[0], y, q[2] - dz]; }); }), a = tube(mf, rings), b = tube(mf, column), u = a.add(b); a.delete(); b.delete(); return u;
  }
  // Joints and hands: every body part nearby, brought into the frame of this piece as the wearer stands.
  const M = solvePose(rig, planted(rig, POSES.stand)) as Record<string, ArrayLike<number>>, bone = BONE[id]!, inv = invert(M[bone]); let out = null as Manifold | null;
  for (const [sid, b] of NEAR[id] ?? []) {
    const seg = rig.seg[sid], m = mul(inv, M[b]), over = sid === 'hand' || sid === 'foot' ? 0 : 6, rings: V3[][] = [], n = 40;
    for (let i = 0; i <= n; i++) { const y = seg.y0 - over + (seg.y1 - seg.y0 + 2 * over) * (i / n), end = i === 0 || i === n; rings.push(Array.from({ length: NA }, (_, j) => { const p = ring(sid, clamp(y, seg.y0, seg.y1), (j / NA) * Math.PI * 2, end ? pad * 0.4 : pad); return app(m, [p[0], end ? y + (i ? pad * 0.8 : -pad * 0.8) : y, p[2]]); })); }
    const t = tube(mf, rings); if (out) { const u = out.add(t); out.delete(); t.delete(); out = u; } else out = t;
  }
  return out!;
}
const BONE: Partial<Record<PartId, string>> = { pauldron: 'clavL', elbow: 'elbowL', hand: 'handL', tasset: 'tassetL', knee: 'kneeL', boot: 'footL' };
const app = (m: number[], p: V3): V3 => [0, 1, 2].map((r) => m[r] * p[0] + m[r + 4] * p[1] + m[r + 8] * p[2] + m[r + 12]) as V3;
const mul = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from({ length: 16 }, (_, i) => { const r = i % 4, c = i - r; return a[r] * b[c] + a[r + 4] * b[c + 1] + a[r + 8] * b[c + 2] + a[r + 12] * b[c + 3]; });
/** Inverse of a move without stretch. */
const invert = (m: ArrayLike<number>) => { const t = [m[12], m[13], m[14]], o = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1]; for (let r = 0; r < 3; r++) o[12 + r] = -(m[r * 4] * t[0] + m[r * 4 + 1] * t[1] + m[r * 4 + 2] * t[2]); return o; };

interface Field { h: number; dim: number[]; o: number[]; full: Uint8Array }
/** Which small cubes lie inside a mesh, by majority of three directions, so a few holes do not matter. */
function voxels(p: Float32Array, idx: Uint32Array, h: number): Field {
  const b = boxOf(p), dim = b.hi.map((v, k) => Math.ceil((v - b.lo[k]) / h) + 7), o = b.lo.map((v) => v - 3 * h), N = dim[0] * dim[1] * dim[2], vote = new Uint8Array(N), E = 0.0137; // off-centre, so rays do not run along edges
  for (let ax = 0; ax < 3; ax++) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, hits = new Map<number, number[]>(), step = [1, dim[0], dim[0] * dim[1]];
    for (let i = 0; i < idx.length; i += 3) {
      const A = idx[i] * 3, B = idx[i + 1] * 3, C = idx[i + 2] * 3, au = (p[A + u] - o[u]) / h, av = (p[A + v] - o[v]) / h, bu = (p[B + u] - o[u]) / h, bv = (p[B + v] - o[v]) / h, cu = (p[C + u] - o[u]) / h, cv = (p[C + v] - o[v]) / h, det = (bu - au) * (cv - av) - (cu - au) * (bv - av); if (Math.abs(det) < 1e-12) continue;
      for (let x = Math.ceil(Math.min(au, bu, cu) - E); x <= Math.max(au, bu, cu) - E; x++) for (let y = Math.ceil(Math.min(av, bv, cv) - E); y <= Math.max(av, bv, cv) - E; y++) {
        const X = x + E - au, Y = y + E - av, q = (X * (cv - av) - (cu - au) * Y) / det, t = ((bu - au) * Y - X * (bv - av)) / det; if (q < 0 || t < 0 || q + t > 1) continue;
        const w = (p[A + ax] + (p[B + ax] - p[A + ax]) * q + (p[C + ax] - p[A + ax]) * t - o[ax]) / h, k = x + y * dim[u], l = hits.get(k); if (l) l.push(w, Math.sign(det)); else hits.set(k, [w, Math.sign(det)]);
      }
    }
    for (const [k, l] of hits) {
      const q: [number, number][] = []; for (let i = 0; i < l.length; i += 2) q.push([l[i], l[i + 1]]); q.sort((x, y) => x[0] - y[0]);
      const base = (k % dim[u]) * step[u] + Math.floor(k / dim[u]) * step[v]; let turns = 0;
      for (let i = 0; i < q.length - 1; i++) { turns += q[i][1]; if (turns !== 0) for (let w = Math.ceil(q[i][0]); w < q[i + 1][0]; w++) vote[base + w * step[ax]]++; }
    }
  }
  for (let i = 0; i < N; i++) vote[i] = vote[i] >= 2 ? 1 : 0;
  return { h, dim, o, full: vote };
}
/** Smooth lookup in a field of numbers on the same grid. */
const lookup = (f: Float32Array, { h, dim, o }: Field) => (q: Readonly<[number, number, number]>) => {
  const x = clamp((q[0] - o[0]) / h, 0, dim[0] - 1.001), y = clamp((q[1] - o[1]) / h, 0, dim[1] - 1.001), z = clamp((q[2] - o[2]) / h, 0, dim[2] - 1.001), i = x | 0, j = y | 0, k = z | 0, a = x - i, c = y - j, d = z - k, X = dim[0], Y = dim[0] * dim[1], n = i + X * j + Y * k, l = (m: number) => f[m] * (1 - a) + f[m + 1] * a;
  return (l(n) * (1 - c) + l(n + X) * c) * (1 - d) + (l(n + Y) * (1 - c) + l(n + Y + X) * c) * d;
};
const blur = (f: Float32Array, dim: number[]) => { for (const s of [1, dim[0], dim[0] * dim[1]]) { const g = new Float32Array(f.length); for (let i = s; i < f.length - s; i++) g[i] = f[i] * 0.5 + (f[i - s] + f[i + s]) * 0.25; f = g; } return f; };
const surface = (mf: MF, F: Field, f: Float32Array, level: number, edge: number) => { const at = lookup(f, F); return mf.Manifold.levelSet(((q: Readonly<[number, number, number]>) => at(q) - level) as never, { min: F.o as V3, max: F.o.map((q, k) => q + (F.dim[k] - 1) * F.h) as V3 }, edge, 0); };

/** Rebuilds a leaky or tangled mesh as one closed skin. Loses detail below about a millimetre, so only used when needed. */
export function reskin(mf: MF, p: Float32Array, idx: Uint32Array): Manifold {
  const b = boxOf(p), F = voxels(p, idx, Math.max(0.8, Math.max(...b.hi.map((v, k) => v - b.lo[k])) / 230));
  return surface(mf, F, blur(Float32Array.from(F.full), F.dim), 0.5, F.h * 1.15);
}
/** The part of a solid that lies deeper than `wall` below its surface. */
function deep(mf: MF, p: Float32Array, idx: Uint32Array, wall: number): Manifold | null {
  const b = boxOf(p), F = voxels(p, idx, Math.max(1.3, Math.max(...b.hi.map((v, k) => v - b.lo[k])) / 175)), { dim, h } = F, f = Float32Array.from(F.full, (v) => (v ? 1e6 : 0)), most = Math.max(...dim), g = new Float64Array(most), v = new Int32Array(most), z = new Float64Array(most + 1);
  // Exact distance to the nearest empty cube, one direction after the other.
  for (let ax = 0; ax < 3; ax++) {
    const st = [1, dim[0], dim[0] * dim[1]], n = dim[ax], u = (ax + 1) % 3, w = (ax + 2) % 3;
    for (let a = 0; a < dim[u]; a++) for (let c = 0; c < dim[w]; c++) {
      const base = a * st[u] + c * st[w]; for (let i = 0; i < n; i++) g[i] = f[base + i * st[ax]];
      let k = 0; v[0] = 0; z[0] = -1e12; z[1] = 1e12;
      for (let q = 1; q < n; q++) { let s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); while (s <= z[k]) { k--; s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); } k++; v[k] = q; z[k] = s; z[k + 1] = 1e12; }
      k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; f[base + q * st[ax]] = (q - v[k]) ** 2 + g[v[k]]; }
    }
  }
  let any = false; for (let i = 0; i < f.length; i++) { f[i] = (Math.sqrt(f[i]) - 0.5) * h; if (f[i] > wall + h) any = true; }
  return any ? surface(mf, F, blur(f, dim), wall, h * 1.4) : null;
}

export interface Worn { raw: Raw; /** Eye openings that were added because the wearer could not see out. */ eyes?: NonNullable<FileRef['from']>['eyes']; /** Nudge that puts the result exactly where it was carved, and the size it was carved at. */ pos: V3; size: number; report: { rebuilt: boolean; pierced: number; /** The body shows through where the piece should cover it. */ pokes: boolean; /** Closes around the neck: it only goes on when it opens. */ narrow: boolean; crumbs: number; grams: number } }
/** Takes the body out of a sculpt, and whatever is thicker than a wall needs to be. With `grow` it may get larger until the body no longer pokes through. */
export function wearable(mf: MF, rig: Rig, r: Recipe, id: PartId, raw: Raw, seat0: Seat, o: { room: number; wall: number; grow?: boolean; /** Covers only some sides on purpose, so skin beside it is not a mistake. */ open?: boolean; eyes?: NonNullable<FileRef['from']>['eyes']; /** Triangles that say less than this many mm are joined at the end. */ tidy?: number }, name: string, newId: string): Worn {
  const plate = plainPlate(rig, r, id), idx = raw.idx.slice(), pad = padOf(r, id, o.room), old: Manifold[] = [], t = <T extends Manifold>(m: T) => { old.push(m); return m; };
  if (seat0.flip) for (let i = 0; i < idx.length; i += 3) { const q = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = q; }
  let seat = seat0, p = seated(raw, seat, plate), S: Manifold | null = null, rebuilt = false, pierced = 0, core!: Manifold;
  if (raw.open === 0) { try { const m = t(new mf.Manifold(new mf.Mesh({ numProp: 3, vertProperties: p, triVerts: idx }))); if (m.status() === 'NoError' && m.volume() > 0) S = m; } catch { /* tangled, rebuilt below */ } }
  if (!S) { S = t(reskin(mf, p, idx)); rebuilt = true; }
  for (let go = 0; ; go++) {
    const bx = S.boundingBox(); core = t(bodyCore(mf, rig, id, pad, { lo: [...bx.min] as V3, hi: [...bx.max] as V3 }, !o.open)); if (core.status() !== 'NoError') throw new Error('The body could not be taken out of this piece.');
    if (o.open) break;
    // Share of the body that sticks out through the sculpt between its own top and bottom, not counting open sides.
    const sz = bx.max.map((v, k) => v - bx.min[k]), slab = t(t(mf.Manifold.cube([sz[0], sz[1] * 0.6, sz[2]], false)).translate([bx.min[0], bx.min[1] + sz[1] * 0.2, bx.min[2]])), inside = t(core.intersect(slab)), front = TUBE[id] ? inside : t(inside.trimByPlane(...FACE(id, plate))), free = t(front.subtract(S));
    pierced = front.volume() > 1 ? clamp(free.volume() / front.volume(), 0, 1) : 0;
    if (!o.grow || pierced < 0.006 || go >= 5) break;
    const c = mid(boxOf(plate.pos)), k = 1 + clamp(Math.cbrt(pierced) * 0.12, 0.02, 0.08); seat = { ...seat, size: seat.size * k };
    S = t(S.warp((v) => { for (let e = 0; e < 3; e++) v[e] = c[e] + seat.pos[e] + (v[e] - c[e] - seat.pos[e]) * k; })); p = seated(raw, seat, plate);
  }
  const g0 = S.getMesh(), P0 = plainPos(g0), pit = deep(mf, P0, g0.triVerts, o.wall); let cut = t(S.subtract(core));
  // Where a deep dent lets the body show, a thin layer closes it from the inside. Not near the open ends.
  let mend = -1;
  if (TUBE[id] && pierced < 0.12) {
    const bx = S.boundingBox(), h = bx.max[1] - bx.min[1], c = mid({ lo: [...bx.min] as V3, hi: [...bx.max] as V3 }), more = t(bodyCore(mf, rig, id, pad + Math.min(3, o.wall * 0.7), { lo: [...bx.min] as V3, hi: [...bx.max] as V3 }, !o.open)), wide = t(S.warp((v) => { v[0] = c[0] + (v[0] - c[0]) * 1.07; v[2] = c[2] + (v[2] - c[2]) * 1.07; if (id === 'helm' && v[1] > c[1]) v[1] = c[1] + (v[1] - c[1]) * 1.07; })), [lo, hi] = id === 'helm' ? [0.26, 1.2] : [0.14, 0.9], band = t(t(mf.Manifold.cube([2000, h * (hi - lo), 2000], true)).translate([c[0], bx.min[1] + (h * (hi + lo)) / 2, c[2]]));
    const layer = t(t(t(more.intersect(band)).intersect(wide)).subtract(core)), skin = t(layer.asOriginal()); if (skin.volume() > 1) { mend = skin.originalID(); cut = t(cut.add(skin)); }
  }
  if (pit) { t(pit); const holes = pit.decompose(); for (const q of holes) { t(q); const touch = t(q.intersect(core)); if (touch.volume() > Math.min(400, q.volume() * 0.02)) cut = t(cut.subtract(q)); } } // a pocket that does not reach the inside stays solid, or it would trap support
  let eyes = o.eyes; if (id === 'helm' && o.open && !eyes && look(cut, rig).ahead < 0.25) eyes = { two: true, y: -2, h: 26, w: 50 }; if (id === 'helm' && eyes) cut = t(cut.subtract(t(eyeHoles(mf, rig, plate, eyes))));
  const parts = cut.decompose().map(t), vol = parts.map((m) => m.volume()), total = vol.reduce((a, v) => a + v, 0); if (!(total > 500)) throw new Error('Nothing is left of this piece at this size. Make it larger.');
  const most = Math.max(...vol), keep = parts.filter((_, i) => vol[i] > most * 0.02 && vol[i] > 60), whole = keep.length > 1 ? t(mf.Manifold.union(keep)) : keep[0], out = o.tidy ? t(whole.simplify(o.tidy)) : whole, g = out.getMesh(), tri = plainPos(g);
  const rgb = raw.rgb ? tint(p, raw.rgb, tri, mend < 0 ? undefined : pointsOf(g, mend)) : undefined, nr = prepare(newId, name, tri, g.triVerts, rgb), c = mid(boxOf(tri)), m0 = mid(boxOf(plate.pos));
  let narrow = false; if (id === 'helm' && o.open && out.boundingBox().min[2] < -rig.headH * 0.2) { const bx = out.boundingBox(), // a mask that leaves the back free needs no opening
      way = t(bodyCore(mf, rig, id, padOf(r, id, 0) * 0.4, { lo: [...bx.min] as V3, hi: [...bx.max] as V3 })); narrow = t(out.intersect(way)).volume() > 1500; }
  for (const m of old) m.delete();
  return { raw: nr, ...(eyes && !o.eyes ? { eyes } : {}), pos: c.map((v, k) => v - m0[k]) as V3, size: seat.size, report: { rebuilt, pierced, pokes: pierced > (TUBE[id] ? 0.02 : 0.08), narrow, crumbs: parts.length - keep.length, grams: Math.round(total * 1.24e-3) } };
}
/** Points of the triangles that came from one of the solids that went into a mesh. */
function pointsOf(g: { triVerts: Uint32Array; vertProperties: Float32Array; numProp: number; runIndex?: Uint32Array; runOriginalID?: Uint32Array }, id: number): Uint8Array {
  const out = new Uint8Array(g.vertProperties.length / g.numProp), run = g.runIndex, own = g.runOriginalID; if (run && own) for (let i = 0; i < own.length; i++) if (own[i] === id) for (let k = run[i]; k < run[i + 1]; k++) out[g.triVerts[k]] = 1; return out;
}
/** Openings through the front of a helmet, at the height of the wearer's own eyes. */
function eyeHoles(mf: MF, rig: Rig, plate: Solid, e: { two: boolean; y: number; h: number; w: number }): Manifold {
  const c = mid(boxOf(plate.pos)), k = rig.headH / 230, y = rig.headH * 0.471 + e.y, half = Math.max(0, e.w - e.h) / 2, bits: Manifold[] = [];
  const hole = (x: number) => { const l = [-1, 1].map((s) => { const a = mf.Manifold.cylinder(400, e.h / 2, e.h / 2, 40), b = a.translate([c[0] + x + s * half, y, c[2]]); a.delete(); return b; }), h = mf.Manifold.hull(l); for (const q of l) q.delete(); bits.push(h); };
  if (e.two) { hole(-32 * k); hole(32 * k); } else hole(0);
  const out = mf.Manifold.union(bits); for (const q of bits) q.delete(); return out;
}
const plainPos = (g: { vertProperties: Float32Array; numProp: number }) => { if (g.numProp === 3) return g.vertProperties; const n = g.vertProperties.length / g.numProp, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = g.vertProperties[i * g.numProp + k]; return p; };
/** Outer half of a dome piece: the side that has to cover the joint. */
const FACE = (_id: PartId, plate: Solid): [V3, number] => {
  // The average outward direction of the blank plate, weighted by its surface.
  const n: V3 = [0, 0, 0], g = plate.grid; if (g) for (let i = 0; i < g.nrm.length; i++) n[i % 3] += g.nrm[i]; const l = Math.hypot(...n) || 1, d = n.map((v) => v / l) as V3, p = plate.pos; let lo = 1e9, hi = -1e9; for (let i = 0; i < p.length; i += 3) { const q = p[i] * d[0] + p[i + 1] * d[1] + p[i + 2] * d[2]; lo = Math.min(lo, q); hi = Math.max(hi, q); }
  return [d, lo + (hi - lo) * 0.35];
};

/** Colours for the new surface from the nearest point of the old one. What was cut fresh gets a dark lining. */
export function tint(from: Float32Array, rgb: Uint8Array, to: Float32Array, far?: Uint8Array): Uint8Array {
  const h = 1.6, key = (x: number, y: number, z: number) => (Math.floor(x / h) * 73856093) ^ (Math.floor(y / h) * 19349663) ^ (Math.floor(z / h) * 83492791), grid = new Map<number, number>(), next = new Int32Array(from.length / 3).fill(-1), out = new Uint8Array(to.length);
  for (let i = 0; i < from.length / 3; i++) { const k = key(from[i * 3], from[i * 3 + 1], from[i * 3 + 2]), o = grid.get(k); if (o !== undefined) next[i] = o; grid.set(k, i); }
  for (let i = 0; i < to.length / 3; i++) {
    const x = to[i * 3], y = to[i * 3 + 1], z = to[i * 3 + 2]; let best = -1, d = h * h;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (let j = grid.get(key(x + a * h, y + b * h, z + c * h)) ?? -1; j >= 0; j = next[j]) { const e = (from[j * 3] - x) ** 2 + (from[j * 3 + 1] - y) ** 2 + (from[j * 3 + 2] - z) ** 2; if (e < d) { d = e; best = j; } }
    if (best < 0 && far?.[i]) { let e0 = 1e9; for (let r = 2; r < 8 && best < 0; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) === r) for (let j = grid.get(key(x + a * h, y + b * h, z + c * h)) ?? -1; j >= 0; j = next[j]) { const e = (from[j * 3] - x) ** 2 + (from[j * 3 + 1] - y) ** 2 + (from[j * 3 + 2] - z) ** 2; if (e < e0) { e0 = e; best = j; } } }
    if (best < 0) out.set([38, 42, 44], i * 3); else out.set(rgb.subarray(best * 3, best * 3 + 3), i * 3);
  }
  return out;
}
