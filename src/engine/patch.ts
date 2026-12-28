import { type V3, add, clamp, cross, dot, len, mul, norm, sub } from './vec';

/**
 * A plate is a rectangular (s, t) grid laid on the body: s runs around, t runs up. The inner face sits a
 * clearance away from the skin, the outer face adds wall thickness plus relief. Every feature owns grid
 * lines, so edges stay crisp and the result is a closed solid without a single boolean operation.
 */
export const ZONES = ['primary', 'secondary', 'trim', 'glow'] as const;
export type Zone = (typeof ZONES)[number];
const Z: Record<Zone, number> = { primary: 0, secondary: 1, trim: 2, glow: 3 };

export type Feature =
  | { k: 'plate'; s0: number; s1: number; t0: number; t1: number; h: number; zone?: Zone; bevel?: number }
  | { k: 'lames'; t0: number; t1: number; n: number; h: number; s0?: number; s1?: number; band?: Zone }
  | { k: 'ridge'; s: number; w: number; h: number }
  | { k: 'flutes'; s0: number; s1: number; t0: number; t1: number; n: number; h: number }
  | { k: 'rim'; w: number; h: number; zone?: Zone; sides?: string }
  | { k: 'hole'; s0: number; s1: number; t0: number; t1: number }
  | { k: 'mark'; d: (s: number, t: number) => number; up: number; bevel: number; zone?: Zone; hole?: boolean; dome?: boolean; box: [number, number, number, number][]; corners?: [number, number][] };

export interface PatchSpec {
  surf: (s: number, t: number) => V3;
  off: (s: number, t: number) => number;
  thick: number;
  closed?: boolean;
  pole?: boolean;
  base?: Zone;
  features: Feature[];
}

export interface InnerGrid { nS: number; nT: number; closed: boolean; pts: Float32Array; nrm: Float32Array; keep: Uint8Array }
export interface Solid { pos: Float32Array; idx: Uint32Array; zone: Uint8Array; grid?: InnerGrid; /** Own colour per point, for files that bring one. */ rgb?: Uint8Array }

/** Arc length across and along a plate, measured on its mid lines. */
export function patchSize(surf: PatchSpec['surf'], n = 24) {
  let W = 0, H = 0;
  for (let i = 0; i < n; i++) {
    W += len(sub(surf((i + 1) / n, 0.5), surf(i / n, 0.5)));
    H += len(sub(surf(0.5, (i + 1) / n), surf(0.5, i / n)));
  }
  return { W, H };
}

const ramp = (x: number, w: number) => clamp(x / w, 0, 1);

export function buildPatch(p: PatchSpec, spacing = 5): Solid {
  const { W, H } = patchSize(p.surf);
  const sl: number[] = [0, 1], tl: number[] = [0, 1];
  const S = (...v: number[]) => sl.push(...v), T = (...v: number[]) => tl.push(...v);
  const hf: ((s: number, t: number) => number)[] = [];
  const zf: ((s: number, t: number) => number)[] = [];
  const holes: { s0: number; s1: number; t0: number; t1: number }[] = [];
  const marks: Extract<Feature, { k: 'mark' }>[] = [];
  const inside = (f: { s0: number; s1: number; t0: number; t1: number }) => (s: number, t: number) => s > f.s0 && s < f.s1 && t > f.t0 && t < f.t1;

  for (const f of p.features) {
    if (f.k === 'plate') {
      const bs = (f.bevel ?? 2) / W, bt = (f.bevel ?? 2) / H;
      if (f.s1 - f.s0 < bs * 2.2 || f.t1 - f.t0 < bt * 2.2) continue;
      S(f.s0, f.s0 + bs, f.s1 - bs, f.s1); T(f.t0, f.t0 + bt, f.t1 - bt, f.t1);
      hf.push((s, t) => f.h * Math.min(ramp(s - f.s0, bs), ramp(f.s1 - s, bs), ramp(t - f.t0, bt), ramp(f.t1 - t, bt)));
      if (f.zone) { const q = inside(f), z = Z[f.zone]; zf.push((s, t) => (q(s, t) ? z : -1)); }
    } else if (f.k === 'lames') {
      const step = (f.t1 - f.t0) / f.n, e = Math.min(0.9 / H, step * 0.2), b = Math.min(5 / H, step * 0.3);
      for (let i = 0; i <= f.n; i++) { T(f.t0 + i * step - e, f.t0 + i * step); if (f.band && i < f.n) T(f.t0 + i * step + b); }
      const s0 = f.s0 ?? -1, s1 = f.s1 ?? 2;
      if (f.s0 !== undefined) S(s0, s0 + 2 / W, s1 - 2 / W, s1);
      hf.push((s, t) => {
        if (t < f.t0 - e || t > f.t1 || s < s0 || s > s1) return 0;
        const side = f.s0 === undefined ? 1 : Math.min(ramp(s - s0, 2 / W), ramp(s1 - s, 2 / W));
        const x = (t - f.t0) / step;
        if (x < 0) return side * f.h * (1 + x / (e / step));
        const u = x - Math.floor(x + 1e-7), top = 1 - e / step;
        if (u > top && x < f.n - 0.5) return side * f.h * ((u - top) / (1 - top));
        return side * f.h * Math.max(0, 1 - u / top);
      });
      if (f.band) {
        const z = Z[f.band];
        zf.push((s, t) => {
          if (t < f.t0 || t > f.t1 || s < s0 || s > s1) return -1;
          const x = (t - f.t0) / step;
          return (x - Math.floor(x)) * step < b ? z : -1;
        });
      }
    } else if (f.k === 'ridge') {
      S(f.s - f.w, f.s, f.s + f.w);
      hf.push((s) => f.h * Math.max(0, 1 - Math.abs(s - f.s) / f.w));
    } else if (f.k === 'flutes') {
      const w = (f.s1 - f.s0) / f.n;
      for (let i = 0; i <= f.n * 2; i++) S(f.s0 + (i * w) / 2);
      T(f.t0, f.t1);
      const fade = Math.min(0.12, (f.t1 - f.t0) / 3);
      T(f.t0 + fade, f.t1 - fade);
      hf.push((s, t) => {
        if (s < f.s0 || s > f.s1 || t < f.t0 || t > f.t1) return 0;
        const x = ((s - f.s0) / w) % 1;
        return f.h * (1 - Math.abs(2 * x - 1)) * Math.min(ramp(t - f.t0, fade), ramp(f.t1 - t, fade));
      });
    } else if (f.k === 'rim') {
      const ws = f.w / W, wt = f.w / H, bs = Math.min(1.8 / W, ws / 2.5), bt = Math.min(1.8 / H, wt / 2.5), sd = f.sides ?? 'lrbt';
      const l = sd.includes('l') && !p.closed, r = sd.includes('r') && !p.closed, bo = sd.includes('b'), to = sd.includes('t') && !p.pole;
      if (l) S(ws - bs, ws); if (r) S(1 - ws, 1 - ws + bs); if (bo) T(wt - bt, wt); if (to) T(1 - wt, 1 - wt + bt);
      hf.push((s, t) => f.h * Math.max(l ? ramp(ws - s, bs) : 0, r ? ramp(s - 1 + ws, bs) : 0, bo ? ramp(wt - t, bt) : 0, to ? ramp(t - 1 + wt, bt) : 0));
      if (f.zone) { const z = Z[f.zone]; zf.push((s, t) => ((l && s < ws) || (r && s > 1 - ws) || (bo && t < wt) || (to && t > 1 - wt) ? z : -1)); }
    } else if (f.k === 'mark') {
      // On a closed tube a shape may run across the seam, so its distance repeats every turn.
      const f0 = f, m = p.closed ? { ...f, d: (s: number, t: number) => Math.min(f0.d(s, t), f0.d(s - 1, t), f0.d(s + 1, t)) } : f;
      marks.push(m);
      if (!f.hole) hf.push((s, t) => { const x = ramp(-m.d(s, t), m.bevel); return m.up * (m.dome ? Math.sqrt(x * (2 - x)) : x); });
      if (f.zone) { const z = Z[f.zone]; zf.push((s, t) => (m.d(s, t) < 0 ? z : -1)); }
    } else {
      S(f.s0, f.s1); T(f.t0, f.t1);
      holes.push(f);
    }
  }

  // Drawn shapes get a finer grid under them, so their outline can follow a curve.
  const fixedS = new Set(sl), fixedT = new Set(tl);
  if (marks.length) {
    let fine = Math.max(1.6, Math.min(4, spacing * 0.55));
    for (const [list, L, a] of [[sl, W, 0], [tl, H, 2]] as const) {
      const span = marks.flatMap((m) => m.box.map((b) => [Math.max(0, b[a]), Math.min(1, b[a + 1])])).filter(([x, y]) => y > x), len = Math.min(1, span.reduce((q, [x, y]) => q + y - x, 0)) * L;
      const step = Math.max(fine, len / 230) / L, done: [number, number][] = [];
      for (const [x, y] of span) for (let i = Math.floor(x / step); i <= Math.ceil(y / step); i++) { const v = i * step; if (v > 0 && v < 1 && !done.some(([p, q]) => v >= p && v <= q)) list.push(v); if (i === Math.ceil(y / step)) done.push([x, y]); }
    }
  }
  const ss = lines(sl, spacing / W, 0.25 / W), ts = lines(tl, spacing / H, 0.25 / H);
  if (p.closed) ss.pop();
  const nS = ss.length, nT = ts.length, cS = p.closed ? nS : nS - 1, cT = nT - 1;

  const N0 = nS * nT, sv: number[] = [], tv: number[] = [], keep = new Uint8Array(cS * cT).fill(1), base = Z[p.base ?? 'primary'];
  for (let j = 0; j < nT; j++) for (let i = 0; i < nS; i++) { sv.push(ss[i]); tv.push(ts[j]); }
  const polar = (v: number) => !!p.pole && v >= N0 - nS && v < N0;
  const inHole = (s: number, t: number) => holes.some((h) => s > h.s0 && s < h.s1 && t > h.t0 && t < h.t1);
  const paint = (s: number, t: number) => { let q = base; for (const f of zf) { const z = f(s, t); if (z >= 0) q = z; } return q; };

  // Outer vertices first, then inner. The pole row collapses to its first vertex.
  const V = (i: number, j: number) => (p.pole && j === nT - 1 ? j * nS : j * nS + (i % nS));
  const idx: number[] = [], zone: number[] = [];
  const tri = (a: number, b: number, c: number, z: number) => { if (a !== b && b !== c && a !== c) { idx.push(a, b, c); zone.push(z); } };
  let N = N0;
  if (!marks.length) {
    const K = (i: number, j: number) => {
      if (j < 0 || j >= cT) return 0;
      if (p.closed) i = (i + cS) % cS;
      return i < 0 || i >= cS ? 0 : keep[j * cS + i];
    };
    const mid = (i: number) => (ss[i] + (i + 1 < nS ? ss[i + 1] : 1)) / 2;
    for (let j = 0; j < cT; j++) for (let i = 0; i < cS; i++) if (inHole(mid(i), (ts[j] + ts[j + 1]) / 2)) keep[j * cS + i] = 0;
    for (let j = 0; j < cT; j++)
      for (let i = 0; i < cS; i++) {
        if (!K(i, j)) continue;
        const z = paint(mid(i), (ts[j] + ts[j + 1]) / 2), a = V(i, j), b = V(i + 1, j), c = V(i, j + 1), d = V(i + 1, j + 1);
        tri(a, b, d, z); tri(a, d, c, z);
        tri(a + N, d + N, b + N, 1); tri(a + N, c + N, d + N, 1);
        const wall = (x: number, y: number) => { tri(x, y, y + N, z); tri(x, y + N, x + N, z); };
        if (!K(i - 1, j)) wall(a, c);
        if (!K(i + 1, j)) wall(d, b);
        if (!K(i, j - 1)) wall(b, a);
        if (!K(i, j + 1) && !(p.pole && j === cT - 1)) wall(c, d);
      }
  } else {
    const T3: number[] = [], C: number[] = [];
    for (let j = 0; j < cT; j++) for (let i = 0; i < cS; i++) {
      const a = V(i, j), b = V(i + 1, j), c = V(i, j + 1), d = V(i + 1, j + 1), k = j * cS + i;
      T3.push(a, b, d); C.push(k); if (c !== d) { T3.push(a, d, c); C.push(k); }
    }
    const S1 = new Set([...fixedS].map((v) => Math.round(v * 1e7))), S2 = new Set([...fixedT].map((v) => Math.round(v * 1e7)));
    const own: boolean[] = sv.map((s, v) => { const i = v % nS, j = (v / nS) | 0; return j === 0 || j === nT - 1 || (!p.closed && (i === 0 || i === nS - 1)) || S1.has(Math.round(s * 1e7)) || S2.has(Math.round(tv[v] * 1e7)); });
    // Sharp corners pull the nearest grid point onto them.
    for (const m of marks) for (const [s, t] of m.corners ?? []) {
      if (s <= 0 || s >= 1 || t <= 0 || t >= 1) continue;
      const near = (l: number[], x: number) => { let b = 0; for (let i = 1; i < l.length; i++) if (Math.abs(l[i] - x) < Math.abs(l[b] - x)) b = i; return b; }, v = near(ts, t) * nS + near(ss, s);
      if (!own[v]) { sv[v] = s; tv[v] = t; own[v] = true; }
    }
    for (const m of marks) for (const lift of m.hole || !m.up ? [0] : m.dome ? [0, m.bevel * 0.12, m.bevel * 0.4, m.bevel] : [0, m.bevel]) {
      carve(T3, C, sv, tv, own, polar, (s, t) => m.d(s, t) + lift, m.box, W, H, !!p.closed);
    }
    const zs: number[] = [], K3: number[] = [];
    for (let q = 0; q < C.length; q++) {
      const v = [T3[q * 3], T3[q * 3 + 1], T3[q * 3 + 2]], [s, t] = centre(v, sv, tv, polar, !!p.closed);
      if (inHole(s, t) || marks.some((m) => m.hole && m.d(s, t) < 0)) { keep[C[q]] = 0; continue; }
      K3.push(...v); zs.push(paint(s, t));
    }
    part(K3, sv, tv);
    N = sv.length;
    const far = N + 1, has = new Set<number>();
    for (let q = 0; q < K3.length; q += 3) for (let k = 0; k < 3; k++) has.add(K3[q + k] * far + K3[q + ((k + 1) % 3)]);
    for (let q = 0; q < zs.length; q++) {
      const a = K3[q * 3], b = K3[q * 3 + 1], c = K3[q * 3 + 2], z = zs[q];
      tri(a, b, c, z); tri(a + N, c + N, b + N, 1);
      for (const [x, y] of [[a, b], [b, c], [c, a]]) if (!has.has(y * far + x)) { tri(y, x, x + N, z); tri(y, x + N, y + N, z); }
    }
  }

  const pts = new Float32Array(N * 3), nrm = new Float32Array(N * 3), out = new Float32Array(N * 3), e = 1e-3, minWall = Math.min(p.thick, 1.6);
  for (let v = 0; v < N; v++) {
    const top = polar(v), s = top ? 0 : sv[v], t = tv[v], b = p.surf(s, t);
    let n: V3;
    if (top) n = [0, 1, 0];
    else {
      const s0 = p.closed ? s - e : Math.max(0, s - e), s1 = p.closed ? s + e : Math.min(1, s + e);
      const t0 = Math.max(0, t - e), t1 = Math.min(1, t + e);
      n = norm(cross(sub(p.surf(s1, t), p.surf(s0, t)), sub(p.surf(s, t1), p.surf(s, t0))));
    }
    let h = 0;
    for (const f of hf) h += f(s, t);
    const o = p.off(s, t);
    pts.set(add(b, mul(n, o)), v * 3); nrm.set(n, v * 3); out.set(add(b, mul(n, o + Math.max(minWall, p.thick + h))), v * 3);
  }

  const remap = new Int32Array(N * 2).fill(-1), pos: number[] = [];
  for (let q = 0; q < idx.length; q++) {
    const v = idx[q];
    if (remap[v] < 0) {
      remap[v] = pos.length / 3;
      const a = v < N ? out : pts, k = (v % N) * 3;
      pos.push(a[k], a[k + 1], a[k + 2]);
    }
    idx[q] = remap[v];
  }
  return {
    pos: new Float32Array(pos), idx: new Uint32Array(idx), zone: new Uint8Array(zone),
    grid: { nS, nT, closed: !!p.closed, pts: N > N0 ? pts.slice(0, N0 * 3) : pts, nrm: N > N0 ? nrm.slice(0, N0 * 3) : nrm, keep },
  };
}

/** Middle of a triangle on the (s, t) sheet, aware of the seam and of the pole, which has no s of its own. */
function centre(v: number[], sv: number[], tv: number[], polar: (v: number) => boolean, closed: boolean): [number, number] {
  let hi = 0, s = 0, n = 0;
  for (const a of v) if (!polar(a)) hi = Math.max(hi, sv[a]);
  for (const a of v) if (!polar(a)) { s += closed && hi - sv[a] > 0.5 ? sv[a] + 1 : sv[a]; n++; }
  return [s / n, (tv[v[0]] + tv[v[1]] + tv[v[2]]) / 3];
}

/** Splits triangles along the line where `d` is zero, so an outline is made of real edges. Changes the lists in place. */
function carve(T: number[], C: number[], sv: number[], tv: number[], own: boolean[], polar: (v: number) => boolean, d: (s: number, t: number) => number, box: [number, number, number, number][], W: number, H: number, closed: boolean) {
  const n0 = sv.length, near = new Uint8Array(n0);
  for (const b of box) for (let v = 0; v < n0; v++) { if (tv[v] <= b[2] || tv[v] >= b[3]) continue; const s = sv[v]; if ((s > b[0] && s < b[1]) || (closed && ((s - 1 > b[0] && s - 1 < b[1]) || (s + 1 > b[0] && s + 1 < b[1])))) near[v] = 1; }
  const val = new Map<number, number>(), room = new Map<number, number>(), hit: number[] = [];
  const gap = (a: number, b: number) => { let x = Math.abs(sv[a] - sv[b]); if (closed && x > 0.5) x = 1 - x; if (polar(a) || polar(b)) x = 0; return Math.hypot(x * W, (tv[a] - tv[b]) * H); };
  const note = (x: number, y: number) => { const l = gap(x, y), a = room.get(x), b = room.get(y); if (a === undefined || l < a) room.set(x, l); if (b === undefined || l < b) room.set(y, l); };
  for (let q = 0, n = C.length; q < n; q++) {
    const a = T[q * 3], b = T[q * 3 + 1], c = T[q * 3 + 2]; if (!near[a] && !near[b] && !near[c]) continue;
    hit.push(q); note(a, b); note(b, c); note(c, a);
  }
  for (const [v, r] of room) {
    let x = d(polar(v) ? 0.5 : sv[v], tv[v]);
    if (!own[v] && Math.abs(x) < r * 0.28) {
      const q = 0.1, gx = (d(sv[v] + q / W, tv[v]) - d(sv[v] - q / W, tv[v])) / (2 * q), gy = (d(sv[v], tv[v] + q / H) - d(sv[v], tv[v] - q / H)) / (2 * q), g = gx * gx + gy * gy;
      if (g > 0.05) {
        const s = sv[v] - (x * gx) / g / W, t = tv[v] - (x * gy) / g / H;
        if (t > 0 && t < 1 && s > 0 && s < 1 && Math.hypot((s - sv[v]) * W, (t - tv[v]) * H) < r * 0.34) { sv[v] = s; tv[v] = t; own[v] = true; x = 0; }
      }
    }
    val.set(v, Math.abs(x) < 2e-3 ? 0 : x);
  }
  const made = new Map<number, number>();
  const cross0 = (a: number, b: number) => {
    if (a > b) [a, b] = [b, a];
    const key = a * 1e7 + b, was = made.get(key); if (was !== undefined) return was;
    let sa = sv[a], sb = sv[b]; if (polar(a)) sa = sb; if (polar(b)) sb = sa;
    if (closed && Math.abs(sa - sb) > 0.5) { if (sa < sb) sa += 1; else sb += 1; }
    const fa = val.get(a)!, fb = val.get(b)!; let lo = 0, hi = 1, x = fa / (fa - fb);
    for (let i = 0; i < 12; i++) {
      const y = d(sa + (sb - sa) * x, tv[a] + (tv[b] - tv[a]) * x); if (Math.abs(y) < 1e-3) break;
      if (y > 0 === fa > 0) lo = x; else hi = x; x = (lo + hi) / 2;
    }
    x = Math.min(0.97, Math.max(0.03, x));
    let s = sa + (sb - sa) * x; if (closed && s >= 1) s -= 1;
    const v = sv.length; sv.push(s); tv.push(tv[a] + (tv[b] - tv[a]) * x); own.push(true); made.set(key, v); return v;
  };
  for (const q of hit) {
    const v = [T[q * 3], T[q * 3 + 1], T[q * 3 + 2]], f = v.map((a) => Math.sign(val.get(a)!));
    if (!(f.includes(1) && f.includes(-1))) continue;
    let first = true; const put = (a: number, b: number, c: number) => { if (first) { T[q * 3] = a; T[q * 3 + 1] = b; T[q * 3 + 2] = c; first = false; } else { T.push(a, b, c); C.push(C[q]); } };
    const z = f.indexOf(0);
    if (z >= 0) { const a = v[z], b = v[(z + 1) % 3], c = v[(z + 2) % 3], m = cross0(b, c); put(a, b, m); put(a, m, c); continue; }
    const k = f.findIndex((x, i) => x !== f[(i + 1) % 3] && x !== f[(i + 2) % 3]), a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3], x = cross0(a, b), y = cross0(c, a);
    put(a, x, y); if (gap(x, c) < gap(b, y)) { put(x, b, c); put(x, c, y); } else { put(x, b, y); put(b, c, y); }
  }
}

/** Where two parts of a plate meet in a single point, each gets a point of its own. */
function part(T: number[], sv: number[], tv: number[]) {
  const far = sv.length + 1, at = new Map<number, number>(), rim = new Map<number, number>();
  for (let i = 0; i < T.length; i++) { const q = i - (i % 3); at.set(T[i] * far + T[q + ((i + 1) % 3)], q); }
  for (const k of at.keys()) { const a = Math.floor(k / far), b = k % far; if (!at.has(b * far + a)) rim.set(a, (rim.get(a) ?? 0) + 1); }
  const round = new Map<number, number[]>();
  for (let i = 0; i < T.length; i++) if ((rim.get(T[i]) ?? 0) > 1) { const l = round.get(T[i]); l ? l.push(i - (i % 3)) : round.set(T[i], [i - (i % 3)]); }
  for (const [v, l] of round) {
    const left = new Set(l), fans: number[][] = [];
    while (left.size) {
      const fan: number[] = [], todo = [left.values().next().value!]; left.delete(todo[0]);
      while (todo.length) { const q = todo.pop()!; fan.push(q); for (const o of left) { const share = [0, 1, 2].filter((k) => T[o + k] !== v && [T[q], T[q + 1], T[q + 2]].includes(T[o + k])).length; if (share) { left.delete(o); todo.push(o); } } }
      fans.push(fan);
    }
    for (const fan of fans.slice(1)) { const n = sv.length; sv.push(sv[v]); tv.push(tv[v]); for (const q of fan) for (let k = 0; k < 3; k++) if (T[q + k] === v) T[q + k] = n; }
  }
}

/** Sorted unique grid lines with long gaps filled in. */
function lines(v: number[], gap: number, eps: number) {
  const a = v.filter((x) => x >= 0 && x <= 1).sort((x, y) => x - y), u: number[] = [0];
  for (const x of a) if (x - u[u.length - 1] > eps) u.push(x);
  if (1 - u[u.length - 1] > 1e-9) { if (1 - u[u.length - 1] < eps * 1.5) u.pop(); u.push(1); }
  const o: number[] = [];
  for (let i = 0; i < u.length - 1; i++) {
    const n = Math.max(1, Math.ceil((u[i + 1] - u[i]) / gap - 0.05));
    for (let k = 0; k < n; k++) o.push(u[i] + ((u[i + 1] - u[i]) * k) / n);
  }
  o.push(1);
  return o;
}

/** Closed tube through a list of rings with equal point counts. Used for horns, fins and antennae. */
export function loft(rings: V3[][], zone: Zone = 'primary'): Solid {
  const n = rings[0].length, pos: number[] = [], idx: number[] = [];
  for (const r of rings) for (const q of r) pos.push(...q);
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + ((i + 1) % n), c = a + n, d = b + n;
      idx.push(a, b, d, a, d, c);
    }
  const cap = (j: number, flip: boolean) => {
    const c = pos.length / 3, r = rings[j];
    let m: V3 = [0, 0, 0];
    for (const q of r) m = add(m, q);
    pos.push(...mul(m, 1 / n));
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + ((i + 1) % n);
      idx.push(c, ...(flip ? [b, a] : [a, b]));
    }
  };
  cap(0, true); cap(rings.length - 1, false);
  const s: Solid = { pos: new Float32Array(pos), idx: new Uint32Array(idx), zone: new Uint8Array(idx.length / 3).fill(Z[zone]) };
  if (volume(s) < 0) for (let i = 0; i < s.idx.length; i += 3) { const t = s.idx[i]; s.idx[i] = s.idx[i + 1]; s.idx[i + 1] = t; }
  return s;
}

export function merge(list: Solid[]): Solid {
  const pos: number[] = [], idx: number[] = [], zone: number[] = [];
  for (const s of list) {
    const o = pos.length / 3;
    for (const v of s.pos) pos.push(v);
    for (const v of s.idx) idx.push(v + o);
    for (const v of s.zone) zone.push(v);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx), zone: new Uint8Array(zone) };
}

export function mirror(s: Solid): Solid {
  const flip = (a: Float32Array) => { const o = a.slice(); for (let i = 0; i < o.length; i += 3) o[i] = -o[i]; return o; };
  const idx = s.idx.slice();
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  return { pos: flip(s.pos), idx, zone: s.zone, grid: s.grid && { ...s.grid, pts: flip(s.grid.pts), nrm: flip(s.grid.nrm) }, ...(s.rgb ? { rgb: s.rgb } : {}) };
}

export function volume(s: { pos: ArrayLike<number>; idx: ArrayLike<number> }) {
  let v = 0;
  const { pos: p, idx } = s;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

export function bounds(pos: ArrayLike<number>) {
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  return { lo, hi, size: sub(hi, lo) };
}

/** Directed edges without a partner. Zero means the solid is closed. */
export function openEdges(s: { idx: ArrayLike<number> }) {
  const e = new Map<string, number>();
  for (let i = 0; i < s.idx.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = s.idx[i + k], b = s.idx[i + ((k + 1) % 3)], f = a < b ? `${a},${b}` : `${b},${a}`;
      e.set(f, (e.get(f) ?? 0) + (a < b ? 1 : -1));
    }
  let n = 0;
  for (const v of e.values()) if (v) n++;
  return n;
}

export interface DrawMesh { pos: Float32Array; nrm: Float32Array; /** Above 0 on outside edges, where paint chips. Below 0 in corners, where dirt sits. */ edge: Float32Array; /** Source triangle of every drawn triangle. */ from: Uint32Array; rgb?: Uint8Array; groups: { start: number; count: number; zone: number }[] }

/** Unindexed triangles sorted by colour zone, smooth across gentle bends and hard across creases. */
export function toDraw(s: Solid, crease = 34): DrawMesh {
  const { pos, idx, zone } = s, nt = idx.length / 3, nv = pos.length / 3;
  const fn = new Float32Array(nt * 3), un = new Float32Array(nt * 3);
  const cnt = new Uint32Array(nv + 1);
  for (let i = 0; i < nt; i++) {
    const a = idx[i * 3] * 3, b = idx[i * 3 + 1] * 3, c = idx[i * 3 + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    fn[i * 3] = x; fn[i * 3 + 1] = y; fn[i * 3 + 2] = z;
    un[i * 3] = x / l; un[i * 3 + 1] = y / l; un[i * 3 + 2] = z / l;
    for (let k = 0; k < 3; k++) cnt[idx[i * 3 + k] + 1]++;
  }
  for (let i = 0; i < nv; i++) cnt[i + 1] += cnt[i];
  const adj = new Uint32Array(idx.length), fill = cnt.slice();
  for (let i = 0; i < idx.length; i++) adj[fill[idx[i]]++] = (i / 3) | 0;
  const curve = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    let x = 0, y = 0, z = 0;
    for (let r = cnt[v]; r < cnt[v + 1]; r++) { const f = adj[r] * 3; x += un[f]; y += un[f + 1]; z += un[f + 2]; }
    const l = Math.hypot(x, y, z) || 1; let c = 0, n = 0;
    for (let r = cnt[v]; r < cnt[v + 1]; r++) {
      const f = adj[r] * 3; let dx = -3 * pos[v * 3], dy = -3 * pos[v * 3 + 1], dz = -3 * pos[v * 3 + 2];
      for (let k = 0; k < 3; k++) { const q = idx[f + k] * 3; dx += pos[q]; dy += pos[q + 1]; dz += pos[q + 2]; }
      const d = Math.hypot(dx, dy, dz) || 1; c -= (dx * x + dy * y + dz * z) / (d * l); n++;
    }
    curve[v] = n ? c / n : 0;
  }
  const cos = Math.cos((crease * Math.PI) / 180), oe = new Float32Array(nt * 3), of = new Uint32Array(nt);
  const op = new Float32Array(nt * 9), on = new Float32Array(nt * 9), oc = s.rgb ? new Uint8Array(nt * 9) : undefined, groups: DrawMesh['groups'] = [];
  let w = 0;
  for (let z = 0; z < ZONES.length; z++) {
    const start = w / 3;
    for (let i = 0; i < nt; i++) {
      if (zone[i] !== z) continue;
      of[w / 9] = i;
      const fx = un[i * 3], fy = un[i * 3 + 1], fz = un[i * 3 + 2];
      for (let k = 0; k < 3; k++) {
        const v = idx[i * 3 + k];
        let x = 0, y = 0, q = 0;
        for (let r = cnt[v]; r < cnt[v + 1]; r++) {
          const f = adj[r] * 3;
          if (un[f] * fx + un[f + 1] * fy + un[f + 2] * fz > cos) { x += fn[f]; y += fn[f + 1]; q += fn[f + 2]; }
        }
        const l = Math.hypot(x, y, q) || 1;
        op[w] = pos[v * 3]; op[w + 1] = pos[v * 3 + 1]; op[w + 2] = pos[v * 3 + 2];
        on[w] = x / l; on[w + 1] = y / l; on[w + 2] = q / l; oe[w / 3] = curve[v]; if (oc) { oc[w] = s.rgb![v * 3]; oc[w + 1] = s.rgb![v * 3 + 1]; oc[w + 2] = s.rgb![v * 3 + 2]; }
        w += 3;
      }
    }
    if (w / 3 > start) groups.push({ start, count: w / 3 - start, zone: z });
  }
  return { pos: op, nrm: on, edge: oe, from: of, ...(oc ? { rgb: oc } : {}), groups };
}

export const facing = (n: V3, d: V3) => dot(n, d);
