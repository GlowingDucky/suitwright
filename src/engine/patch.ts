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
  | { k: 'hole'; s0: number; s1: number; t0: number; t1: number };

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
export interface Solid { pos: Float32Array; idx: Uint32Array; zone: Uint8Array; grid?: InnerGrid }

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
    } else {
      S(f.s0, f.s1); T(f.t0, f.t1);
      holes.push(f);
    }
  }

  const ss = lines(sl, spacing / W, 0.25 / W), ts = lines(tl, spacing / H, 0.25 / H);
  if (p.closed) ss.pop();
  const nS = ss.length, nT = ts.length, cS = p.closed ? nS : nS - 1, cT = nT - 1;

  const N = nS * nT, pts = new Float32Array(N * 3), nrm = new Float32Array(N * 3), out = new Float32Array(N * 3);
  const e = 1e-3, minWall = Math.min(p.thick, 1.6);
  for (let j = 0; j < nT; j++) {
    const t = ts[j], polar = p.pole && j === nT - 1;
    for (let i = 0; i < nS; i++) {
      const s = polar ? 0 : ss[i];
      const b = p.surf(s, t);
      let n: V3;
      if (polar) n = [0, 1, 0];
      else {
        const s0 = p.closed ? s - e : Math.max(0, s - e), s1 = p.closed ? s + e : Math.min(1, s + e);
        const t0 = Math.max(0, t - e), t1 = Math.min(1, t + e);
        n = norm(cross(sub(p.surf(s1, t), p.surf(s0, t)), sub(p.surf(s, t1), p.surf(s, t0))));
      }
      let h = 0;
      for (const f of hf) h += f(s, t);
      const o = p.off(s, t), q = add(b, mul(n, o)), w = add(b, mul(n, o + Math.max(minWall, p.thick + h)));
      const k = (j * nS + i) * 3;
      pts.set(q, k); nrm.set(n, k); out.set(w, k);
    }
  }

  const keep = new Uint8Array(cS * cT).fill(1), cz = new Uint8Array(cS * cT).fill(Z[p.base ?? 'primary']);
  for (let j = 0; j < cT; j++)
    for (let i = 0; i < cS; i++) {
      const s = (ss[i] + (i + 1 < nS ? ss[i + 1] : 1)) / 2, t = (ts[j] + ts[j + 1]) / 2, c = j * cS + i;
      for (const h of holes) if (s > h.s0 && s < h.s1 && t > h.t0 && t < h.t1) keep[c] = 0;
      for (const f of zf) { const z = f(s, t); if (z >= 0) cz[c] = z; }
    }

  // Outer vertices first, then inner. The pole row collapses to its first vertex.
  const V = (i: number, j: number) => (p.pole && j === nT - 1 ? j * nS : j * nS + (i % nS));
  const idx: number[] = [], zone: number[] = [];
  const tri = (a: number, b: number, c: number, z: number) => { if (a !== b && b !== c && a !== c) { idx.push(a, b, c); zone.push(z); } };
  const K = (i: number, j: number) => {
    if (j < 0 || j >= cT) return 0;
    if (p.closed) i = (i + cS) % cS;
    return i < 0 || i >= cS ? 0 : keep[j * cS + i];
  };
  for (let j = 0; j < cT; j++)
    for (let i = 0; i < cS; i++) {
      if (!K(i, j)) continue;
      const z = cz[j * cS + i], a = V(i, j), b = V(i + 1, j), c = V(i, j + 1), d = V(i + 1, j + 1);
      tri(a, b, d, z); tri(a, d, c, z);
      tri(a + N, d + N, b + N, 1); tri(a + N, c + N, d + N, 1);
      const wall = (x: number, y: number) => { tri(x, y, y + N, z); tri(x, y + N, x + N, z); };
      if (!K(i - 1, j)) wall(a, c);
      if (!K(i + 1, j)) wall(d, b);
      if (!K(i, j - 1)) wall(b, a);
      if (!K(i, j + 1) && !(p.pole && j === cT - 1)) wall(c, d);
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
    grid: { nS, nT, closed: !!p.closed, pts, nrm, keep },
  };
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
  return { pos: flip(s.pos), idx, zone: s.zone, grid: s.grid && { ...s.grid, pts: flip(s.grid.pts), nrm: flip(s.grid.nrm) } };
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

export interface DrawMesh { pos: Float32Array; nrm: Float32Array; /** Above 0 on outside edges, where paint chips. Below 0 in corners, where dirt sits. */ edge: Float32Array; groups: { start: number; count: number; zone: number }[] }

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
  const cos = Math.cos((crease * Math.PI) / 180), oe = new Float32Array(nt * 3);
  const op = new Float32Array(nt * 9), on = new Float32Array(nt * 9), groups: DrawMesh['groups'] = [];
  let w = 0;
  for (let z = 0; z < ZONES.length; z++) {
    const start = w / 3;
    for (let i = 0; i < nt; i++) {
      if (zone[i] !== z) continue;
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
        on[w] = x / l; on[w + 1] = y / l; on[w + 2] = q / l; oe[w / 3] = curve[v];
        w += 3;
      }
    }
    if (w / 3 > start) groups.push({ start, count: w / 3 - start, zone: z });
  }
  return { pos: op, nrm: on, edge: oe, groups };
}

export const facing = (n: V3, d: V3) => dot(n, d);
