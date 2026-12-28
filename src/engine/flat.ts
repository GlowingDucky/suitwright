import { patchSize, type PatchSpec } from './patch';
import { type V3 } from './vec';

/**
 * The flat pattern of a plate. A plate is drawn on in centimetres of real surface, so a square on the pattern is a
 * square on the suit, also where the neckline dips or the waist narrows. u and v run from 0 to 1 over the middle
 * width and height of the plate and go past that where it is wider or longer.
 */
export interface Flat {
  W: number; H: number;
  /** Place on the pattern of a point on the plate. */
  at: (s: number, t: number) => [number, number];
  /** The other way around. */
  inv: (u: number, v: number) => [number, number];
  /** Stretches of the plate that a square on the pattern can touch, with a little room around it. */
  near: (u: number, v: number, rx: number, ry: number) => [number, number, number, number][];
  /** Outer limits on the pattern: left, right, bottom, top. */
  box: [number, number, number, number];
}
const N = 48;

export function flatten(p: Pick<PatchSpec, 'surf' | 'closed' | 'pole'>, base: Pick<PatchSpec, 'surf'> = p): Flat {
  const { W, H } = patchSize(base.surf), n1 = N + 1, U = new Float64Array(n1 * n1), Vv = new Float64Array(n1 * n1), pt: V3[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pt.push(p.surf(i / N, j / N));
  const a = base.surf(0.5, 0), b = base.surf(0.5, 1), up = Math.abs(b[1] - a[1]) > 0.75 * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), dir = b[1] >= a[1] ? 1 : -1, M = N / 2;
  const gap = (x: V3, y: V3, flat: boolean) => Math.hypot(x[0] - y[0], flat ? 0 : x[1] - y[1], x[2] - y[2]);
  for (let j = 0; j <= N; j++) {
    const o = j * n1; U[o + M] = 0.5;
    for (let i = M + 1; i <= N; i++) U[o + i] = U[o + i - 1] + gap(pt[o + i], pt[o + i - 1], up) / W;
    for (let i = M - 1; i >= 0; i--) U[o + i] = U[o + i + 1] - gap(pt[o + i], pt[o + i + 1], up) / W;
  }
  for (let i = 0; i <= N; i++) { Vv[i] = up ? (dir * (pt[i][1] - a[1])) / H : 0; for (let j = 1; j <= N; j++) Vv[j * n1 + i] = Vv[(j - 1) * n1 + i] + gap(pt[j * n1 + i], pt[(j - 1) * n1 + i], false) / H; }
  let ls = NaN, lt = NaN, lo: [number, number] = [0, 0]; // many shapes ask for the same spot in a row
  const at = (s: number, t: number): [number, number] => { if (s === ls && t === lt) return lo; ls = s; lt = t; return (lo = place(s, t)); };
  const place = (s: number, t: number): [number, number] => {
    let turn = 0; if (p.closed) { while (s < 0) { s++; turn--; } while (s > 1) { s--; turn++; } }
    const x = s * N, y = t * N, i = Math.min(N - 1, Math.max(0, Math.floor(x))), j = Math.min(N - 1, Math.max(0, Math.floor(y))), fx = x - i, fy = y - j, k = j * n1 + i;
    const mix = (g: Float64Array) => (g[k] * (1 - fx) + g[k + 1] * fx) * (1 - fy) + (g[k + n1] * (1 - fx) + g[k + n1 + 1] * fx) * fy;
    const u = mix(U); if (!turn) return [u, mix(Vv)];
    const lo = U[j * n1] * (1 - fy) + U[(j + 1) * n1] * fy, hi = U[j * n1 + N] * (1 - fy) + U[(j + 1) * n1 + N] * fy;
    return [u + turn * (hi - lo), mix(Vv)];
  };
  const inv = (u: number, v: number): [number, number] => {
    let k = 0, d = 1e18; for (let q = 0; q < U.length; q++) { const e = ((U[q] - u) * W) ** 2 + ((Vv[q] - v) * H) ** 2; if (e < d) { d = e; k = q; } }
    let s = (k % n1) / N, t = Math.floor(k / n1) / N;
    for (let n = 0; n < 8; n++) {
      const e = 1e-3, [x, y] = at(s, t), s1 = s > 0.5 ? s - e : s + e, t1 = t > 0.5 ? t - e : t + e, [xs, ys] = at(s1, t), [xt, yt] = at(s, t1), A = (xs - x) / (s1 - s), B = (xt - x) / (t1 - t), C = (ys - y) / (s1 - s), D = (yt - y) / (t1 - t), det = A * D - B * C;
      if (Math.abs(det) < 1e-6) break;
      s += ((u - x) * D - (v - y) * B) / det; t += ((v - y) * A - (u - x) * C) / det; s = Math.min(1.2, Math.max(-0.2, s)); t = Math.min(1.2, Math.max(-0.2, t));
    }
    return [s, t];
  };
  const near: Flat['near'] = (u, v, rx, ry) => {
    const o: [number, number, number, number][] = [];
    for (const turn of p.closed ? [0, -1, 1] : [0]) {
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (let j = 0; j <= N; j++) { const g = turn * (U[j * n1 + N] - U[j * n1]); for (let i = 0; i <= N; i++) { const k = j * n1 + i; if (Math.abs(U[k] + g - u) > rx + 1 / N || Math.abs(Vv[k] - v) > ry + 1 / N) continue; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); } }
      if (x1 >= x0) o.push([(x0 - 1) / N, (x1 + 1) / N, (y0 - 1) / N, (y1 + 1) / N]);
    }
    return o;
  };
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (let q = 0; q < U.length; q++) { u0 = Math.min(u0, U[q]); u1 = Math.max(u1, U[q]); v0 = Math.min(v0, Vv[q]); v1 = Math.max(v1, Vv[q]); }
  return { W, H, at, inv, near, box: [u0, u1, v0, v1] };
}
