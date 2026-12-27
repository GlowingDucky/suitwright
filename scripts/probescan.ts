import { makeBody, estimate, type Body, MEASURE_KEYS } from '../src/engine/measures';
import { rigFor, solvePose, restPose, skin, type SegId } from '../src/engine/body';
import { fitScan, fitPhotos, type Mask } from '../src/engine/scan';
import { kernel } from '../src/engine/solid';
import { mirror, merge, type Solid } from '../src/engine/patch';
import fs from 'node:fs';
const mf = await kernel(async () => fs.readFileSync('node_modules/manifold-3d/manifold.wasm'));
/** One fused skin, like a scan app would export, turned Z-up and in metres. */
export function fakeScan(b: Body) {
  const rig = rigFor(b), pose = restPose(); pose.L.raise = pose.R.raise = 28; pose.L.elbow = pose.R.elbow = 4; pose.L.hipOut = pose.R.hipOut = 7;
  const M = solvePose(rig, pose), list: any[] = [];
  const S = (id: SegId, bone: string) => { const t = skin(rig.seg[id], 60, 64), s: Solid = { pos: t.pos, idx: t.idx, zone: new Uint8Array(t.idx.length / 3) };
    for (const [k, q] of [['L', s], ['R', mirror(s)]] as const) { const m = new mf.Manifold(new mf.Mesh({ numProp: 3, vertProperties: q.pos, triVerts: q.idx })); list.push(m.transform(M[M[bone] ? bone : bone + k] as any)); if (M[bone]) break; } };
  S('torso', 'torso'); S('head', 'head'); S('arm', 'arm'); S('fore', 'fore'); S('hand', 'hand'); S('thigh', 'thigh'); S('shin', 'shin'); S('foot', 'foot');
  const g = mf.Manifold.union(list).getMesh(); return { pos: g.vertProperties as Float32Array, idx: g.triVerts };
}
void merge;
for (const [h, w, f] of [[1780, 75, 'even'], [1660, 68, 'curved'], [1900, 105, 'broad']] as const) {
  const truth = makeBody({ id: 't', name: 't', height: h, weight: w, frame: f, over: { waist: Math.round(estimate(h, w, f).waist * 1.08), calf: 400 } }), sc = fakeScan(truth);
  const p = new Float32Array(sc.pos.length); for (let i = 0; i < p.length; i += 3) { p[i] = -sc.pos[i] / 1000; p[i + 1] = sc.pos[i + 2] / 1000 * 1; p[i + 2] = sc.pos[i + 1] / 1000; }
  const guess = makeBody({ id: 'g', name: 'g', height: h, weight: 80, frame: 'even' });
  const t = performance.now(), r = fitScan(guess, p, sc.idx);
  console.log(h, w, f, (performance.now() - t).toFixed(0) + 'ms', r.fit.notes);
  console.log('  scan ', MEASURE_KEYS.filter((k) => r.body.src[k] === 'scan').map((k) => `${k} ${truth.m[k]}→${r.body.m[k]} (${((r.body.m[k] / truth.m[k] - 1) * 100).toFixed(0)}%)`).join(', '));
  // Silhouettes at 640 px high.
  const sil = (ax: 0 | 2): Mask => { const W = 420, Hh = 640, a = new Uint8Array(W * Hh), k = 600 / h; for (let i = 0; i < sc.idx.length; i += 3) { const q = [0, 1, 2].map((e) => { const v = sc.idx[i + e] * 3; return [W / 2 + sc.pos[v + ax] * k, 620 - sc.pos[v + 1] * k]; }); const x0 = Math.floor(Math.min(...q.map((c) => c[0]))), x1 = Math.ceil(Math.max(...q.map((c) => c[0]))), y0 = Math.floor(Math.min(...q.map((c) => c[1]))), y1 = Math.ceil(Math.max(...q.map((c) => c[1]))); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const e = q.map((c, j) => { const d = q[(j + 1) % 3]; return (d[0] - c[0]) * (y - c[1]) - (d[1] - c[1]) * (x - c[0]); }); if (e.every((v) => v >= 0) || e.every((v) => v <= 0)) if (x >= 0 && x < W && y >= 0 && y < Hh) a[y * W + x] = 1; } } return { w: W, h: Hh, a }; };
  const ph = fitPhotos(guess, sil(0), sil(2));
  console.log('  photo', MEASURE_KEYS.filter((k) => ph.body.src[k] === 'photo').map((k) => `${k} ${truth.m[k]}→${ph.body.m[k]} (${((ph.body.m[k] / truth.m[k] - 1) * 100).toFixed(0)}%)`).join(', '), ph.fit.notes);
}
