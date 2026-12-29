import type { Raw } from './import';
import type { MF } from './solid';

/** Turns a relief picture (which way each spot leans) into heights, in widths of one pixel. */
export function heightsOf(d: Uint8ClampedArray, N: number): Float32Array {
  const re = new Float32Array(N * N), im = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) { const x = d[i * 4] / 127.5 - 1, y = d[i * 4 + 1] / 127.5 - 1, z = Math.max(0.3, d[i * 4 + 2] / 127.5 - 1); re[i] = d[i * 4 + 3] < 40 ? 0 : -x / z; im[i] = d[i * 4 + 3] < 40 ? 0 : y / z; }
  fft2(re, im, N, false);
  const R = new Float32Array(N * N), I = new Float32Array(N * N), w = (2 * Math.PI) / N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, j = ((N - y) % N) * N + ((N - x) % N), u = x < N / 2 ? x : x - N, v = y < N / 2 ? y : y - N, k = u * u + v * v; if (!k || x === N / 2 || y === N / 2) continue;
    // Both slopes travelled as one complex picture. This takes them apart again.
    const pr = (re[i] + re[j]) / 2, pi = (im[i] - im[j]) / 2, qr = (im[i] + im[j]) / 2, qi = (re[j] - re[i]) / 2, f = (1 - Math.exp(-k / 90)) / (k * w); // broad waves belong to the model itself
    R[i] = (u * pi + v * qi) * f; I[i] = -(u * pr + v * qr) * f;
  }
  fft2(R, I, N, true); return R;
}
function fft2(re: Float32Array, im: Float32Array, N: number, back: boolean) {
  const rev = new Uint32Array(N), bits = Math.log2(N), C = new Float32Array(N / 2), S = new Float32Array(N / 2); for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; } for (let i = 0; i < N / 2; i++) { C[i] = Math.cos((2 * Math.PI * i) / N); S[i] = (back ? 1 : -1) * Math.sin((2 * Math.PI * i) / N); }
  const a = new Float32Array(N), b = new Float32Array(N);
  for (let pass = 0; pass < 2; pass++) for (let l = 0; l < N; l++) {
    const at = pass ? (i: number) => i * N + l : (i: number) => l * N + i; for (let i = 0; i < N; i++) { a[rev[i]] = re[at(i)]; b[rev[i]] = im[at(i)]; }
    for (let m = 2; m <= N; m <<= 1) { const h = m >> 1, s = N / m; for (let i = 0; i < N; i += m) for (let k = 0; k < h; k++) { const c = C[k * s], q = S[k * s], x = a[i + k + h] * c - b[i + k + h] * q, y = a[i + k + h] * q + b[i + k + h] * c; a[i + k + h] = a[i + k] - x; b[i + k + h] = b[i + k] - y; a[i + k] += x; b[i + k] += y; } }
    const f = back ? 1 / N : 1; for (let i = 0; i < N; i++) { re[at(i)] = a[i] * f; im[at(i)] = b[i] * f; }
  }
}

export interface Relief { n: number; h: Float32Array }
export interface Source { pos: Float32Array; nrm: Float32Array; uv: Float32Array; groups: { start: number; count: number; mat: string }[] }
/**
 * Brings the sharp edges and the fine relief of the original back onto a closed shape. The mesh is made finer, every point
 * is laid on the original surface where that is close, and then lifted or sunk by the height its picture shows there.
 */
export function sharpen(mf: MF, raw: Raw, src: Source, reliefs: Map<string, Relief>, o: { most: number; reach: number; depth: number; round: boolean }): { pos: Float32Array; idx: Uint32Array; off: number } | null {
  const M = mf.Manifold; let m; try { m = new M(new mf.Mesh({ numProp: 3, vertProperties: raw.pos, triVerts: raw.idx })); } catch { return null; }
  if (m.status() !== 'NoError' || m.isEmpty()) { m.delete(); return null; }
  const edge = Math.max(0.75, Math.sqrt((m.surfaceArea() * 5) / o.most)), fine = m.refineToLength(edge), g = fine.getMesh(); m.delete(); fine.delete();
  const nv = g.vertProperties.length / g.numProp, P = new Float32Array(nv * 3), idx = g.triVerts.slice(); for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) P[i * 3 + k] = g.vertProperties[i * g.numProp + k];
  if (g.mergeFromVert?.length) { const to = new Map<number, number>(); for (let i = 0; i < g.mergeFromVert.length; i++) to.set(g.mergeFromVert[i], g.mergeToVert[i]); for (let i = 0; i < idx.length; i++) { let v = idx[i]; while (to.has(v)) v = to.get(v)!; idx[i] = v; } }
  const N = new Float32Array(nv * 3); for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { N[q] += x; N[q + 1] += y; N[q + 2] += z; } }
  // The original triangles in small cells, so the nearest one is found quickly.
  const p = src.pos, nt = p.length / 9, cell = Math.max(3, o.reach * 1.5), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i] < lo[k]) lo[k] = p[i]; if (p[i] > hi[k]) hi[k] = p[i]; }
  const D = lo.map((l, k) => Math.floor((hi[k] - l) / cell) + 1), at = (v: number, k: number) => Math.min(D[k] - 1, Math.max(0, Math.floor((v - lo[k]) / cell))), head = new Int32Array(D[0] * D[1] * D[2]).fill(-1), next: number[] = [], who: number[] = [], matOf = new Uint16Array(nt), mats = src.groups.map((q) => reliefs.get(q.mat) ?? null), scale = new Float32Array(nt);
  src.groups.forEach((q, i) => { for (let t = q.start / 3; t < (q.start + q.count) / 3; t++) matOf[t] = i; });
  for (let t = 0; t < nt; t++) {
    const q = t * 9, a = [0, 1, 2].map((k) => at(Math.min(p[q + k], p[q + 3 + k], p[q + 6 + k]) - o.reach, k)), b = [0, 1, 2].map((k) => at(Math.max(p[q + k], p[q + 3 + k], p[q + 6 + k]) + o.reach, k)); for (let z = a[2]; z <= b[2]; z++) for (let y = a[1]; y <= b[1]; y++) for (let x = a[0]; x <= b[0]; x++) { const c = x + D[0] * (y + D[1] * z); who.push(t); next.push(head[c]); head[c] = who.length - 1; }
    const R = mats[matOf[t]]; if (R) { const u = t * 6, U = src.uv, au = Math.abs((U[u + 2] - U[u]) * (U[u + 5] - U[u + 1]) - (U[u + 4] - U[u]) * (U[u + 3] - U[u + 1])), e = [p[q + 3] - p[q], p[q + 4] - p[q + 1], p[q + 5] - p[q + 2]], f = [p[q + 6] - p[q], p[q + 7] - p[q + 1], p[q + 8] - p[q + 2]], a3 = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]); scale[t] = au > 1e-12 ? Math.min(3, Math.sqrt(a3 / au) / R.n) : 0; }
  }
  const out = P.slice(), hit = [0, 0, 0]; let off = 0, seen = 0;
  for (let i = 0; i < nv; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; if (x < lo[0] - o.reach || y < lo[1] - o.reach || z < lo[2] - o.reach || x > hi[0] + o.reach || y > hi[1] + o.reach || z > hi[2] + o.reach) continue; const nl = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1, nx = N[i * 3] / nl, ny = N[i * 3 + 1] / nl, nz = N[i * 3 + 2] / nl; let best = o.reach, bt = -1, bu = 0, bv = 0;
    for (let c = head[at(x, 0) + D[0] * (at(y, 1) + D[1] * at(z, 2))]; c >= 0; c = next[c]) {
      const t = who[c], q = t * 9, S = src.nrm, facing = nx * (S[q] + S[q + 3] + S[q + 6]) + ny * (S[q + 1] + S[q + 4] + S[q + 7]) + nz * (S[q + 2] + S[q + 5] + S[q + 8]); if (Math.abs(facing) < 0.75) continue;
      const w = near(p, q, x, y, z, hit), d = Math.hypot(hit[0] - x, hit[1] - y, hit[2] - z) * (facing < 0 ? 1.6 : 1); if (d < best) { best = d; bt = t; bu = w[0]; bv = w[1]; }
    }
    if (bt < 0) continue; near(p, bt * 9, x, y, z, hit); const q = bt * 9, S = src.nrm, bw = 1 - bu - bv; let mx = S[q] * bw + S[q + 3] * bu + S[q + 6] * bv, my = S[q + 1] * bw + S[q + 4] * bu + S[q + 7] * bv, mz = S[q + 2] * bw + S[q + 5] * bu + S[q + 8] * bv; const ml = Math.hypot(mx, my, mz) || 1; const sg = mx * nx + my * ny + mz * nz < 0 ? -1 : 1; mx *= sg / ml; my *= sg / ml; mz *= sg / ml;
    // Game models are coarse but shaded round. The shading says how the surface should bulge between its corners.
    if (o.round) { const X = hit[0], Y = hit[1], Z = hit[2], W = [bw, bu, bv]; let gx = 0, gy = 0, gz = 0, bend = 1; for (let k = 0; k < 3; k++) { const e = q + k * 3, d = (X - p[e]) * S[e] + (Y - p[e + 1]) * S[e + 1] + (Z - p[e + 2]) * S[e + 2]; gx -= W[k] * d * S[e]; gy -= W[k] * d * S[e + 1]; gz -= W[k] * d * S[e + 2]; bend = Math.min(bend, sg * (S[e] * mx + S[e + 1] * my + S[e + 2] * mz)); } const l = Math.hypot(gx, gy, gz); if (bend > 0.5 && l > 1e-4) { const s = (Math.min(l * 0.7, 3.5) / l); hit[0] += gx * s; hit[1] += gy * s; hit[2] += gz * s; } }
    const f = Math.min(1, Math.max(0, (o.reach - best) / (o.reach * 0.3))), R = mats[matOf[bt]]; let lift = 0; if (R && scale[bt] && o.depth) { const u = bt * 6, U = src.uv; lift = Math.max(-2.2, Math.min(2.2, pick(R, U[u] * bw + U[u + 2] * bu + U[u + 4] * bv, U[u + 1] * bw + U[u + 3] * bu + U[u + 5] * bv) * scale[bt] * o.depth)); }
    off += best; seen++; out[i * 3] = x + (hit[0] + mx * lift - x) * f; out[i * 3 + 1] = y + (hit[1] + my * lift - y) * f; out[i * 3 + 2] = z + (hit[2] + mz * lift - z) * f;
  }
  return { pos: out, idx, off: seen ? off / seen : 0 };
}
const pick = (r: Relief, u: number, v: number) => { const n = r.n, x = (u - Math.floor(u)) * n - 0.5, y = (v - Math.floor(v)) * n - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, g = (p: number, q: number) => r.h[(((q % n) + n) % n) * n + (((p % n) + n) % n)]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };
const UV: [number, number] = [0, 0];
/** Nearest point of a triangle, and where in the triangle that is. */
function near(p: Float32Array, q: number, x: number, y: number, z: number, out: number[]): [number, number] {
  const ax = p[q], ay = p[q + 1], az = p[q + 2], abx = p[q + 3] - ax, aby = p[q + 4] - ay, abz = p[q + 5] - az, acx = p[q + 6] - ax, acy = p[q + 7] - ay, acz = p[q + 8] - az, apx = x - ax, apy = y - ay, apz = z - az, d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz; let u = 0, v = 0;
  if (d1 > 0 || d2 > 0) {
    const bx = apx - abx, by = apy - aby, bz = apz - abz, d3 = abx * bx + aby * by + abz * bz, d4 = acx * bx + acy * by + acz * bz; if (d3 >= 0 && d4 <= d3) u = 1; else {
      const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) u = d1 / (d1 - d3); else {
        const cx = apx - acx, cy = apy - acy, cz = apz - acz, d5 = abx * cx + aby * cy + abz * cz, d6 = acx * cx + acy * cy + acz * cz; if (d6 >= 0 && d5 <= d6) v = 1; else {
          const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) v = d2 / (d2 - d6); else { const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { v = (d4 - d3) / (d4 - d3 + (d5 - d6)); u = 1 - v; } else { const s = 1 / (va + vb + vc); u = vb * s; v = vc * s; } } } } }
  }
  if (!isFinite(u) || !isFinite(v)) { u = 0; v = 0; } out[0] = ax + abx * u + acx * v; out[1] = ay + aby * u + acy * v; out[2] = az + abz * u + acz * v; UV[0] = u; UV[1] = v; return UV;
}
