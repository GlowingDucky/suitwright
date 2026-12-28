import { type Rig, rigFor, type SegId } from './body';
import { makeBody } from './measures';
import type { InnerGrid, Solid } from './patch';
import type { FileRef, PartId, Recipe } from './recipe';
import { clamp, lerp, smooth, type V3 } from './vec';

/**
 * Armour files are finished shapes for somebody else's body. Scaling them stretches the walls as well, so
 * a file is bent instead: every point moves in or out along with the wall it belongs to. The correction is a
 * smooth field with a few degrees of freedom, which keeps the sculpted detail and the wall thickness intact.
 */
export interface Raw { id: string; name: string; pos: Float32Array; idx: Uint32Array; /** Smooth area each triangle belongs to, biggest area = 0. */ area: Uint8Array; areas: number; open: number; /** Colour per point, when the file brought its own. */ rgb?: Uint8Array }
const store = new Map<string, Raw>();
export const addRaw = (r: Raw) => { store.set(r.id, r); };
export const getRaw = (id: string) => store.get(id);
export const refsOf = (r: Recipe): FileRef[] => Object.values(r.parts).flatMap((c) => [c?.file, c?.fileR]).filter((f): f is FileRef => !!f);
export const missing = (r: Recipe) => refsOf(r).filter((f, i, l) => !store.has(f.id) && l.findIndex((g) => g.id === f.id) === i);

const MAX = 2_600_000;
/** Welds loose triangles, centres them and finds the smooth areas you can paint one by one. */
export function prepare(id: string, name: string, tri: ArrayLike<number>, index: ArrayLike<number> | null, rgb?: ArrayLike<number>): Raw {
  const n = index ? index.length : tri.length / 3;
  if (n / 3 > MAX) throw new Error(`${name} has ${(n / 3e6).toFixed(1)} million triangles. Reduce it below ${MAX / 1e6} million first.`);
  if (n < 12) throw new Error(`${name} holds no surface.`);
  const lo = [1e12, 1e12, 1e12], hi = [-1e12, -1e12, -1e12];
  for (let i = 0; i < n; i++) { const v = (index ? index[i] : i) * 3; for (let k = 0; k < 3; k++) { const x = tri[v + k]; if (!isFinite(x)) throw new Error(`${name} is damaged.`); if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; } }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), c = lo.map((v, k) => (v + hi[k]) / 2), q = 4e5 / diag;
  const seen = new Map<number, number[]>(), pos: number[] = [], idx: number[] = [], col: number[] = [];
  const at = (v: number) => {
    const x = tri[v * 3] - c[0], y = tri[v * 3 + 1] - c[1], z = tri[v * 3 + 2] - c[2], a = Math.round(x * q), b = Math.round(y * q), d = Math.round(z * q), h = (a * 73856093) ^ (b * 19349663) ^ (d * 83492791);
    let l = seen.get(h); if (!l) seen.set(h, (l = []));
    for (const i of l) if (Math.round(pos[i * 3] * q) === a && Math.round(pos[i * 3 + 1] * q) === b && Math.round(pos[i * 3 + 2] * q) === d) return i;
    const i = pos.length / 3; pos.push(x, y, z); if (rgb) col.push(rgb[v * 3], rgb[v * 3 + 1], rgb[v * 3 + 2]); l.push(i); return i;
  };
  for (let i = 0; i < n; i += 3) { const [a, b, d] = [0, 1, 2].map((k) => at(index ? index[i + k] : i + k)); if (a !== b && b !== d && a !== d) idx.push(a, b, d); }
  const P = new Float32Array(pos), I = new Uint32Array(idx), e = edges(P.length / 3, I);
  return { id, name, pos: P, idx: I, ...areas(P, I, e), open: e.open, ...(rgb ? { rgb: new Uint8Array(col) } : {}) };
}

/** How many triangles a piece may have on screen. Printing always uses all of them. */
let onScreen = 260_000; export const setDetail = (n: number) => { onScreen = n; };
const views = new WeakMap<Raw, Raw>();
/** A lighter copy for the screen: points that share a small cube become one. Areas and colours carry over. */
export function viewOf(raw: Raw): Raw {
  const nt = raw.idx.length / 3; if (nt <= onScreen * 1.25) return raw;
  const had = views.get(raw); if (had) return had;
  const p = raw.pos, n = p.length / 3; let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], A = 0; for (let i = 0; i < n * 3; i++) { const k = i % 3; if (p[i] < lo[k]) lo[k] = p[i]; if (p[i] > hi[k]) hi[k] = p[i]; }
  for (let i = 0; i < raw.idx.length; i += 3) { const a = raw.idx[i] * 3, b = raw.idx[i + 1] * 3, c = raw.idx[i + 2] * 3, x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], u = p[c] - p[a], v = p[c + 1] - p[a + 1], w = p[c + 2] - p[a + 2]; A += Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 2; }
  let h = Math.sqrt((A / onScreen) * 1.7), best: Raw = raw;
  for (let go = 0; go < 4; go++) {
    const d = hi.map((v, k) => Math.floor((v - lo[k]) / h) + 2), map = new Map<number, number>(), to = new Uint32Array(n), sum: number[] = [], cnt: number[] = [], col: number[] = [];
    for (let i = 0; i < n; i++) { const k = Math.floor((p[i * 3] - lo[0]) / h) + d[0] * (Math.floor((p[i * 3 + 1] - lo[1]) / h) + d[1] * Math.floor((p[i * 3 + 2] - lo[2]) / h)); let q = map.get(k); if (q === undefined) { q = cnt.length; map.set(k, q); cnt.push(0); sum.push(0, 0, 0); if (raw.rgb) col.push(raw.rgb[i * 3], raw.rgb[i * 3 + 1], raw.rgb[i * 3 + 2]); } to[i] = q; cnt[q]++; for (let e = 0; e < 3; e++) sum[q * 3 + e] += p[i * 3 + e]; }
    const idx: number[] = [], area: number[] = []; for (let i = 0; i < nt; i++) { const a = to[raw.idx[i * 3]], b = to[raw.idx[i * 3 + 1]], c = to[raw.idx[i * 3 + 2]]; if (a !== b && b !== c && a !== c) { idx.push(a, b, c); area.push(raw.area[i]); } }
    best = { ...raw, pos: Float32Array.from(sum, (v, i) => v / cnt[(i / 3) | 0]), idx: Uint32Array.from(idx), area: Uint8Array.from(area), ...(raw.rgb ? { rgb: Uint8Array.from(col) } : {}) };
    if (area.length <= onScreen * 1.25) break; h *= Math.sqrt(area.length / onScreen);
  }
  views.set(raw, best); return best;
}

/** Pairs up triangle edges by sorting, which stays fast on large files. */
function edges(nv: number, I: Uint32Array) {
  const n = I.length, key = new Float64Array(n), at = new Uint32Array(n).map((_, i) => i);
  for (let i = 0; i < n; i++) { const a = I[i], b = I[i - (i % 3) + ((i + 1) % 3)]; key[i] = Math.min(a, b) * nv + Math.max(a, b); }
  at.sort((a, b) => key[a] - key[b]);
  const twin = new Int32Array(n).fill(-1); let open = 0;
  for (let i = 0; i < n; ) { let j = i + 1; while (j < n && key[at[j]] === key[at[i]]) j++; if (j - i === 2) { twin[at[i]] = at[i + 1]; twin[at[i + 1]] = at[i]; const d = (e: number) => I[e] < I[e - (e % 3) + ((e + 1) % 3)]; if (d(at[i]) === d(at[i + 1])) open++; } else open += j - i === 1 ? 1 : (j - i) % 2; i = j; }
  return { twin, open };
}
function areas(P: Float32Array, I: Uint32Array, e: { twin: Int32Array }) {
  const nt = I.length / 3, N = new Float32Array(nt * 3), A = new Float32Array(nt), up = new Int32Array(nt).map((_, i) => i);
  for (let i = 0; i < nt; i++) { const a = I[i * 3] * 3, b = I[i * 3 + 1] * 3, c = I[i * 3 + 2] * 3, u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]), x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0], l = Math.hypot(x, y, z) || 1; N.set([x / l, y / l, z / l], i * 3); A[i] = l / 2; }
  const root = (i: number) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }, cos = Math.cos((24 * Math.PI) / 180);
  for (let i = 0; i < I.length; i++) { const t = e.twin[i]; if (t < i) continue; const a = ((i / 3) | 0) * 3, b = ((t / 3) | 0) * 3; if (N[a] * N[b] + N[a + 1] * N[b + 1] + N[a + 2] * N[b + 2] > cos) up[root(a / 3)] = root(b / 3); }
  const size = new Map<number, number>(); for (let i = 0; i < nt; i++) { const r = root(i); size.set(r, (size.get(r) ?? 0) + A[i]); }
  const rank = new Map([...size].sort((a, b) => b[1] - a[1]).map(([r], i) => [r, Math.min(254, i)] as const)), area = new Uint8Array(nt);
  for (let i = 0; i < nt; i++) area[i] = rank.get(root(i))!;
  return { area, areas: Math.min(255, size.size) };
}

/** The 24 ways to put a box on a table, as rows of a rotation. */
export const TURNS: number[][] = (() => {
  const o: number[][] = [], A = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (const x of A) for (const y of A) { if (x.some((v, i) => v && y[i])) continue; o.push([...x, ...y, x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]); }
  return o.sort((a, b) => b[0] + b[4] + b[8] - (a[0] + a[4] + a[8])); // the untouched one comes first
})();
export function turnBy(rot: number, axis: 'x' | 'y' | 'z'): number {
  const q = { x: [1, 0, 0, 0, 0, -1, 0, 1, 0], y: [0, 0, 1, 0, 1, 0, -1, 0, 0], z: [0, -1, 0, 1, 0, 0, 0, 0, 1] }[axis], R = TURNS[rot], m = [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => q[r * 3] * R[c] + q[r * 3 + 1] * R[3 + c] + q[r * 3 + 2] * R[6 + c]));
  return TURNS.findIndex((t) => t.every((v, i) => v === m[i]));
}

const TUBE: Partial<Record<PartId, SegId>> = { helm: 'helm', gorget: 'torso', chest: 'torso', back: 'torso', abdomen: 'torso', belt: 'torso', upperarm: 'arm', forearm: 'fore', thigh: 'thigh', shin: 'shin' };
/** Which body length decides how long a piece should be. */
const LONG: Partial<Record<PartId, (r: Rig) => number>> = { helm: (r) => r.headH, chest: (r) => r.torsoLen, back: (r) => r.torsoLen, abdomen: (r) => r.torsoLen, belt: (r) => r.torsoLen, gorget: (r) => r.torsoLen, upperarm: (r) => r.joint.upperArm, elbow: (r) => r.elbowR, forearm: (r) => r.joint.foreArm, hand: (r) => r.body.m.height, tasset: (r) => r.joint.thigh, thigh: (r) => r.joint.thigh, knee: (r) => r.kneeR, shin: (r) => r.joint.shin, boot: (r) => r.body.m.foot, pauldron: (r) => r.deltoidR };

export interface Box { lo: V3; hi: V3 }
const boxOf = (p: ArrayLike<number>, step = 3): Box => { const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i += step) for (let k = 0; k < 3; k++) { if (p[i + k] < lo[k]) lo[k] = p[i + k]; if (p[i + k] > hi[k]) hi[k] = p[i + k]; } return { lo, hi }; };
const sizeOf = (b: Box) => b.hi.map((v, k) => v - b.lo[k]);

/** Works out unit, orientation and position by laying the file over the plate Suitwright would have made there. */
export function autoPlace(raw: Raw, plate: Solid, right: boolean): Pick<FileRef, 'rot' | 'unit' | 'pos' | 'flip'> {
  const T: V3[] = [], M: V3[] = [], pick = (p: Float32Array, out: V3[], n: number, f = 1) => { const c = p.length / 3, s = Math.max(1, Math.floor(c / n)); for (let i = 0; i < c; i += s) out.push([p[i * 3] * f, p[i * 3 + 1], p[i * 3 + 2]]); };
  pick(plate.pos, T, 260);
  // Spread samples evenly over the surface, because detailed files crowd their vertices in small places.
  const I = raw.idx, P = raw.pos, nt = I.length / 3; let sum = 0; const cum = new Float64Array(nt);
  for (let i = 0; i < nt; i++) { const a = I[i * 3] * 3, b = I[i * 3 + 1] * 3, c = I[i * 3 + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]; sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); cum[i] = sum; }
  for (let k = 0, i = 0; k < 260; k++) { const g = ((k + 0.5) / 260) * sum; while (cum[i] < g) i++; const m = [0, 1, 2].map((e) => (P[I[i * 3] * 3 + e] + P[I[i * 3 + 1] * 3 + e] + P[I[i * 3 + 2] * 3 + e]) / 3) as V3; M.push([right ? -m[0] : m[0], m[1], m[2]]); }
  const tb = boxOf(plate.pos), ts = sizeOf(tb), tc = tb.lo.map((v, k) => (v + tb.hi[k]) / 2), td = Math.hypot(...ts), rb = sizeOf(boxOf(raw.pos)), rd = Math.hypot(...rb);
  const unit = [1, 10, 25.4, 1000, 0.1].map((u) => [u, Math.abs(Math.log((rd * u) / td))]).sort((a, b) => a[1] - b[1] - (a[0] === 1 && a[1] < 0.75 ? 9 : 0) + (b[0] === 1 && b[1] < 0.75 ? 9 : 0))[0][0];
  let best = 0, score = 1e18;
  TURNS.forEach((R, r) => {
    const q = M.map((p) => [0, 1, 2].map((k) => R[k * 3] * p[0] + R[k * 3 + 1] * p[1] + R[k * 3 + 2] * p[2])), b = boxOf(q.flat()), s = sizeOf(b), mid = b.lo.map((v, k) => (v + b.hi[k]) / 2), f = td / Math.hypot(...s);
    let d = 0;
    for (const p of q) { let m = 1e9; for (const t of T) { const e = ((p[0] - mid[0]) * f + tc[0] - t[0]) ** 2 + ((p[1] - mid[1]) * f + tc[1] - t[1]) ** 2 + ((p[2] - mid[2]) * f + tc[2] - t[2]) ** 2; if (e < m) m = e; } d += Math.sqrt(m); }
    for (let i = 0; i < T.length; i += 2) { const t = T[i]; let m = 1e9; for (const p of q) { const e = ((p[0] - mid[0]) * f + tc[0] - t[0]) ** 2 + ((p[1] - mid[1]) * f + tc[1] - t[1]) ** 2 + ((p[2] - mid[2]) * f + tc[2] - t[2]) ** 2; if (e < m) m = e; } d += 2 * Math.sqrt(m); }
    if (d < score * 0.985) { score = d; best = r; }
  });
  return { rot: best, unit, pos: [0, 0, 0], flip: right };
}

/** Tells bodies apart, so a piece carved for exactly this one is not bent again. */
export const bodyKey = (rig: Rig) => { let h = 0x811c9dc5; for (const c of JSON.stringify([rig.body.m, rig.body.frame])) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };

export interface FitReport { /** Smallest gap between skin and file, mm. */ min: number; /** Usual gap. */ mid: number; size: V3; /** Wall thickness: thin places and typical. */ thin: number; wall: number }
export interface Fitted { solid: Solid; report: FitReport }
const NL = 40, NA = 72, TAU = Math.PI * 2;

/** Radii where rays from the limb's axis first and next meet the file, per level and angle. */
function cavity(p: Float32Array, I: Uint32Array, y0: number, y1: number, centre: (y: number) => [number, number]) {
  const first = new Float32Array(NL * NA).fill(NaN), second = new Float32Array(NL * NA).fill(NaN), ys = Array.from({ length: NL }, (_, l) => lerp(y0, y1, (l + 0.5) / NL)), cs = ys.map(centre), dy = (y1 - y0) / NL;
  for (let i = 0; i < I.length; i += 3) {
    const v = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3], a = Math.min(p[v[0] + 1], p[v[1] + 1], p[v[2] + 1]), b = Math.max(p[v[0] + 1], p[v[1] + 1], p[v[2] + 1]);
    for (let l = Math.max(0, Math.ceil((a - y0) / dy - 0.5)); l <= Math.min(NL - 1, Math.floor((b - y0) / dy - 0.5)); l++) {
      const y = ys[l], c: number[] = [];
      for (let e = 0; e < 3; e++) { const q = v[e], w = v[(e + 1) % 3], s = p[q + 1] - y, t = p[w + 1] - y; if (s < 0 !== t < 0) { const f = s / (s - t); c.push(p[q] + (p[w] - p[q]) * f - cs[l][0], p[q + 2] + (p[w + 2] - p[q + 2]) * f - cs[l][1]); } }
      if (c.length !== 4) continue;
      let t0 = Math.atan2(c[0], c[1]), t1 = Math.atan2(c[2], c[3]); if (t1 - t0 > Math.PI) t0 += TAU; else if (t0 - t1 > Math.PI) t1 += TAU;
      const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
      for (let k = Math.ceil((lo / TAU) * NA); k <= Math.floor((hi / TAU) * NA); k++) {
        const th = (k / NA) * TAU, dx = Math.sin(th), dz = Math.cos(th), ex = c[2] - c[0], ez = c[3] - c[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue;
        const r = (c[0] * ez - c[1] * ex) / den; if (r <= 1) continue;
        const j = l * NA + (((k % NA) + NA) % NA); if (!(r >= first[j])) { second[j] = first[j]; first[j] = r; } else if (r > first[j] + 0.25 && !(r >= second[j])) second[j] = r;
      }
    }
  }
  return { first, second, ys, cs };
}

/** Solves a small symmetric system. */
function solve(A: number[][], b: number[]) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  return M.map((r, i) => r[n] / r[i]);
}
const terms = (th: number, v: number) => { const a = [1, Math.cos(th), Math.sin(th), Math.cos(2 * th)]; return [...a, ...a.map((x) => x * v)]; };
const makerRig = new Map<number, Rig>();
const maker = (h: number) => { let r = makerRig.get(h); if (!r) makerRig.set(h, (r = rigFor(makeBody({ id: 'm' + h, name: '', height: h, weight: 24 * (h / 1000) ** 2, frame: 'even' })))); return r; };

/** Puts a file on a body. The result is in the frame of the bone that carries the piece, always as a left piece. */
export function fitFile(rig: Rig, r: Recipe, id: PartId, f: FileRef, raw: Raw, plate: Solid, want: { w: number; d: number; l: number; room: number }): Fitted {
  const same = !!f.from?.body && f.from.body === bodyKey(rig), n = raw.pos.length / 3, p = new Float32Array(raw.pos.length), R = TURNS[f.rot] ?? TURNS[0], u = f.unit * f.size, sx = f.flip ? -1 : 1, len = LONG[id] ? LONG[id]!(rig) / LONG[id]!(maker(f.madeFor)) : 1, seg = TUBE[id] ? rig.seg[TUBE[id]!] : null, k = seg ? 1 : lerp(1, len, f.follow);
  for (let i = 0; i < n; i++) { const x = raw.pos[i * 3] * sx, y = raw.pos[i * 3 + 1], z = raw.pos[i * 3 + 2]; p[i * 3] = (R[0] * x + R[1] * y + R[2] * z) * u * k * want.w; p[i * 3 + 1] = (R[3] * x + R[4] * y + R[5] * z) * u * lerp(1, len, f.follow) * want.l; p[i * 3 + 2] = (R[6] * x + R[7] * y + R[8] * z) * u * k * want.d; }
  const b = boxOf(p), t = boxOf(plate.pos), mid = (q: Box, a: number) => (q.lo[a] + q.hi[a]) / 2;
  let ox = mid(t, 0) - mid(b, 0), oy = mid(t, 1) - mid(b, 1), oz = mid(t, 2) - mid(b, 2);
  const pad = r.pad * (id === 'helm' ? 1 : 0.85) + (id === 'helm' ? 4 : 0) + want.room;
  if (id === 'helm' && !f.from) { // hang the inside of the crown a padding above the head
    let roof = 1e9; const top = mid(b, 1); for (let i = 0; i < n; i++) if (Math.hypot(p[i * 3] - mid(b, 0), p[i * 3 + 2] - mid(b, 2)) < 38 && p[i * 3 + 1] > top && p[i * 3 + 1] < roof) roof = p[i * 3 + 1];
    if (roof < 1e8) oy = rig.headH + pad - roof;
  }
  ox += f.pos[0]; oy += f.pos[1]; oz += f.pos[2];
  for (let i = 0; i < n; i++) { p[i * 3] += ox; p[i * 3 + 1] += oy; p[i * 3 + 2] += oz; }
  const rep: FitReport = { min: NaN, mid: NaN, size: [0, 0, 0], thin: NaN, wall: NaN }; let grid: InnerGrid | undefined;
  if (seg) {
    const bb = boxOf(p), y0 = bb.lo[1], y1 = bb.hi[1], C = (y: number): [number, number] => { const g = seg.at(y); return [g.cx, g.cz]; };
    const skin = (y: number, th: number) => { const q = seg.point(y, th), g = seg.at(y); return Math.hypot(q[0] - g.cx, q[2] - g.cz); };
    const ch = cavity(p, raw.idx, y0, y1, C), need: { a: number[]; d: number }[] = [], V = (y: number) => ((y - y0) / (y1 - y0)) * 2 - 1;
    for (let l = 0; l < NL; l++) for (let a = 0; a < NA; a++) { const q = ch.first[l * NA + a]; if (q > 0 && q < 420 && !(id === 'helm' && ch.ys[l] > rig.headH * 0.82)) { const th = (a / NA) * TAU; need.push({ a: terms(th, V(ch.ys[l])), d: skin(ch.ys[l], th) + pad - q }); } }
    let w = new Array(8).fill(0);
    if (need.length > 30) {
      // Leans towards the tight spots: a flared cuff may stay wide, a wrist may not pinch.
      for (let it = 0; it < 14; it++) { const A = Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => (i === j ? need.length * (i === 0 ? 1e-6 : 0.006) : 0))), B = new Array(8).fill(0); for (const q of need) { let e = -q.d; for (let i = 0; i < 8; i++) e += w[i] * q.a[i]; const g = e < 0 ? 5 : 1 / (1 + (e / 14) ** 2); for (let i = 0; i < 8; i++) { B[i] += g * q.a[i] * q.d; for (let j = 0; j < 8; j++) A[i][j] += g * q.a[i] * q.a[j]; } } w = solve(A, B); }
    }
    const D = (y: number, th: number) => { const q = terms(th, clamp(V(y), -1, 1)); let s = 0; for (let i = 0; i < 8; i++) s += w[i] * q[i]; return same ? 0 : clamp(s, -70, 90) * f.follow; };
    for (let i = 0; i < n; i++) { const y = p[i * 3 + 1], [cx, cz] = C(y), dx = p[i * 3] - cx, dz = p[i * 3 + 2] - cz, q = Math.hypot(dx, dz); if (q < 1e-3) continue; const s = (q + D(y, Math.atan2(dx, dz)) * smooth(q / 55)) / q; p[i * 3] = cx + dx * s; p[i * 3 + 2] = cz + dz * s; }
    // The inside surface again, now on your body: used to report the fit and to seat joints and codes.
    const pts = new Float32Array(NL * NA * 3), ok = new Uint8Array(NL * NA), gaps: number[] = [], walls: number[] = [];
    for (let l = 0; l < NL; l++) for (let a = 0; a < NA; a++) { const j = l * NA + a, q = ch.first[j], th = (a / NA) * TAU, y = ch.ys[l]; if (!(q > 0 && q < 420)) continue; const z = q + D(y, th) * smooth(q / 55); pts.set([ch.cs[l][0] + z * Math.sin(th), y, ch.cs[l][1] + z * Math.cos(th)], j * 3); ok[j] = 1; if (!(id === 'helm' && (y > rig.headH * 0.8 || (f.from?.look && y < rig.headH * 0.22)))) gaps.push(z - skin(y, th)); if (ch.second[j] > q) walls.push(ch.second[j] - q); }
    const jump = (i: number, j: number) => Math.hypot(pts[i * 3] - pts[j * 3], pts[i * 3 + 2] - pts[j * 3 + 2]) > 20, round = (l: number) => { for (let a = 0; a < NA; a++) if (!ok[l * NA + a]) return false; return true; };
    const closed = [0.3, 0.5, 0.7].every((q) => round(Math.floor(q * NL))), nS = closed ? NA : NA + 1, G = new Float32Array(nS * NL * 3), K = new Uint8Array(closed ? nS * (NL - 1) : (nS - 1) * (NL - 1)), nr = new Float32Array(G.length);
    // An open piece is unrolled from its gap, so the seam of the grid never crosses the plate.
    // A closed one starts at the back, so its middle is the front.
    let cut0 = NA >> 1; if (!closed) { cut0 = 0; let bestGap = -1; for (let a = 0; a < NA; a++) { let g = 0; while (g < NA) { let any = 0; for (let l = 0; l < NL; l++) any += ok[l * NA + ((a + g) % NA)]; if (any > NL * 0.15) break; g++; } if (g > bestGap) { bestGap = g; cut0 = (a + (g >> 1)) % NA; } } if (bestGap < 2) cut0 = NA >> 1; }
    const src = (i: number, l: number) => l * NA + ((i + cut0) % NA);
    for (let l = 0; l < NL; l++) for (let i = 0; i < nS; i++) for (let e = 0; e < 3; e++) G[(l * nS + i) * 3 + e] = pts[src(i, l) * 3 + e];
    const cS = closed ? nS : nS - 1;
    for (let l = 0; l < NL - 1; l++) for (let i = 0; i < cS; i++) { const q = [src(i, l), src(i + 1, l), src(i, l + 1), src(i + 1, l + 1)]; K[l * cS + i] = q.every((j) => ok[j]) && !jump(q[0], q[1]) && !jump(q[2], q[3]) && !jump(q[0], q[2]) && !jump(q[1], q[3]) ? 1 : 0; }
    for (let l = 0; l < NL; l++) for (let i = 0; i < nS; i++) { const g = (a: number, m: number) => { const j = (clamp(m, 0, NL - 1) * nS + (closed ? (a + nS) % nS : clamp(a, 0, nS - 1))) * 3; return [G[j], G[j + 1], G[j + 2]]; }, A = g(i + 1, l), B = g(i - 1, l), Q = g(i, l + 1), S = g(i, l - 1), x = [A[0] - B[0], A[1] - B[1], A[2] - B[2]], y = [Q[0] - S[0], Q[1] - S[1], Q[2] - S[2]], m = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], h = Math.hypot(...m) || 1; nr.set(m.map((v) => v / h), (l * nS + i) * 3); }
    if (K.some((v) => v)) grid = { nS, nT: NL, closed, pts: G, nrm: nr, keep: K };
    const pc = (a: number[], q: number) => { a.sort((x, y) => x - y); return a.length ? a[Math.floor(q * (a.length - 1))] : NaN; };
    rep.min = pc(gaps, f.from?.look ? 0.05 : 0.02); rep.mid = pc(gaps, 0.5); rep.thin = pc(walls, 0.05); rep.wall = pc(walls, 0.5);
  }
  const z = boxOf(p), idx = raw.idx.slice(), zone = new Uint8Array(idx.length / 3); rep.size = sizeOf(z) as V3;
  if ((f.flip ? 1 : 0) % 2) for (let i = 0; i < idx.length; i += 3) { const q = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = q; }
  if (f.areas) for (let i = 0; i < zone.length; i++) zone[i] = f.areas[raw.area[i]] ?? 0;
  return { solid: { pos: p, idx, zone, grid, ...(raw.rgb && f.own ? { rgb: raw.rgb } : {}) }, report: rep };
}

const WORDS: [RegExp, PartId][] = [[/visor|lens/, 'visor'], [/helm|helmet|mask|casque/, 'helm'], [/crest|horn|plume|antenna/, 'crest'], [/gorget|collar|neck/, 'gorget'], [/back|spine|dos/, 'back'], [/chest|breast|torso|cuirass|plastron|front/, 'chest'], [/abd|\bab\b|abs|stomach|belly|cod/, 'abdomen'], [/belt|waist|buckle/, 'belt'], [/pauldron|shoulder|epaul/, 'pauldron'], [/bicep|upper.?arm|rerebrace/, 'upperarm'], [/elbow|couter/, 'elbow'], [/hand|glove|knuckle|finger/, 'hand'], [/forearm|gauntlet|vambrace|bracer|lower.?arm|wrist/, 'forearm'], [/tasset|hip|skirt|fauld/, 'tasset'], [/knee|poleyn/, 'knee'], [/thigh|cuisse|upper.?leg|quad/, 'thigh'], [/shin|greave|calf|lower.?leg/, 'shin'], [/boot|shoe|foot|sabaton|toe/, 'boot']];
/** Guesses from a file name what the piece is and which side it belongs to. */
export function guessPiece(name: string): { part: PartId | null; side: 'L' | 'R' | null } {
  const s = name.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.()]+/g, ' ');
  return { part: WORDS.find(([w]) => w.test(s))?.[1] ?? null, side: /\b(l|left|links|gauche)\b/.test(s) ? 'L' : /\b(r|right|rechts|droite?)\b/.test(s) ? 'R' : null };
}
