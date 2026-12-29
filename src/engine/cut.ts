import type { Manifold } from 'manifold-3d';
import type { PartId } from './recipe';
import type { Side } from './body';
import { type Solid, bounds, openEdges, volume as rawVolume } from './patch';
import { PARTS } from './parts';
import { type MF, fromManifold, toManifold } from './solid';
import { bridge, type Mount } from './build';
import { type V3, add, cross, dot, len, mul, norm, sub } from './vec';

export const JOINTS = {
  key: { label: 'Bow-tie keys', blurb: 'A printed key drops in from the inside and pulls the seam shut. Glue it for good, or leave it dry to test.', reach: 5.5, L: 14, w: 9 },
  pin: { label: 'Pins and glue', blurb: '5 mm printed pins line the halves up while the glue sets. Lightest, permanent.', reach: 8.5, L: 11, w: 6.2 },
  magnet: { label: 'Magnets', blurb: '6 × 3 mm neodymium discs, so pieces come apart for travel. Mark the poles before you glue.', reach: 8.6, L: 7.5, w: 6 },
  bolt: { label: 'Bolts', blurb: 'M3 screws into heat-set inserts. Strongest, and comes apart with a hex key.', reach: 8.8, L: 13, w: 6 },
  glue: { label: 'Glue only', blurb: 'Flat seams. Fastest to print, hardest to line up.', reach: 0, L: 0, w: 0 },
} as const;
export type JointId = keyof typeof JOINTS;

export interface CutOpts { bed: V3; joint: JointId; tol: number; label: boolean; /** Where a front and a back half part, so the piece opens. That seam gets magnets. */ halves?: number; /** Strap anchors to print inside, each with a few places to try. */ mounts?: Mount[][]; /** Nearest point on the middle of the limb. With it, joints are found in any shape, not only in plates with a pattern. */ core?: (p: V3) => V3 }
export interface Piece {
  key: string; code: string; part: PartId; side: Side; solid: Solid; volume: number; area: number;
  /** Rotation that puts the piece on the bed, rows x, y, z. */
  rot: number[]; size: V3; support: number; fits: boolean; center: V3; shift: V3;
}
export interface Seam { a: string; b: string; joints: number }
export interface CutPart { key: string; part: PartId; side: Side; pieces: Piece[]; seams: Seam[]; joints: number; /** Of the joints, those on the seam that opens. */ magnets?: number; mounts?: (Mount & { piece: string })[]; closed: boolean; /** Why this plate could not be cut. */ problem?: string }

const DIRS: V3[] = [];
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) DIRS.push(norm([x, y, z]));
const MARGIN = 6;

/** Rows of a rotation that turns `up` into +z, spun by `yaw` around it. */
function basis(up: V3, yaw: number): number[] {
  const h: V3 = Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], x0 = norm(cross(h, up)), y0 = cross(up, x0), c = Math.cos(yaw), s = Math.sin(yaw);
  const x = add(mul(x0, c), mul(y0, s)), y = add(mul(x0, -s), mul(y0, c));
  return [...x, ...y, ...up];
}
const YAW = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 24);

/** Points that can touch a bounding box in some direction. Enough to answer "does it fit". */
function extremes(pos: ArrayLike<number>, keep?: (i: number) => boolean): V3[] {
  const D: V3[] = [];
  for (let i = 0; i < 90; i++) { const y = 1 - (2 * (i + 0.5)) / 90, r = Math.sqrt(1 - y * y), t = i * 2.399963; D.push([Math.cos(t) * r, y, Math.sin(t) * r]); }
  const best = new Float64Array(D.length).fill(-1e9), at = new Int32Array(D.length).fill(-1);
  for (let i = 0; i < pos.length; i += 3) {
    if (keep && !keep(i)) continue;
    for (let d = 0; d < D.length; d++) { const v = D[d][0] * pos[i] + D[d][1] * pos[i + 1] + D[d][2] * pos[i + 2]; if (v > best[d]) { best[d] = v; at[d] = i; } }
  }
  return [...new Set(at)].filter((i) => i >= 0).map((i) => [pos[i], pos[i + 1], pos[i + 2]]);
}
function boxed(p: V3[], R: number[]): V3 {
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 1e9, f = -1e9;
  for (const q of p) {
    const x = R[0] * q[0] + R[1] * q[1] + R[2] * q[2], y = R[3] * q[0] + R[4] * q[1] + R[5] * q[2], z = R[6] * q[0] + R[7] * q[1] + R[8] * q[2];
    if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; if (z < e) e = z; if (z > f) f = z;
  }
  return [b - a, d - c, f - e];
}
const okBed = (s: V3, bed: V3) => s[2] <= bed[2] - 2 && ((s[0] <= bed[0] - MARGIN && s[1] <= bed[1] - MARGIN) || (s[1] <= bed[0] - MARGIN && s[0] <= bed[1] - MARGIN));
function fitsSomehow(p: V3[], bed: V3) {
  for (const u of DIRS) for (const y of YAW) if (okBed(boxed(p, basis(u, y)), bed)) return true;
  return false;
}

/** Orientation that fits, with the least support first and the lowest print second. */
function orient(s: Solid, bed: V3) {
  const ex = extremes(s.pos), nt = s.idx.length / 3, N = new Float32Array(nt * 4), C = new Float32Array(nt * 3), p = s.pos;
  for (let i = 0; i < nt; i++) {
    const a = s.idx[i * 3] * 3, b = s.idx[i * 3 + 1] * 3, c = s.idx[i * 3 + 2] * 3;
    const n = cross([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]), l = len(n) || 1;
    N.set([n[0] / l, n[1] / l, n[2] / l, l / 2], i * 4); C.set([(p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3], i * 3);
  }
  let best: { rot: number[]; size: V3; support: number; score: number; fits: boolean } | null = null;
  for (const u of DIRS) {
    let R: number[] | null = null, size: V3 = [0, 0, 0], foot = 1e18;
    for (const y of YAW) { const q = basis(u, y), z = boxed(ex, q); if (okBed(z, bed) && z[0] * z[1] < foot) { R = q; size = z; foot = z[0] * z[1]; } }
    const fits = !!R;
    if (!R) { R = basis(u, 0); size = boxed(ex, R); }
    let lo = 1e9;
    for (const q of ex) lo = Math.min(lo, dot(q, u));
    let sup = 0, under = 0;
    for (let i = 0; i < nt; i++) {
      const d = N[i * 4] * u[0] + N[i * 4 + 1] * u[1] + N[i * 4 + 2] * u[2];
      if (d > -0.65) continue;
      const h = C[i * 3] * u[0] + C[i * 3 + 1] * u[1] + C[i * 3 + 2] * u[2] - lo;
      if (h > 0.6) { sup += N[i * 4 + 3] * -d * h; under += N[i * 4 + 3] * -d; }
    }
    const support = sup * 0.13 + under * 1.2, score = support + size[2] * 90 + (fits ? 0 : 1e12);
    if (!best || score < best.score) best = { rot: R, size, support, score, fits };
  }
  return best!;
}

interface Plan { k: V3; cuts: number[][]; }
/** Fewest cells of a regular grid such that every cell fits the bed. */
function plan(s: Solid, bed: V3, shift: number): Plan | null {
  if (fitsSomehow(extremes(s.pos), bed)) return { k: [1, 1, 1], cuts: [[], [], []] };
  const { lo, size } = bounds(s.pos), opts: V3[] = [];
  for (let x = 1; x <= 4; x++) for (let y = 1; y <= 4; y++) for (let z = 1; z <= 3; z++) if (x * y * z > 1 && x * y * z <= 16) opts.push([x, y, z]);
  // Same number of pieces: prefer cutting across the longest side, and across the middle of the body over front to back.
  const cost = (k: V3) => k[0] * k[1] * k[2] * 100 + k.reduce((a, n, i) => a + (n > 1 ? (n * 60) / Math.max(40, size[i]) : 0), 0) + (k[2] - 1) * 5;
  opts.sort((a, b) => cost(a) - cost(b));
  for (const k of opts) {
    const cuts = [0, 1, 2].map((a) => Array.from({ length: k[a] - 1 }, (_, i) => lo[a] + (size[a] * (i + 1)) / k[a] + (size[a] / k[a]) * shift));
    let ok = true;
    for (let x = 0; x < k[0] && ok; x++) for (let y = 0; y < k[1] && ok; y++) for (let z = 0; z < k[2] && ok; z++) {
      const r = [x, y, z].map((c, a) => [c ? cuts[a][c - 1] : -1e9, c < k[a] - 1 ? cuts[a][c] : 1e9]);
      const e = extremes(s.pos, (i) => { for (let a = 0; a < 3; a++) if (s.pos[i + a] < r[a][0] - 4 || s.pos[i + a] > r[a][1] + 4) return false; return true; });
      if (e.length && !fitsSomehow(e, bed)) ok = false;
    }
    if (ok) return { k, cuts };
  }
  return null;
}

interface JointAt { p: V3; e1: V3; e2: V3; e3: V3 }

/** Spots on the inner face along a cut, away from edges, slots and other cuts. */
function jointSpots(s: Solid, axis: number, at: number, others: [number, number][], gap: number): JointAt[] {
  const g = s.grid;
  if (!g) return [];
  const cS = g.closed ? g.nS : g.nS - 1, cT = g.nT - 1, K = (i: number, j: number) => (j < 0 || j >= cT ? 0 : g.closed ? g.keep[j * cS + ((i + cS) % cS)] : i < 0 || i >= cS ? 0 : g.keep[j * cS + i]);
  const P = (v: number): V3 => [g.pts[v * 3], g.pts[v * 3 + 1], g.pts[v * 3 + 2]], Nn = (v: number): V3 => [g.nrm[v * 3], g.nrm[v * 3 + 1], g.nrm[v * 3 + 2]];
  const edge: V3[] = [], hits: { p: V3; n: V3; d: number }[] = [];
  for (let j = 0; j < g.nT; j++) for (let i = 0; i < g.nS; i++) { const n = K(i, j) + K(i - 1, j) + K(i, j - 1) + K(i - 1, j - 1); if (n > 0 && n < 4) edge.push(P(j * g.nS + i)); }
  const e1: V3 = [0, 0, 0]; e1[axis] = 1;
  for (let j = 0; j < g.nT; j++) for (let i = 0; i < g.nS; i++) for (const [di, dj] of [[1, 0], [0, 1]]) {
    const i2 = g.closed ? (i + di) % g.nS : i + di, j2 = j + dj;
    if (i2 >= g.nS || j2 >= g.nT || !K(i, j) || !(di ? K(i, j - 1) : K(i - 1, j))) continue;
    const a = j * g.nS + i, b = j2 * g.nS + i2, pa = P(a), pb = P(b), da = pa[axis] - at, db = pb[axis] - at;
    if (da * db > 0 || da === db) continue;
    const t = da / (da - db), p = add(mul(pa, 1 - t), mul(pb, t)), n = norm(add(mul(Nn(a), 1 - t), mul(Nn(b), t)));
    if (Math.abs(dot(n, e1)) > 0.5 || others.some(([x, o]) => Math.abs(p[x] - o) < gap + 3)) continue;
    let d = 1e9;
    for (const e of edge) d = Math.min(d, len(sub(e, p)));
    if (d >= gap) hits.push({ p, n, d });
  }
  const out: typeof hits = [];
  while (hits.length && out.length < 8) {
    let best = hits[0], bs = -1;
    for (const h of hits) { const m = out.length ? Math.min(...out.map((o) => len(sub(o.p, h.p)))) : h.d; if (m > bs) { bs = m; best = h; } }
    if (out.length && bs < 58) break;
    out.push(best);
  }
  return out.map(({ p, n }) => { const e3 = norm(sub(n, mul(e1, dot(n, e1)))); return { p, e1, e2: cross(e3, e1), e3 }; });
}

/**
 * Joints for shapes of any kind. The solid is sliced at the seam. Along the slice, spots are taken where the wall is
 * sound, faces the body, goes on straight to both sides, and leaves room for the joint.
 */
function seamSpots(whole: Manifold, axis: number, at: number, others: [number, number][], J: { L: number; w: number; reach: number }, core: (p: V3) => V3): JointAt[] {
  const u = (axis + 1) % 3, v = (axis + 2) % 3, M = new Array(16).fill(0); M[u * 4] = 1; M[v * 4 + 1] = 1; M[axis * 4 + 2] = 1; M[15] = 1; const lie = whole.transform(M as never), cs = lie.slice(at + 0.013), polys = cs.toPolygons() as [number, number][][]; lie.delete(); cs.delete();
  const seg: number[] = []; for (const p of polys) p.forEach((a, i) => { const b = p[(i + 1) % p.length]; seg.push(a[0], a[1], b[0], b[1]); }); const e1: V3 = [0, 0, 0]; e1[axis] = 1; const P3 = (x: number, y: number): V3 => { const o: V3 = [0, 0, 0]; o[u] = x; o[v] = y; o[axis] = at; return o; };
  const shoot = (x: number, y: number, dx: number, dy: number) => { let t = 1e9; for (let i = 0; i < seg.length; i += 4) { const ex = seg[i + 2] - seg[i], ey = seg[i + 3] - seg[i + 1], d = dx * ey - dy * ex; if (Math.abs(d) < 1e-9) continue; const fx = seg[i] - x, fy = seg[i + 1] - y, a = (fx * ey - fy * ex) / d, b = (fx * dy - fy * dx) / d; if (a > 0.02 && a < t && b >= 0 && b <= 1) t = a; } return t; };
  const hits: { p: V3; n: V3; d: number }[] = [];
  for (const p of polys) {
    let run = 0; for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) continue; let s = 5 - run; run += l; for (; s <= l; s += 5) {
        run = l - s; const x = a[0] + ((b[0] - a[0]) * s) / l, y = a[1] + ((b[1] - a[1]) * s) / l, q = P3(x, y); if (others.some(([k, o]) => Math.abs(q[k] - o) < J.L + 5)) continue;
        // The wall over a stretch as wide as the joint, not one bump of it, says which way it faces.
        const c = core(q), w: V3 = sub(q, c); w[axis] = 0; if (len(w) < 6) continue; let out = norm(w); const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, n3 = P3(nx, ny); n3[axis] = 0; if (dot(n3, out) < 0.35) continue; // only the side that looks at the body
        out = norm(add(mul(out, 0.45), mul(n3, 0.55))); const ox = out[u], oy = out[v], thick = shoot(x, y, ox, oy); if (thick < 1.9 || thick > 16 || shoot(x, y, -ox, -oy) < J.reach + 0.6) continue;
        const e2 = cross(out, e1), sound = [-1, 1].every((m) => [-1, 0, 1].every((k) => { const o = add(add(q, mul(e1, m * (J.L - 1))), mul(e2, k * (J.w - 1))), h = whole.rayCast(sub(o, mul(out, 9)) as V3, add(o, mul(out, 6)) as V3); return h.length > 1 && Math.abs(dot(sub(h[0].position as unknown as V3, o), out)) < 4.2; })); if (sound) hits.push({ p: q, n: out, d: thick });
      }
    }
  }
  const got: typeof hits = []; while (hits.length && got.length < 8) { let best = hits[0], bs = -1; for (const h of hits) { const m = got.length ? Math.min(...got.map((o) => len(sub(o.p, h.p)))) : h.d; if (m > bs) { bs = m; best = h; } } if (got.length && bs < 42) break; got.push(best); }
  return got.map(({ p, n }) => ({ p, e1, e2: cross(n, e1), e3: n }));
}

/** Lifts a point onto the inner face, `h` mm into the wall. */
function onSkin(s: Solid, q: V3, h: number): V3 {
  const g = s.grid!; let b = -1, bd = 1e18;
  for (let i = 0; i < g.pts.length; i += 3) { const d = (g.pts[i] - q[0]) ** 2 + (g.pts[i + 1] - q[1]) ** 2 + (g.pts[i + 2] - q[2]) ** 2; if (d < bd) { bd = d; b = i; } }
  const n: V3 = [g.nrm[b], g.nrm[b + 1], g.nrm[b + 2]], p: V3 = [g.pts[b], g.pts[b + 1], g.pts[b + 2]];
  return add(q, mul(n, h - dot(sub(q, p), n)));
}

const frame = (j: JointAt, o: V3) => [...j.e1, 0, ...j.e2, 0, ...j.e3, 0, ...add(j.p, add(add(mul(j.e1, o[0]), mul(j.e2, o[1])), mul(j.e3, o[2]))), 1] as any;
export const KEY = (g: number): [number, number][] => [[-11 + g, -6 + g], [0, -2.7 + g], [11 - g, -6 + g], [11 - g, 6 - g], [0, 2.7 - g], [-11 + g, 6 - g]];

function joinery(mf: MF, s: Solid, j: JointAt, kind: JointId, tol: number, hit?: (q: V3, e3: V3) => V3 | null): { boss: Manifold; cut: Manifold[] } {
  const J = JOINTS[kind], M = mf.Manifold, D = J.reach, at = (a: number, b: number, c: number): V3 => add(j.p, add(add(mul(j.e1, a), mul(j.e2, b)), mul(j.e3, c)));
  const base: V3[] = [], tip: V3[] = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1]]) { base.push(hit ? (hit(at(a * J.L, b * J.w, 0), j.e3) ?? at(a * J.L, b * J.w, 1.2)) : onSkin(s, at(a * J.L, b * J.w, 0), 1)); const l = kind === 'key' ? J.L - 1.5 : J.L - 3.5; tip.push(at(a * l, b * (J.w - 0.8), -D)); }
  const boss = M.hull([...base, ...tip] as any);
  const cyl = (r: number, x0: number, x1: number, c: number) => { const q = M.cylinder(x1 - x0, r, r, 28), k = q.rotate([0, 90, 0]), t = k.translate([x0, 0, 0]), o = t.transform(frame(j, [0, 0, c])); q.delete(); k.delete(); t.delete(); return o; };
  if (kind === 'pin') return { boss, cut: [cyl(2.5 + tol, -8.5, 8.5, -D + 4.3)] };
  if (kind === 'magnet') return { boss, cut: [cyl(3 + tol * 0.7, -3.15, 3.15, -D + 4.5)] };
  if (kind === 'bolt') return { boss, cut: [cyl(1.7, -14, 0.01, -D + 4.5), cyl(3.3, -22, -5, -D + 4.5), cyl(2.05, 0, 7.5, -D + 4.5)] };
  const e = M.extrude([KEY(0)] as any, 12), c = e.transform(frame(j, [0, 0, -D - 12 + 4])); e.delete();
  return { boss, cut: [c] };
}

const FONT: Record<string, string> = {
  A: '0E11111F111111', B: '1E11111E11111E', C: '0E11101010110E', E: '1F10101E10101F', F: '1F10101E101010', G: '0E11101713110F', H: '1111111F111111', I: '0E04040404040E', K: '11121418141211', L: '1010101010101F', N: '11191915131311', O: '0E11111111110E', P: '1E11111E101010', R: '1E11111E141211', S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E', V: '11111111110A04',
  '0': '0E11131519110E', '1': '040C040404040E', '2': '0E11010204081F', '3': '1F02040201110E', '4': '02060A121F0202', '5': '1F101E0101110E', '6': '0608101E11110E', '7': '1F010204080808', '8': '0E11110E11110E', '9': '0E11110F01020C', '-': '0000001F000000',
};

/** Stamps the piece code into the inside of the wall, following the curve. */
function stamp(mf: MF, s: Solid, code: string, mine: (p: V3) => boolean, avoid: V3[], planes: [number, number][]): Manifold[] {
  const g = s.grid!, M = mf.Manifold, cS = g.closed ? g.nS : g.nS - 1, cT = g.nT - 1;
  const K = (i: number, j: number) => (j < 0 || j >= cT ? 0 : g.closed ? g.keep[j * cS + ((i + cS) % cS)] : i < 0 || i >= cS ? 0 : g.keep[j * cS + i]);
  const P = (v: number): V3 => [g.pts[v * 3], g.pts[v * 3 + 1], g.pts[v * 3 + 2]], edge: V3[] = [], own: number[] = [];
  for (let j = 0; j < g.nT; j++) for (let i = 0; i < g.nS; i++) { const v = j * g.nS + i, n = K(i, j) + K(i - 1, j) + K(i, j - 1) + K(i - 1, j - 1); if (n > 0 && n < 4) edge.push(P(v)); else if (n === 4 && mine(P(v))) own.push(v); }
  let best = -1, room = 0;
  for (let q = 0; q < own.length; q += Math.max(1, Math.floor(own.length / 260))) {
    const p = P(own[q]); let d = 1e9;
    for (const e of edge) d = Math.min(d, len(sub(e, p)));
    for (const e of avoid) d = Math.min(d, len(sub(e, p)) - 12);
    for (const [a, o] of planes) d = Math.min(d, Math.abs(p[a] - o));
    if (d > room) { room = d; best = own[q]; }
  }
  if (best < 0 || room < 7) return [];
  const p0 = P(best), n: V3 = [g.nrm[best * 3], g.nrm[best * 3 + 1], g.nrm[best * 3 + 2]], j = Math.floor(best / g.nS), i = best % g.nS;
  const w = P(Math.min(g.nT - 1, j + 1) * g.nS + i), v = P(Math.max(0, j - 1) * g.nS + i);
  // Reading direction runs along the plate, where it curves least. Seen from the inside, up = right x (-n).
  const r = norm(sub(sub(w, v), mul(n, dot(sub(w, v), n)))), u = cross(mul(n, -1), r);
  const cols = code.length * 6 - 1, px = Math.min(1.15, (room * 1.75) / cols);
  if (px < 0.55) return [];
  const out: Manifold[] = [];
  [...code].forEach((ch, c) => {
    const f = FONT[ch]; if (!f) return;
    for (let row = 0; row < 7; row++) { const bits = parseInt(f.slice(row * 2, row * 2 + 2), 16); for (let col = 0; col < 5; col++) if (bits & (16 >> col)) {
      const q = onSkin(s, add(p0, add(mul(r, (c * 6 + col - cols / 2 + 0.5) * px), mul(u, (3 - row) * px))), -0.1);
      const b = M.cube([px * 1.06, px * 1.06, 1.9], true), t = b.transform([...r, 0, ...u, 0, ...n, 0, ...q, 1] as any); b.delete(); out.push(t);
    } }
  });
  return out;
}

const surface = (s: Solid) => { let a = 0; const p = s.pos; for (let i = 0; i < s.idx.length; i += 3) { const [x, y, z] = [s.idx[i] * 3, s.idx[i + 1] * 3, s.idx[i + 2] * 3]; a += len(cross([p[y] - p[x], p[y + 1] - p[x + 1], p[y + 2] - p[x + 2]], [p[z] - p[x], p[z + 1] - p[x + 1], p[z + 2] - p[x + 2]])) / 2; } return a; };
/** A flat bridge to thread webbing through, glued inside pieces that came without slots. */
export function loopSolid(mf: MF, width: number): Solid {
  const M = mf.Manifold, a = M.cube([width + 16, 24, 2.4]), b = M.cube([width + 12, 9, 7.4]).translate([2, 7.5, 0]), c = M.cube([width + 2, 30, 3]).translate([7, -3, 2.4]), u = a.add(b), r = u.subtract(c), s = fromManifold(r, []);
  for (const m of [a, b, c, u, r]) m.delete();
  return s;
}

const side = (s: Side) => (s === 'C' ? '' : s);

/** Cut one plate for a bed, add joints and codes, and choose how every piece lies on the plate. */
export function cutPart(mf: MF, src: { key: string; id: PartId; side: Side; solid: Solid }, o: CutOpts): CutPart {
  const base = `${PARTS[src.id].code}${side(src.side)}`;
  try { const t = toManifold(mf, src.solid); t.m.delete(); } catch {
    // A file with holes or crossed walls has no inside, so nothing can be cut from it or added to it.
    const s = src.solid, w = orient(s, o.bed), b = bounds(s.pos), v = Math.abs(rawVolume(s)), c = mul(add(b.lo, b.hi), 0.5);
    return { key: src.key, part: src.id, side: src.side, seams: [], joints: 0, closed: false, problem: 'This file has holes in its surface, so it cannot be cut or get joints. Repair it in your slicer or in Blender and add it again.', pieces: [{ key: `${src.key}-1`, code: base, part: src.id, side: src.side, solid: s, volume: v, area: surface(s), rot: w.rot, size: w.size, support: w.support, fits: w.fits, center: c, shift: [0, 0, 0] }] };
  }
  let result: CutPart | null = null, resultScore = Infinity;
  for (const shift of [0, 0.07, -0.07, 0.14, -0.14]) {
    const pl = plan(src.solid, o.bed, shift);
    if (!pl) break;
    const planes: [number, number][] = [...(o.halves === undefined ? [] : [[2, o.halves] as [number, number]]), ...pl.cuts.flatMap((c, a) => (a === 2 && o.halves !== undefined ? [] : c.map((v) => [a, v] as [number, number])))];
    const r = build(mf, src, o, base, planes);
    const tiny = r.pieces.filter((p) => p.volume < 2500).length, score = tiny * 100 + r.pieces.length + r.pieces.filter((p) => !p.fits).length * 1000;
    if (score < resultScore) { result = r; resultScore = score; }
    if (!pl.cuts.flat().length || !tiny) break;
  }
  return result ?? build(mf, src, o, base, []);
}

function build(mf: MF, src: { key: string; id: PartId; side: Side; solid: Solid }, o: CutOpts, base: string, planes: [number, number][]): CutPart {
  const S = src.solid, conv = toManifold(mf, S), ids = conv.ids;
  let whole = conv.m;
  const kind = (i: number): JointId => (o.halves !== undefined && i === 0 ? 'magnet' : o.joint), spots: { j: JointAt; plane: number }[] = [];
  if (S.grid || o.core) planes.forEach(([a, v], i) => {
    const J = JOINTS[kind(i)], rest = planes.filter((_, k) => k !== i); if (kind(i) === 'glue') return;
    for (const j of o.core ? seamSpots(whole, a, v, rest, J, o.core) : jointSpots(S, a, v, rest, Math.max(J.L, J.w) + 2)) if (spots.every((q) => len(sub(q.j.p, j.p)) > J.L * 2 + 4)) spots.push({ j, plane: i });
  });
  if (spots.length) {
    const parts = spots.map((q) => joinery(mf, S, q.j, kind(q.plane), o.tol, o.core && ((p, n) => { const h = whole.rayCast(sub(p, mul(n, 9)) as V3, add(p, mul(n, 7)) as V3); return h.length ? add(h[0].position as unknown as V3, mul(n, 1.3)) : null; }))), add_ = mf.Manifold.union([whole, ...parts.map((p) => p.boss)]), cut = mf.Manifold.union(parts.flatMap((p) => p.cut)), next = add_.subtract(cut);
    parts.forEach((p) => { p.boss.delete(); p.cut.forEach((c) => c.delete()); }); add_.delete(); cut.delete(); whole.delete(); whole = next;
  }
  // Strap anchors go where no seam, joint or other anchor is in the way.
  const held: Mount[] = []; for (const tries of o.mounts ?? []) { const q = tries.find((c) => planes.every(([a, v]) => Math.abs(c.p[a] - v) > c.width / 2 + 9) && spots.every((x) => len(sub(x.j.p, c.p)) > c.width / 2 + 12) && held.every((x) => len(sub(x.p, c.p)) > (x.width + c.width) / 2 + 10)); if (q) held.push(q); }
  if (held.length) { const l = held.map((q) => bridge(mf, q)), u = mf.Manifold.union([whole, ...l]); l.forEach((m) => m.delete()); if (u.status() === 'NoError' && !u.isEmpty()) { whole.delete(); whole = u; } else { u.delete(); held.length = 0; } }
  let frag: Manifold[] = [whole];
  for (const [a, v] of planes) {
    const n: V3 = [0, 0, 0]; n[a] = 1;
    frag = frag.flatMap((f) => { const b = f.boundingBox(); if (b.min[a] >= v - 0.01 || b.max[a] <= v + 0.01) return [f]; const r = f.splitByPlane(n, v); f.delete(); return r; });
  }
  frag = frag.flatMap((f) => { const r = f.decompose(); f.delete(); return r; }).filter((f) => { if (f.volume() > (o.core ? 700 : 40)) return true; f.delete(); return false; });
  const mid = (f: Manifold): V3 => { const b = f.boundingBox(); return [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2) as V3; };
  frag.sort((p, q) => { const a = mid(p), b = mid(q); return Math.round((b[1] - a[1]) / 12) || a[0] - b[0] || b[2] - a[2]; });

  const cell = (p: V3) => planes.map(([a, v]) => (p[a] > v ? 1 : 0)).join('');
  const all = bounds(S.pos), c0 = mul(add(all.lo, all.hi), 0.5), pieces: Piece[] = [], solids: Manifold[] = [];
  frag.forEach((f0, i) => {
    let f = f0;
    const code = frag.length > 1 ? `${base}-${i + 1}` : base, m = mid(f);
    if (o.label && S.grid && f.volume() > 6000) {
      const b = f.boundingBox(), inBox = (p: V3) => p.every((x, k) => x > b.min[k] - 0.5 && x < b.max[k] + 0.5);
      // The cell of a thin shell is found from its own vertices, not from the box centre, which can lie outside it.
      const g = f.getMesh(), votes = new Map<string, number>();
      for (let q = 0; q < g.vertProperties.length; q += g.numProp * 7) { const k = cell([g.vertProperties[q], g.vertProperties[q + 1], g.vertProperties[q + 2]]); votes.set(k, (votes.get(k) ?? 0) + 1); }
      const home = [...votes].sort((x, y) => y[1] - x[1])[0][0];
      const px = stamp(mf, S, code, (p) => inBox(p) && cell(p) === home, [...spots.map((q) => q.j.p), ...held.map((q) => q.p)], planes);
      if (px.length) { const u = mf.Manifold.union(px), n = f.subtract(u); px.forEach((x) => x.delete()); u.delete(); if (n.decompose().length === 1) { f.delete(); f = n; } else n.delete(); }
    }
    const solid = fromManifold(f, ids), w = orient(solid, o.bed);
    pieces.push({ key: `${src.key}-${i + 1}`, code, part: src.id, side: src.side, solid, volume: f.volume(), area: f.surfaceArea(), rot: w.rot, size: w.size, support: w.support, fits: w.fits, center: m, shift: mul(sub(m, c0), 0.35) });
    solids.push(f);
  });

  const seams = new Map<string, Seam>(), where = (p: V3) => { let b = 0, d = 1e18; solids.forEach((s, i) => { const x = s.boundingBox(), e = [0, 1, 2].reduce((a, k) => a + Math.max(0, x.min[k] - p[k], p[k] - x.max[k]) ** 2, 0) + len(sub(pieces[i].center, p)) * 1e-3; if (e < d) { d = e; b = i; } }); return pieces[b].code; }, mounts = held.map((q) => ({ ...q, piece: where(q.p) })); let magnets = 0;
  if (pieces.length > 1) for (const { j, plane } of spots) {
    const q = [-1, 1].map((d) => add(j.p, add(mul(j.e1, d * 5.6), mul(j.e3, 0.9))) as [number, number, number]);
    const hit = q.map((p) => solids.findIndex((s) => s.windingNumber([p])[0] !== 0));
    if (hit[0] < 0 || hit[1] < 0 || hit[0] === hit[1]) continue;
    const [a, b] = hit.sort((x, y) => x - y).map((i) => pieces[i].code), k = a + b, e = seams.get(k);
    if (o.halves !== undefined && plane === 0) magnets++; if (e) e.joints++; else seams.set(k, { a, b, joints: 1 });
  }
  solids.forEach((s) => s.delete());
  return { key: src.key, part: src.id, side: src.side, pieces, seams: [...seams.values()], joints: [...seams.values()].reduce((a, s) => a + s.joints, 0), ...(magnets ? { magnets } : {}), ...(mounts.length ? { mounts } : {}), closed: pieces.every((p) => openEdges(p.solid) === 0) };
}

/** Vertices of a piece as they lie on the print bed, corner at the origin. */
export function laid(p: Piece): Float32Array {
  const R = p.rot, s = p.solid.pos, o = new Float32Array(s.length);
  for (let i = 0; i < s.length; i += 3) for (let k = 0; k < 3; k++) o[i + k] = R[k * 3] * s[i] + R[k * 3 + 1] * s[i + 1] + R[k * 3 + 2] * s[i + 2];
  const { lo } = bounds(o);
  for (let i = 0; i < o.length; i += 3) for (let k = 0; k < 3; k++) o[i + k] -= lo[k];
  return o;
}

export function keySolid(mf: MF, tol: number): Solid {
  const e = mf.Manifold.extrude([KEY(tol)] as any, 3.8), s = { ...fromManifold(e, [e.originalID()]) };
  e.delete();
  return s;
}
export function pinSolid(mf: MF): Solid { const e = mf.Manifold.cylinder(16, 2.5, 2.5, 28), s = fromManifold(e, []); e.delete(); return s; }
