import { type Rig, ringPerimeter, rigFor, SCAN_COLS, type Segment } from './body';
import { type Body, type MeasureKey, type Measures, MEASURE_INFO } from './measures';
import { clamp, lerp } from './vec';

/** One blob in a horizontal slice through a body: torso, a leg or an arm. */
export interface Blob { cx: number; cz: number; w: number; d: number; girth: number; pts?: [number, number][] }
export type Slicer = (y: number) => Blob[];
export interface FitResult { m: Partial<Measures>; depth?: Body['depth']; notes: string[]; levels: { key: MeasureKey; y: number; w: number; d: number; cx: number }[] }

const TAU = Math.PI * 2;

/** Finds the tape-measure landmarks in a stack of slices. Works the same for a 3D scan and for two silhouettes. */
export function findLandmarks(slice: Slicer, H: number, photo = false): FitResult {
  const notes: string[] = [], m: Partial<Measures> = { height: H }, levels: FitResult['levels'] = [];
  const mid = (b: Blob[]) => b.filter((x) => Math.abs(x.cx) < 0.09 * H).sort((p, q) => q.girth - p.girth)[0];
  const legs = (b: Blob[]) => { const l = b.filter((x) => x.cx > 0.012 * H && x.cx < 0.17 * H && x.girth > 0.08 * H).sort((p, q) => q.girth - p.girth)[0], r = b.filter((x) => x.cx < -0.012 * H && x.cx > -0.17 * H && x.girth > 0.08 * H).sort((p, q) => q.girth - p.girth)[0]; return l && r ? [l, r] : null; };
  const scan = (a: number, b: number, n = 24) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n) * H);
  const put = (k: MeasureKey, y: number, b: Blob, g = b.girth) => { m[k] = Math.round(g); levels.push({ key: k, y, w: b.w, d: b.d, cx: b.cx }); };

  // Crotch: the highest slice that still shows two separate legs.
  let crotch = 0;
  for (const y of scan(0.36, 0.54, 60)) if (legs(slice(y))) crotch = y;
  // Thighs meet a little below the crotch, and a slice needs a visible gap to count two legs.
  if (crotch) crotch += (photo ? 0.01 : 0.018) * H;
  if (crotch > 0.4 * H && crotch < 0.535 * H) m.inseam = Math.round(crotch);
  else { crotch = 0.462 * H; notes.push('Your legs touch in the scan, so the inseam is estimated. Measure it by tape.'); }

  const torso = (y: number) => mid(slice(y));
  const find = (a: number, b: number, better: (p: number, q: number) => boolean) => { let best: { y: number; b: Blob } | null = null; for (const y of scan(a, b)) { const t = torso(y); if (t && (!best || better(t.girth, best.b.girth))) best = { y, b: t }; } return best; };
  // Armpit: the first slice going up where the arms join the torso, so its width jumps from one slice to the next.
  let armpit = 0.775 * H, last = 0;
  for (const y of scan(0.64, 0.82, 72)) { const t = torso(y); if (t && last && t.w - last > 0.03 * H) { armpit = y; break; } last = t?.w ?? last; }
  const waist = find(0.575, 0.665, (p, q) => p < q), hip = find(crotch / H + 0.012, 0.565, (p, q) => p > q), chest = find(Math.min(0.695, armpit / H - 0.03), Math.min(armpit / H - 0.005, 0.77), (p, q) => p > q);
  const depth = { chest: 0, waist: 0, hip: 0 };
  if (waist) { put('waist', waist.y, waist.b); depth.waist = waist.b.d / waist.b.w; }
  if (hip) { put('hip', hip.y, hip.b); depth.hip = hip.b.d / hip.b.w; }
  if (chest) {
    put('chest', chest.y, chest.b); depth.chest = chest.b.d / chest.b.w;
    const u = torso(lerp(waist?.y ?? 0.62 * H, chest.y, 0.55));
    if (u) m.underbust = Math.round(Math.min(u.girth, chest.b.girth));
  } else notes.push('The arms cover the chest. Hold them further away from your body and scan again.');
  const neck = find(0.825, 0.88, (p, q) => p < q);
  if (neck && neck.b.w < 0.13 * H) put('neck', neck.y, neck.b, neck.b.girth * 1.04);
  const top = torso(0.822 * H);
  if (top) { const sh = top.w * 0.845; if (sh > 0.17 * H && sh < 0.32 * H) m.shoulder = Math.round(sh); }

  const leg = (a: number, b: number, better: ((p: number, q: number) => boolean) | null, k: MeasureKey) => {
    let best: { y: number; g: number; b: Blob } | null = null;
    for (const y of better ? scan(a, b) : [a * H]) { const l = legs(slice(y)); if (!l) continue; const g = (l[0].girth + l[1].girth) / 2; if (!best || better!(g, best.g)) best = { y, g, b: l[0] }; }
    if (best) put(k, best.y, best.b, best.g);
  };
  const c = crotch / H;
  leg(c - 0.05, c - 0.025, (p, q) => p > q, 'thigh'); leg(0.281, 0.281, null, 'kneeG'); leg(0.17, 0.25, (p, q) => p > q, 'calf'); leg(0.055, 0.12, (p, q) => p < q, 'ankle');

  // Arms: blobs outside the torso. Horizontal slices cut a slanted arm, so the girth is corrected by its slope.
  const arm: { y: number; x: number; g: number }[] = [];
  for (const y of scan(0.38, 0.8, 84)) {
    const s = slice(y), t = mid(s), out = s.filter((b) => b !== t && Math.abs(b.cx) > (t && y > crotch ? t.w / 2 : 0.1 * H) && b.girth > 0.05 * H && b.girth < 0.32 * H);
    const L = out.filter((b) => b.cx > 0), R = out.filter((b) => b.cx < 0);
    if (L.length === 1 && R.length === 1) arm.push({ y, x: (L[0].cx - R[0].cx) / 2, g: (L[0].girth + R[0].girth) / 2 });
  }
  if (arm.length > 18) {
    const a0 = arm[0], a1 = arm[arm.length - 1], slope = Math.atan2(Math.abs(a1.x - a0.x), a1.y - a0.y), k = Math.cos(slope) ** (photo ? 1 : 0.5);
    const span = (a1.y - a0.y) / Math.cos(slope), rng = (a: number, b: number) => arm.slice(Math.floor(a * (arm.length - 1)), Math.ceil(b * (arm.length - 1)) + 1).map((q) => q.g * k);
    if (span > 0.27 * H) {
      m.bicep = Math.round(Math.max(...rng(0.7, 0.94))); m.forearmG = Math.round(Math.max(...rng(0.38, 0.62))); if (!photo) m.wrist = Math.round(Math.min(...rng(0.1, 0.36)));
    } else notes.push('Only part of the arms is visible. Arm sizes are estimated.');
  } else notes.push('The arms could not be separated from the body. Arm sizes are estimated.');

  const head = find(0.915, 0.965, (p, q) => p > q);
  if (head && head.b.girth > 480 && head.b.girth < 680) put('head', head.y, head.b); else notes.push('Hair hides the head size. Measure it by tape before you print the helmet.');
  for (const k in m) { const i = MEASURE_INFO[k as MeasureKey]; if (m[k as MeasureKey]! < i.min || m[k as MeasureKey]! > i.max) delete m[k as MeasureKey]; }
  return { m, depth: depth.chest && depth.waist && depth.hip ? depth : undefined, notes, levels };
}

function hullGirth(p: [number, number][]) {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]), h: [number, number][] = [];
  const turn = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (const l of [s, [...s].reverse()]) { const n = h.length; for (const q of l) { while (h.length >= n + 2 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); }
  let g = 0;
  for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; g += Math.hypot(a[0] - b[0], a[1] - b[1]); }
  return g;
}

/** Turns loose triangles into upright, scaled, centred slices. Copes with holes, since it only needs surface points. */
export function meshSlicer(pos: ArrayLike<number>, idx: ArrayLike<number> | null, H: number): { slice: Slicer; notes: string[]; tris: Float32Array } {
  const n = idx ? idx.length : pos.length / 3, t = new Float32Array(n * 3), notes: string[] = [];
  for (let i = 0; i < n; i++) { const v = (idx ? idx[i] : i) * 3; t[i * 3] = pos[v]; t[i * 3 + 1] = pos[v + 1]; t[i * 3 + 2] = pos[v + 2]; }
  const box = () => { const lo = [1e12, 1e12, 1e12], hi = [-1e12, -1e12, -1e12]; for (let i = 0; i < t.length; i++) { const k = i % 3; if (t[i] < lo[k]) lo[k] = t[i]; if (t[i] > hi[k]) hi[k] = t[i]; } return { lo, hi, s: hi.map((h, k) => h - lo[k]) }; };
  const map = (f: (x: number, y: number, z: number) => [number, number, number]) => { for (let i = 0; i < t.length; i += 3) { const r = f(t[i], t[i + 1], t[i + 2]); t[i] = r[0]; t[i + 1] = r[1]; t[i + 2] = r[2]; } };
  let b = box();
  const up = b.s.indexOf(Math.max(...b.s));
  if (up === 2) map((x, y, z) => [x, z, -y]); else if (up === 0) map((x, y, z) => [-y, x, z]);
  b = box();
  const k = H / b.s[1];
  map((x, y, z) => [(x - (b.lo[0] + b.hi[0]) / 2) * k, (y - b.lo[1]) * k, (z - (b.lo[2] + b.hi[2]) / 2) * k]);

  let buckets: number[][] = [];
  const N = 220, index = () => {
    buckets = Array.from({ length: N + 1 }, () => []);
    for (let i = 0; i < t.length; i += 9) { const a = Math.min(t[i + 1], t[i + 4], t[i + 7]), c = Math.max(t[i + 1], t[i + 4], t[i + 7]); for (let q = clamp(Math.floor((a / H) * N), 0, N); q <= clamp(Math.floor((c / H) * N), 0, N); q++) buckets[q].push(i); }
  };
  index();
  const cache = new Map<number, Blob[]>();
  const slice: Slicer = (y) => {
    const key = Math.round(y * 4);
    let r = cache.get(key);
    if (r) return r;
    const pts: [number, number][] = [];
    for (const i of buckets[clamp(Math.floor((y / H) * N), 0, N)]) {
      const c: [number, number][] = [];
      for (let e = 0; e < 3; e++) { const p = i + e * 3, q = i + ((e + 1) % 3) * 3, u = t[p + 1] - y, v = t[q + 1] - y; if (u * v < 0) { const f = u / (u - v); c.push([lerp(t[p], t[q], f), lerp(t[p + 2], t[q + 2], f)]); } }
      if (c.length === 2) { const L = Math.hypot(c[0][0] - c[1][0], c[0][1] - c[1][1]), s = Math.max(1, Math.ceil(L / 4)); for (let e = 0; e <= s; e++) pts.push([lerp(c[0][0], c[1][0], e / s), lerp(c[0][1], c[1][1], e / s)]); }
    }
    cache.set(key, (r = blobs(pts)));
    return r;
  };
  // Upright? Two blobs near the bottom means legs. One near both ends means it is upside down or not a person.
  const two = (y: number) => slice(y * H).filter((x) => x.girth > 0.08 * H).length;
  if (two(0.2) < 2 && two(0.8) >= 2) { map((x, y, z) => [-x, H - y, z]); index(); cache.clear(); notes.push('The scan was upside down. Turned it over.'); }
  // Shoulders run left to right.
  const w = slice(0.55 * H).sort((p, q) => q.girth - p.girth)[0];
  if (w && w.d > w.w * 1.15) { map((x, y, z) => [z, y, -x]); index(); cache.clear(); }
  // Toes point forward: the foot reaches further from the ankle on the toe side.
  const ankle = slice(0.07 * H), foot = slice(0.015 * H), az = avg(ankle.map((x) => x.cz)), fz = avg(foot.map((x) => x.cz));
  if (fz < az - 4) { map((x, y, z) => [-x, y, -z]); index(); cache.clear(); }
  const c = slice(0.6 * H).sort((p, q) => q.girth - p.girth)[0];
  if (c) { map((x, y, z) => [x - c.cx, y, z - c.cz]); index(); cache.clear(); }
  return { slice, notes, tris: t };
}
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

/** Groups surface points that lie within about 1 cm of each other. */
function blobs(pts: [number, number][]): Blob[] {
  const C = 9, grid = new Map<string, [number, number][]>();
  for (const p of pts) { const k = `${Math.floor(p[0] / C)},${Math.floor(p[1] / C)}`; const g = grid.get(k); g ? g.push(p) : grid.set(k, [p]); }
  const out: Blob[] = [], seen = new Set<string>();
  for (const k0 of grid.keys()) {
    if (seen.has(k0)) continue;
    const st = [k0], all: [number, number][] = []; seen.add(k0);
    while (st.length) { const k = st.pop()!, [a, b] = k.split(',').map(Number); all.push(...grid.get(k)!); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const q = `${a + i},${b + j}`; if (grid.has(q) && !seen.has(q)) { seen.add(q); st.push(q); } } }
    if (all.length < 8) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of all) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    out.push({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, girth: hullGirth(all), pts: all });
  }
  // A blob whose box sits inside a bigger one is scan noise or the inside of the mesh.
  return out.filter((a) => !out.some((b) => b !== a && b.girth > a.girth && Math.abs(a.cx - b.cx) + a.w / 2 < b.w / 2 && Math.abs(a.cz - b.cz) + a.d / 2 < b.d / 2));
}

/** Measured radius divided by modelled radius, so plates follow your real shape and not only your tape sizes. */
export function shapeMap(slice: Slicer, rig: Rig): Body['scan'] {
  const H = rig.body.m.height, inseam = rig.body.m.inseam, L = rig.torsoLen, ROWS = 14;
  const row = (b: Blob | undefined, seg: Segment, y: number, mirror = false): number[] | null => {
    if (!b?.pts) return null;
    const g = seg.at(y), r = new Array(SCAN_COLS).fill(0), ref = seg.point(y, 0), zc = (ref[2] + seg.point(y, Math.PI)[2]) / 2;
    for (const [x, z] of b.pts) { const px = (mirror ? -1 : 1) * (x - b.cx), pz = z - b.cz + zc - g.cz, a = ((Math.atan2(px, pz) / TAU + 1) % 1) * SCAN_COLS, q = Math.hypot(px, pz), i = Math.round(a) % SCAN_COLS; r[i] = Math.max(r[i], q); }
    if (r.filter((v) => v > 0).length < SCAN_COLS * 0.6) return null;
    for (let i = 0; i < SCAN_COLS; i++) if (!r[i]) { let p = 1; while (!r[(i + p) % SCAN_COLS]) p++; r[i] = r[(i + p) % SCAN_COLS]; }
    return r.map((v, i) => { const m = seg.point(y, (i / SCAN_COLS) * TAU); return clamp(v / Math.hypot(m[0] - g.cx, m[2] - g.cz), 0.82, 1.22); });
  };
  const build = (seg: Segment, f: (y: number) => number[] | null, fade: (u: number) => number) => Array.from({ length: ROWS }, (_, i) => { const u = i / (ROWS - 1), y = lerp(seg.y0, seg.y1, u), r = f(y), k = fade(u); return r ? r.map((v) => +(1 + (v - 1) * k).toFixed(3)) : new Array(SCAN_COLS).fill(1); });
  const big = (y: number) => slice(y).filter((b) => Math.abs(b.cx) < 0.09 * H).sort((p, q) => q.girth - p.girth)[0];
  const t = rig.seg.torso, clearTop = 0.74 * L;
  const torso = build(t, (y) => (y > 10 && y < clearTop && inseam + y < 0.8 * H ? row(big(inseam + y), t, y) : null), (u) => { const y = lerp(t.y0, t.y1, u); return clamp((clearTop - y) / 40, 0, 1) * clamp((y - 5) / 40, 0, 1); });
  const pair = (seg: Segment, top: number) => (y: number) => { const s = slice(top + y).filter((b) => Math.abs(b.cx) < 0.17 * H), l = row(s.find((b) => b.cx > 10), seg, y), r = row(s.find((b) => b.cx < -10), seg, y, true); return l && r ? l.map((v, i) => (v + r[i]) / 2) : l ?? r; };
  const hipY = inseam + rig.joint.hip[1], ends = (u: number) => clamp(u / 0.12, 0, 1) * clamp((1 - u) / 0.2, 0, 1);
  return { torso, thigh: build(rig.seg.thigh, pair(rig.seg.thigh, hipY), ends), shin: build(rig.seg.shin, pair(rig.seg.shin, rig.body.m.kneeH), ends) };
}

export function applyFit(b: Body, f: FitResult, src: 'photo' | 'scan'): Body {
  const m = { ...b.m }, s = { ...b.src };
  for (const k in f.m) { const q = k as MeasureKey; if (q !== 'height' && s[q] !== 'tape') { m[q] = f.m[q]!; s[q] = src; } }
  return { ...b, m, src: s, depth: f.depth ?? b.depth, scan: undefined };
}

export function fitScan(b: Body, pos: ArrayLike<number>, idx: ArrayLike<number> | null): { body: Body; fit: FitResult; tris: Float32Array } {
  const { slice, notes, tris } = meshSlicer(pos, idx, b.m.height), fit = findLandmarks(slice, b.m.height);
  if (!fit.m.chest || !fit.m.waist || !fit.m.hip) throw new Error('This does not look like a standing person. Use an A-pose scan without furniture or floor around it.');
  fit.notes.unshift(...notes);
  const body = applyFit(b, fit, 'scan');
  return { body: { ...body, scan: shapeMap(slice, rigFor(body)) }, fit, tris };
}

// ---- Two photos ----

export interface Mask { w: number; h: number; a: Uint8Array }

/** Feet to crown in pixels, ignoring stray specks. */
export function maskBox(m: Mask) {
  const rows = new Array(m.h).fill(0);
  let x0 = m.w, x1 = 0;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.a[y * m.w + x]) { rows[y]++; if (x < x0) x0 = x; if (x > x1) x1 = x; }
  const min = Math.max(2, m.w * 0.006);
  let top = 0, bot = m.h - 1;
  while (top < bot && rows[top] < min) top++;
  while (bot > top && rows[bot] < min) bot--;
  return { top, bot, x0, x1 };
}

const runs = (m: Mask, y: number, gap: number) => {
  const r: [number, number][] = [], o = Math.round(clamp(y, 0, m.h - 1)) * m.w;
  for (let x = 0; x < m.w; x++) if (m.a[o + x]) { const l = r[r.length - 1]; if (l && x - l[1] <= gap) l[1] = x; else r.push([x, x]); }
  return r.filter(([a, b]) => b - a >= 1);
};

export function fitPhotos(b: Body, front: Mask, side: Mask): { body: Body; fit: FitResult } {
  const H = b.m.height, F = maskBox(front), S = maskBox(side), kf = H / (F.bot - F.top), ks = H / (S.bot - S.top);
  if (F.bot - F.top < front.h * 0.45) throw new Error('You fill too little of the front photo. Head and feet must both be visible.');
  if (S.bot - S.top < side.h * 0.45) throw new Error('You fill too little of the side photo. Head and feet must both be visible.');
  const hipRow = runs(front, F.bot - 0.53 * (F.bot - F.top), 2).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0], cx = hipRow ? (hipRow[0] + hipRow[1]) / 2 : (F.x0 + F.x1) / 2;
  const slice: Slicer = (y) => {
    const fr = runs(front, F.bot - y / kf, 1), sr = runs(side, S.bot - y / ks, 3).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0], depth = sr ? (sr[1] - sr[0] + 1) * ks : 0;
    return fr.map(([a, c]) => {
      const w = (c - a + 1) * kf, x = ((a + c) / 2 - cx) * kf, central = Math.abs(x) < 0.09 * H && y > 0.45 * H;
      const d = central ? depth : w * 1.06, n = central && y < 0.8 * H ? 2.3 : 2;
      return { cx: x, cz: 0, w, d, girth: ringPerimeter(w / 2, d / 2, d / 2, n) };
    });
  };
  const fit = findLandmarks(slice, H, true);
  if (!fit.m.waist || !fit.m.hip) throw new Error('Could not find your waist and hips. Stand against a plain background with your arms away from your body.');
  delete fit.m.head; // two silhouettes cannot see past hair
  fit.notes = fit.notes.filter((n) => !n.startsWith('Hair'));
  return { body: applyFit(b, fit, 'photo'), fit };
}

/** Person = what changed since the empty-room photo, or what does not look like the edges of the picture. */
export function maskFromPixels(px: Uint8ClampedArray, w: number, h: number, empty?: Uint8ClampedArray): Mask {
  const D = new Float32Array(w * h);
  if (empty) for (let i = 0; i < D.length; i++) D[i] = Math.hypot(px[i * 4] - empty[i * 4], px[i * 4 + 1] - empty[i * 4 + 1], px[i * 4 + 2] - empty[i * 4 + 2]);
  else {
    // Background palette from the left and right margins, per horizontal band, because floors and walls differ.
    const bands = 12, m = Math.max(3, Math.round(w * 0.07));
    for (let b = 0; b < bands; b++) {
      const y0 = Math.floor((b * h) / bands), y1 = Math.floor(((b + 1) * h) / bands), pal: number[][] = [];
      for (let y = y0; y < y1; y += 2) for (let x = 0; x < w; x++) { if (x === m) x = w - m; const i = (y * w + x) * 4, c = [px[i], px[i + 1], px[i + 2]]; const q = pal.find((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < 22); if (q) q[3]++; else if (pal.length < 40) pal.push([...c, 1]); }
      const keep = pal.sort((p, q) => q[3] - p[3]).slice(0, 14);
      for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; let d = 1e9; for (const p of keep) d = Math.min(d, Math.hypot(px[i] - p[0], px[i + 1] - p[1], px[i + 2] - p[2])); D[y * w + x] = d; }
    }
  }
  const hist = new Array(128).fill(0);
  for (const d of D) hist[Math.min(127, d | 0)]++;
  let sumAll = 0, wB = 0, sB = 0, best = 0, th = 24;
  hist.forEach((c, i) => (sumAll += c * i));
  for (let i = 0; i < 128; i++) { wB += hist[i]; if (!wB || wB === D.length) continue; sB += i * hist[i]; const v = wB * (D.length - wB) * (sB / wB - (sumAll - sB) / (D.length - wB)) ** 2; if (v > best) { best = v; th = i; } }
  const a = new Uint8Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = D[i] > clamp(th, 14, 60) ? 1 : 0;
  return tidy({ w, h, a });
}

/** Largest blob, with holes filled. */
export function tidy(m: Mask): Mask {
  const { w, h } = m, lab = new Int32Array(w * h).fill(-1);
  const flood = (seed: number, v: number, id: number) => { const st = [seed]; let n = 0; lab[seed] = id; while (st.length) { const i = st.pop()!; n++; const x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && lab[j] < 0 && m.a[j] === v) { lab[j] = id; st.push(j); } } return n; };
  let id = 0, best = -1, size = 0;
  for (let i = 0; i < lab.length; i++) if (m.a[i] && lab[i] < 0) { const n = flood(i, 1, id); if (n > size) { size = n; best = id; } id++; }
  const outside = id;
  for (let x = 0; x < w; x++) for (const i of [x, (h - 1) * w + x]) if (!m.a[i] && lab[i] < 0) flood(i, 0, outside);
  for (let y = 0; y < h; y++) for (const i of [y * w, y * w + w - 1]) if (!m.a[i] && lab[i] < 0) flood(i, 0, outside);
  const a = new Uint8Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = lab[i] === best || (lab[i] === -1 && !m.a[i]) ? 1 : 0;
  return { w, h, a };
}
