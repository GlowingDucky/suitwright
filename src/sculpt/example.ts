/**
 * Three sculpts of our own to try the route with: armour that lay on a reef for a century. Computed here, so there is no
 * file to load. They come out the way a generator delivers: solid inside, one skin, colours in the mesh, no known unit.
 */
export type Example = 'helm' | 'pauldron' | 'forearm';
/** Fixed names, so a shared suit made from them finds them again. */
export const EXAMPLE: Record<Example, string> = { helm: 'e1'.padEnd(32, '0'), pauldron: 'e2'.padEnd(32, '0'), forearm: 'e3'.padEnd(32, '0') };
type V = [number, number, number];
const mix = (a: number, b: number, t: number) => a + (b - a) * t, sat = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t), soft = (a: number, b: number, x: number) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, z: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x: number, y: number, z: number) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = (t: number) => t * t * (3 - 2 * t), a = f(x - i), b = f(y - j), c = f(z - k), g = (p: number, q: number) => mix(mix(hash(i, j + p, k + q), hash(i + 1, j + p, k + q), a), mix(hash(i, j + p + 1, k + q), hash(i + 1, j + p + 1, k + q), a), b); return mix(g(0, 0), g(0, 1), c) * 2 - 1; };
const rough = (p: V, s: number) => noise(p[0] / s, p[1] / s, p[2] / s) * 0.6 + noise(p[0] / s * 2.1, p[1] / s * 2.1, p[2] / s * 2.1) * 0.3 + noise(p[0] / s * 4.3, p[1] / s * 4.3, p[2] / s * 4.3) * 0.15;
/** Distance to the seam between two cells and a number per cell. */
const cells = (p: V, s: number): [number, number] => { const q = p.map((v) => v / s), b = q.map(Math.floor); let d1 = 9, d2 = 9, id = 0; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) { const x = b[0] + i, y = b[1] + j, z = b[2] + k, d = Math.hypot(x + hash(x, y, z) - q[0], y + hash(y, z, x) - q[1], z + hash(z, x, y) - q[2]); if (d < d1) { d2 = d1; d1 = d; id = hash(x + 7, y, z); } else if (d < d2) d2 = d; } return [(d2 - d1) * s, id]; };
const SEA: V = [48, 104, 101], BRONZE: V = [150, 104, 52], BONE: V = [214, 202, 174], CORAL: V = [206, 84, 48], DARK: V = [16, 24, 27];

interface Spot { at: V; r: number; h: number }
class Skin {
  h = 0; c: V = [...SEA];
  constructor(readonly p: V) {}
  tint(c: V, t: number) { for (let k = 0; k < 3; k++) this.c[k] = mix(this.c[k], c[k], sat(t)); }
  /** Old plates grown together, each a little domed. */
  shell(s: number, k: number) { if (k <= 0) return; const [e, id] = cells([this.p[0] + rough(this.p, 26) * 7, this.p[1] + rough([this.p[2], this.p[0], this.p[1]], 26) * 7, this.p[2]], s); this.h += k * (soft(0, 5.5, e) * 3.4 + soft(3, s * 0.6, e) * 2.6 - 3.2 + (id - 0.5) * 2.6 * soft(0, 6, e)); this.tint(DARK, (1 - soft(0, 3.4, e)) * 0.75 * k); this.tint(BRONZE, id * 0.42 * k * soft(2, 8, e)); }
  /** A ring with a hole in it, like a barnacle. */
  barnacles(l: Spot[]) { for (const { at, r, h } of l) { const d = Math.hypot(this.p[0] - at[0], this.p[1] - at[1], this.p[2] - at[2]) / r; if (d > 1.05) continue; const a = Math.atan2(this.p[1] - at[1], this.p[0] - at[0] + (this.p[2] - at[2]) * 0.7), up = soft(1.05, 0.5, d) - soft(0.46, 0.2, d) * 0.9; this.h = mix(this.h, 0, soft(1.05, 0.8, d)) + up * h * (1 + 0.1 * Math.cos(a * 9)); this.tint(BONE, soft(1.02, 0.86, d)); this.tint(DARK, soft(0.42, 0.24, d) * 0.85); } }
  /** A knobbly branch that grows straight out. */
  coral(l: Spot[]) { for (const { at, r, h } of l) { const d = Math.hypot(this.p[0] - at[0], this.p[1] - at[1], this.p[2] - at[2]) / r; if (d > 1.7) continue; const up = Math.pow(sat(1 - d / 1.7), 1.7) * h; this.h += up * (1 + 0.1 * rough(this.p, 5)); this.tint(CORAL, soft(1.5, 0.9, d) * 0.9); this.tint(BONE, soft(0.42, 0.05, d) * 0.7); } }
  /** A cut with a burr along both sides. */
  scar(a: V, b: V, w: number, deep: number) { const p = this.p, ab = a.map((v, k) => b[k] - v), t = sat(ab.reduce((s, v, k) => s + v * (p[k] - a[k]), 0) / ab.reduce((s, v) => s + v * v, 0)), d = Math.hypot(...a.map((v, k) => p[k] - v - ab[k] * t)) / (w * (0.55 + 0.45 * Math.sin(Math.PI * t))); if (d > 2) return; this.h += soft(2, 1.05, d) * 1.5 - soft(1.15, 0.2, d) * deep; this.tint(BRONZE, soft(2, 1.1, d) * 0.7); this.tint(DARK, soft(0.9, 0.1, d) * 0.7); }
}

const spot = (x: number, y: number, z: number, r: number, h: number): Spot => ({ at: [x, y, z], r, h });
function helm(d: V): [V, Skin, V] {
  const jaw = soft(-0.1, -0.95, d[1]), back = d[2] < 0 ? 12 : 0, r = 1 / Math.hypot(d[0] / (116 - jaw * 26), d[1] / 156, d[2] / (132 + jaw * 8 + back)), p = d.map((v) => v * r) as V, n = [p[0] / 114 ** 2, p[1] / 152 ** 2, p[2] / 132 ** 2], l = Math.hypot(...n), s = new Skin(p), a = Math.atan2(p[0], p[2]), side = Math.abs(a), front = soft(1.15, 0.75, side);
  const brow = 30 + 15 * soft(0.05, 0.9, side) - 34 * soft(1.2, 2.6, side), over = soft(brow + 6, brow + 16, p[1]);
  s.shell(33, Math.max(over, soft(1.2, 1.6, side)));
  // Ribs like the baleen of a whale over the mouth, a keel down the nose.
  const mouth = front * soft(-14, -30, p[1]) * soft(-132, -112, p[1]); if (mouth > 0) { const q = Math.cos(a * 21); s.h += mouth * (q * 4.4 - 1); s.tint(BRONZE, mouth * soft(0, 0.9, q)); s.tint(DARK, mouth * soft(0.1, -0.9, q) * 0.8); }
  const keel = soft(0.2, 0.03, side) * soft(-34, -14, p[1]) * soft(brow + 40, brow, p[1]); s.h += keel * 15; s.tint(BRONZE, keel);
  for (const q of [-1, 1]) { const x = (a - q * 0.37) / 0.27, y = (p[1] - 3 - x * q * 7) / 15, e = Math.hypot(x, y); s.h += soft(1.7, 1.12, e) * 4 - soft(1.12, 0.8, e) * 17; s.tint(BRONZE, soft(1.6, 1.15, e) * 0.8); s.tint(DARK, soft(1.1, 0.9, e)); }
  const b = Math.exp(-(((p[1] - brow - 6) / 9) ** 2)) * soft(2.9, 1.7, side); s.h += b * 13; s.tint(BRONZE, b * 1.1);
  s.scar([62, 108, 84], [96, -46, 72], 6, 6); s.scar([84, 92, 74], [104, 22, 52], 4, 4);
  s.barnacles([spot(-104, 44, 40, 16, 11), spot(-108, 18, 22, 11, 8), spot(-88, 62, 62, 10, 8), spot(-110, 40, 4, 12, 9), spot(-78, -78, 74, 13, 9), spot(-92, -62, 48, 10, 7), spot(88, -84, 40, 14, 9), spot(20, 134, 62, 11, 8), spot(100, 62, -46, 15, 10)]);
  s.coral([spot(0, 148, 26, 13, 46), spot(-36, 138, 24, 12, 58), spot(36, 137, 30, 11, 38), spot(-68, 118, 14, 12, 50), spot(66, 119, 8, 12, 56), spot(-24, 140, -48, 12, 40), spot(28, 137, -52, 11, 46), spot(-92, 86, -14, 11, 34), spot(92, 84, -20, 11, 40), spot(-12, 126, 74, 9, 22)]);
  return [p, s, n.map((v) => v / l) as V];
}
function pauldron(d: V): [V, Skin, V] {
  const e = 1 / Math.hypot(d[0] / 112, d[1] / 100, d[2] / 122), flat = d[1] < -0.02 ? 64 / -d[1] : 1e9, r = Math.min(e, flat), p = d.map((v) => v * r) as V, n = flat < e ? [0, -1, 0] : [p[0] / 112 ** 2, p[1] / 100 ** 2, p[2] / 122 ** 2], l = Math.hypot(...n), s = new Skin(p); if (flat < e * 1.02) { s.tint(DARK, 0.6); return [p, s, n.map((v) => v / l) as V]; }
  // Ribs fan out from the top like a scallop, broken by lines of growth.
  const a = Math.atan2(p[2], p[0] + 30), out = Math.acos(p[1] / Math.hypot(...p)), rib = Math.cos(a * 15), k = soft(0.18, 0.5, out), grow = out * 4.4 + 0.12 * rib + rough(p, 60) * 0.35, rise = grow - Math.floor(grow), step = rise / 0.86 * soft(1, 0.86, rise); s.h += k * (rib * 3.4 + step * 6.5 - 3) + rough(p, 9) * 0.5; s.tint(DARK, k * (soft(-0.3, -1, rib) * 0.6 + soft(0.84, 0.95, rise) * 0.6)); s.tint(BRONZE, k * soft(0.2, 1, rib) * soft(0.25, 0.8, step) * 0.8);
  s.scar([76, 68, 44], [112, -10, -20], 5, 5);
  s.barnacles([spot(42, 76, 72, 14, 10), spot(60, 60, 78, 10, 8), spot(24, 77, 88, 9, 7), spot(-10, 60, 98, 13, 9), spot(92, 35, 58, 12, 9)]); s.coral([spot(4, 101, 0, 12, 46), spot(42, 92, -14, 12, 54), spot(72, 73, -30, 11, 42), spot(-26, 95, 24, 10, 30), spot(20, 92, -46, 10, 34)]);
  return [p, s, n.map((v) => v / l) as V];
}
function forearm(u: number, v: number): [V, Skin, V] {
  const cap = 0.09, t = sat((v - cap) / (1 - 2 * cap)), y = (t - 0.5) * 236, q = v < cap ? v / cap : v > 1 - cap ? (1 - v) / cap : 1, a = u * Math.PI * 2, R = 50 + 17 * soft(0.05, 0.75, t), p: V = [Math.sin(a) * R * q, y, Math.cos(a) * R * 1.04 * q], s = new Skin(p), k = q < 1 ? 0 : soft(0, 0.03, t) * soft(1, 0.97, t);
  if (q < 1) { s.tint(DARK, 0.7); return [p, s, [0, v < 0.5 ? -1 : 1, 0]]; }
  s.shell(27, k * soft(0.24, 0.3, t) * soft(0.88, 0.82, t)); for (const c of [0.06, 0.2, 0.93]) { const b = soft(0.05, 0.025, Math.abs(t - c)); s.h += b * k * (5 + 1.6 * Math.cos(a * 14)); s.tint(BRONZE, b); }
  s.scar([60, 70, 26], [38, -52, 48], 5, 5); s.barnacles([spot(64, 40, -14, 13, 9), spot(62, 18, 6, 10, 7), spot(58, -14, -20, 12, 8), spot(30, 60, 62, 9, 7)]); s.coral([spot(66, 88, -10, 11, 38), spot(62, 62, -34, 10, 32), spot(58, 26, -44, 9, 24)]);
  return [p, s, [Math.sin(a), 0, Math.cos(a)]];
}

/** Triangles, three points each, with a colour per point. `fine` 1 is about 330,000 triangles for the helmet. */
export function example(kind: Example, fine = 1): { pos: Float32Array; rgb: Uint8Array } {
  const NU = Math.round((kind === 'helm' ? 560 : 430) * fine), NV = Math.round((kind === 'helm' ? 300 : 260) * fine), P = new Float32Array((NU * (NV + 1)) * 3), C = new Uint8Array(P.length);
  for (let j = 0; j <= NV; j++) for (let i = 0; i < NU; i++) {
    const u = i / NU, v = j / NV; let r: [V, Skin, V];
    if (kind === 'forearm') r = forearm(u, v); else { const th = Math.PI * v, a = u * Math.PI * 2, d: V = [Math.sin(th) * Math.sin(a), -Math.cos(th), Math.sin(th) * Math.cos(a)]; if (j === 0 || j === NV) { d[0] = d[2] = 0; } r = kind === 'helm' ? helm(d) : pauldron(d); }
    const [p, s, n] = r, edge = j === 0 || j === NV, h = edge ? 0 : s.h + rough(p, 7) * 0.7, o = (j * NU + i) * 3, light = 0.94 + rough(p, 11) * 0.22 + sat(h / 14) * 0.12;
    for (let k = 0; k < 3; k++) { P[o + k] = (p[k] + n[k] * h) * 0.0045; C[o + k] = Math.max(0, Math.min(255, s.c[k] * light)); }
  }
  const pos = new Float32Array(NU * (NV - 1) * 18), rgb = new Uint8Array(pos.length); let o = 0;
  const put = (a: number) => { for (let k = 0; k < 3; k++) { pos[o] = P[a * 3 + k]; rgb[o++] = C[a * 3 + k]; } };
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const q = (i + 1) % NU, a = j * NU + i, b = j * NU + q, c = a + NU, d = b + NU; if (j > 0) { put(a); put(b); put(d); } if (j < NV - 1) { put(a); put(d); put(c); } }
  return { pos, rgb };
}
