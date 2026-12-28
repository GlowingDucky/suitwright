import type { Mark } from './recipe';
import { rad } from './vec';

/** Signed distance in mm to the outline of a drawn shape: below zero inside. */
export type Dist = (s: number, t: number) => number;
export const STAMP = 64;

export function packBits(on: (x: number, y: number) => boolean): string {
  const b = new Uint8Array((STAMP * STAMP) / 8);
  for (let y = 0; y < STAMP; y++) for (let x = 0; x < STAMP; x++) if (on(x, y)) b[(y * STAMP + x) >> 3] |= 1 << (x & 7);
  return btoa(Array.from(b, (c) => String.fromCharCode(c)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unpackBits(s: string): Uint8Array {
  const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), o = new Uint8Array(STAMP * STAMP);
  for (let i = 0; i < o.length; i++) o[i] = (b[i >> 3] >> (i & 7)) & 1;
  return o;
}
const fields = new Map<string, Float32Array>();
/** Distance to the edge of a bitmap in pixels, smoothed so a small picture still gives a clean outline. */
function field(bits: string): Float32Array {
  let f = fields.get(bits);
  if (f) return f;
  const m = unpackBits(bits), n = STAMP, edge: [number, number][] = [], at = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : m[y * n + x]);
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { if (at(x, y) !== at(x - 1, y)) edge.push([x - 0.5, y]); if (at(x, y) !== at(x, y - 1)) edge.push([x, y - 0.5]); }
  const raw = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let d = 1e9; for (const [a, b] of edge) d = Math.min(d, (a - x) ** 2 + (b - y) ** 2); raw[y * n + x] = Math.sqrt(d) * (at(x, y) ? -1 : 1); }
  f = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0, w = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const a = x + i, b = y + j; if (a < 0 || b < 0 || a >= n || b >= n) continue; const k = Math.exp(-(i * i + j * j) / 1.7); s += k * raw[b * n + a]; w += k; } f[y * n + x] = s / w; }
  if (fields.size > 60) fields.clear();
  fields.set(bits, f); return f;
}

/** Corner points of a free shape, rounded off when it is meant to be soft. */
export function outline(m: Mark): [number, number][] {
  let p = m.pts ?? [];
  if (m.soft) for (let k = 0, n = p.length > 10 ? 2 : 3; k < n; k++) p = p.flatMap((a, i) => { const b = p[(i + 1) % p.length]; return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]] as [number, number][]; });
  return p;
}

export function distance(m: Mark, W: number, H: number): Dist {
  const c = Math.cos(rad(m.rot)), q = Math.sin(rad(m.rot)), a = (m.w * W) / 2, b = (m.h * W) / 2, poly = m.k === 'poly' ? outline(m).map(([x, y]) => [x * W * m.w, y * W * m.w]) : [], f = m.k === 'stamp' && m.bits ? field(m.bits) : null, r = m.round * Math.min(a, b), far = reach(m) * W + 6;
  const one = (s: number, t: number) => {
    const dx = (s - m.x) * W, dy = (t - m.y) * H; if (Math.abs(dx) > far || Math.abs(dy) > far) return Math.max(Math.abs(dx), Math.abs(dy)) - far + 6; // well outside, no need to be exact
    const x = dx * c + dy * q, y = -dx * q + dy * c;
    if (m.k === 'box') { const u = Math.abs(x) - a + r, v = Math.abs(y) - b + r; return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) - r; }
    if (m.k === 'oval') { const u = Math.hypot(x / a, y / b), g = Math.hypot(x / (a * a), y / (b * b)); return g < 1e-6 ? -Math.min(a, b) : (u * (u - 1)) / g; }
    if (f) { const u = (x / (2 * a) + 0.5) * STAMP - 0.5, v = (0.5 - y / (2 * b)) * STAMP - 0.5, px = (2 * Math.min(a, b)) / STAMP, i = Math.floor(u), j = Math.floor(v), g = (e: number, w: number) => f[Math.min(STAMP - 1, Math.max(0, w)) * STAMP + Math.min(STAMP - 1, Math.max(0, e))], fx = u - i, fy = v - j, out = Math.max(-u - 0.5, u - STAMP + 0.5, -v - 0.5, v - STAMP + 0.5, 0); return ((g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy + out) * px; }
    let d = 1e18, inside = false;
    for (let i = 0, n = poly.length; i < n; i++) { const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % n], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay, k = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1))); d = Math.min(d, (wx - ex * k) ** 2 + (wy - ey * k) ** 2); if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside; }
    return Math.sqrt(d) * (inside ? -1 : 1);
  };
  return m.twin ? (s, t) => Math.min(one(s, t), one(1 - s, t)) : one;
}
/** Half the size of the smallest square around a shape, in shares of the plate width. */
export const reach = (m: Mark) => (m.k === 'poly' ? Math.max(...(m.pts ?? [[0, 0]]).map(([x, y]) => Math.hypot(x, y))) * m.w : Math.hypot(m.w, m.h) / 2);
/** Sharp corners of a shape on the plate, so the mesh can put a point exactly there. */
export function corners(m: Mark, W: number, H: number): [number, number][] {
  const c = Math.cos(rad(m.rot)), q = Math.sin(rad(m.rot)), a = (m.w * W) / 2, b = (m.h * W) / 2;
  const l: [number, number][] = m.k === 'poly' && !m.soft ? outline(m).map(([x, y]) => [x * W * m.w, y * W * m.w]) : m.k === 'box' && m.round < 0.15 ? [[-a, -b], [a, -b], [a, b], [-a, b]] : [];
  const o = l.map(([x, y]): [number, number] => [m.x + (x * c - y * q) / W, m.y + (x * q + y * c) / H]);
  return m.twin ? [...o, ...o.map(([s, t]): [number, number] => [1 - s, t])] : o;
}
