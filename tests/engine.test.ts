import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { rigFor, restPose, skin, solvePose, type SegId } from '../src/engine/body';
import { cutPart, type JointId, JOINTS, laid } from '../src/engine/cut';
import { estimatePiece, schedule } from '../src/engine/estimate';
import { stl } from '../src/engine/export';
import { checkMeasures, type Frame, makeBody, reestimate } from '../src/engine/measures';
import { fixMotion, testMotion } from '../src/engine/motion';
import { buildSuit } from '../src/engine/parts';
import { bounds, mirror, openEdges, type Solid, volume } from '../src/engine/patch';
import { MATERIALS, PRINTERS } from '../src/engine/printers';
import { cleanRecipe, CRESTS, type CrestId, decodeRecipe, DEFAULT_RECIPE, encodeRecipe, STYLES, type StyleId } from '../src/engine/recipe';
import { compareFit } from '../src/engine/refit';
import { fitPhotos, fitScan } from '../src/engine/scan';
import { kernel } from '../src/engine/kernel';
import type { MF } from '../src/engine/solid';
import { SAMPLES } from '../src/data/community';

const body = (height = 1780, weight = 75, frame: Frame = 'even') => makeBody({ id: 'b', name: 'b', height, weight, frame });
let mf: MF;
beforeAll(async () => { mf = await kernel(async () => readFileSync('node_modules/manifold-3d/manifold.wasm')); });

describe('bodies', () => {
  it('rebuilds every tape size it was given', () => {
    for (const b of [body(), body(1550, 48, 'curved'), body(1980, 130, 'broad')]) {
      const r = rigFor(b), L = r.torsoLen;
      for (const [k, y] of [['chest', 0.73], ['waist', 0.44], ['hip', 0.14]] as const) expect(Math.abs(r.seg.torso.girth(y * L) / b.m[k] - 1)).toBeLessThan(0.01);
      expect(Math.abs(r.seg.shin.girth(-0.3 * r.joint.shin) / b.m.calf - 1)).toBeLessThan(0.01);
      expect(checkMeasures(b.m)).toEqual({});
    }
  });
  it('keeps tape sizes when height changes', () => { const b = { ...body(), src: { waist: 'tape' as const } }; b.m = { ...b.m, waist: 999 }; const c = reestimate(b, { height: 1900 }); expect(c.m.waist).toBe(999); expect(c.m.chest).not.toBe(b.m.chest); });
});

describe('plates', () => {
  it('are closed solids in every style, crest and extreme body', () => {
    let k = 0;
    for (const s of Object.keys(STYLES) as StyleId[]) for (const [h, w, f] of [[1450, 42, 'curved'], [1780, 75, 'even'], [2050, 150, 'broad']] as const) for (const x of [0, 1]) {
      const crest = (Object.keys(CRESTS) as CrestId[])[++k % 5];
      for (const p of buildSuit(body(h, w, f), { ...DEFAULT_RECIPE, style: s, crest, point: x, bulk: x, relief: x ? 1.5 : 0.4, wall: x ? 5 : 2 }, 9)) { expect(openEdges(p.solid), `${s} ${p.key} ${h}`).toBe(0); expect(volume(p.solid), `${s} ${p.key}`).toBeGreaterThan(3000); }
    }
  }, 120000);
  it('change size with the body while the wall stays the same', () => {
    const wall = (b: ReturnType<typeof body>) => { const s = buildSuit(b, { ...DEFAULT_RECIPE, relief: 0.4 }, 6, ['shin'])[0].solid, g = s.grid!, i = Math.floor(g.nT / 2) * g.nS + 3; return { w: bounds(s.pos).size[1], inner: g.pts.slice(i * 3, i * 3 + 3) }; };
    expect(wall(body(1950)).w / wall(body(1600)).w).toBeGreaterThan(1.15);
  });
  it('refits per direction, and shows where plain scaling fails', () => {
    const rows = compareFit(body(1880, 98, 'broad'), body(1650, 62, 'curved'), DEFAULT_RECIPE), c = rows.find((r) => r.id === 'chest')!;
    expect(c.verdict).toBe('loose'); expect(Math.abs(c.w - c.l)).toBeGreaterThan(0.03);
    expect(compareFit(body(), body(), DEFAULT_RECIPE).every((r) => Math.abs(r.w - 1) < 1e-9 && r.verdict === 'fine')).toBe(true);
  });
});

describe('cutting', () => {
  for (const joint of Object.keys(JOINTS) as JointId[]) it(`fits the bed and stays closed with ${joint}`, () => {
    const bed: [number, number, number] = [220, 220, 250];
    for (const p of buildSuit(body(1850, 85), DEFAULT_RECIPE, 7, ['helm', 'chest', 'shin', 'belt'])) {
      const c = cutPart(mf, p, { bed, joint, tol: 0.2, label: true }), whole = volume(p.solid), sum = c.pieces.reduce((a, q) => a + q.volume, 0);
      expect(c.closed).toBe(true); expect(Math.abs(sum / whole - 1)).toBeLessThan(0.08);
      for (const q of c.pieces) { const s = bounds(laid(q)).size; expect(q.fits, q.code).toBe(true); expect(Math.min(s[0], s[1]) <= 220 && Math.max(s[0], s[1]) <= 220 && s[2] <= 250, `${q.code} ${s}`).toBe(true); }
      if (joint !== 'glue' && p.id === 'chest') expect(c.joints).toBeGreaterThan(1);
    }
  }, 60000);
  it('leaves a plate whole on a bed that is big enough', () => { const [p] = buildSuit(body(), DEFAULT_RECIPE, 8, ['chest']); expect(cutPart(mf, p, { bed: [420, 420, 480], joint: 'key', tol: 0.2, label: false }).pieces).toHaveLength(1); });
  it('writes a valid binary STL', () => { const [p] = buildSuit(body(), DEFAULT_RECIPE, 12, ['hand']), f = stl(p.solid.pos, p.solid.idx); expect(f.length).toBe(84 + (p.solid.idx.length / 3) * 50); expect(new DataView(f.buffer).getUint32(80, true)).toBe(p.solid.idx.length / 3); });
});

describe('movement', () => {
  it('catches an elbow blocked by long plates and gains bend by trimming', () => {
    const r = { ...DEFAULT_RECIPE, parts: { forearm: { on: true, l: 1.2 }, upperarm: { on: true, l: 1.2 } } }, a = testMotion(mf, body(), DEFAULT_RECIPE).find((m) => m.id === 'elbow')!, b = testMotion(mf, body(), r).find((m) => m.id === 'elbow')!;
    expect(b.reach).toBeLessThan(a.reach); expect(b.ok).toBe(false);
    const f = fixMotion(mf, body(), r, 'elbow'); expect(f.result.find((m) => m.id === 'elbow')!.reach).toBeGreaterThan(b.reach);
  }, 60000);
});

describe('scanning', () => {
  const fused = (h: number, w: number, f: Frame) => {
    const b = body(h, w, f), rig = rigFor(b), pose = restPose(); for (const l of [pose.L, pose.R]) { l.raise = 28; l.elbow = 4; l.hipOut = 7; }
    const M = solvePose(rig, pose), list = (['torso', 'head', 'arm', 'fore', 'hand', 'thigh', 'shin', 'foot'] as SegId[]).flatMap((id) => { const t = skin(rig.seg[id], 50, 56), s: Solid = { pos: t.pos, idx: t.idx, zone: new Uint8Array(t.idx.length / 3) }; return (M[id] ? [['', s]] : [['L', s], ['R', mirror(s)]] as [string, Solid][]).map(([k, q]) => new mf.Manifold(new mf.Mesh({ numProp: 3, vertProperties: (q as Solid).pos, triVerts: (q as Solid).idx })).transform(M[id + k] as any)); });
    const g = mf.Manifold.union(list).getMesh(); return { b, pos: g.vertProperties as Float32Array, idx: g.triVerts };
  };
  it('measures a scan in any unit and orientation', () => {
    for (const [h, w, f] of [[1780, 75, 'even'], [1660, 68, 'curved'], [1900, 105, 'broad']] as const) {
      const s = fused(h, w, f), p = new Float32Array(s.pos.length); for (let i = 0; i < p.length; i += 3) { p[i] = -s.pos[i] / 1000; p[i + 1] = s.pos[i + 2] / 1000; p[i + 2] = s.pos[i + 1] / 1000; } // z up, facing away, metres
      const r = fitScan(body(h, 80), p, s.idx).body;
      for (const k of ['chest', 'waist', 'hip', 'thigh', 'calf', 'inseam', 'bicep', 'forearmG', 'head'] as const) expect(Math.abs(r.m[k] / s.b.m[k] - 1), `${h} ${k}`).toBeLessThan(0.06);
    }
  }, 60000);
  it('refuses something that is not a person', () => { const c = mf.Manifold.cube([500, 1800, 300]).getMesh(); expect(() => fitScan(body(), c.vertProperties as Float32Array, c.triVerts)).toThrow(/standing person/); });
  it('refuses a photo without a full body', () => { const m = { w: 100, h: 200, a: new Uint8Array(20000) }; for (let y = 10; y < 50; y++) for (let x = 40; x < 60; x++) m.a[y * 100 + x] = 1; expect(() => fitPhotos(body(), m, m)).toThrow(/too little/); });
});

describe('recipes and prices', () => {
  it('survive a round trip through a link', () => { for (const d of SAMPLES) expect(decodeRecipe('https://x.y/#r-' + encodeRecipe(d.recipe))).toEqual(cleanRecipe(d.recipe)); });
  it('reject junk and strip what they do not know', () => {
    expect(decodeRecipe('r-nonsense')).toBeNull(); expect(cleanRecipe({ style: 'constructor' })).toBeNull(); expect(cleanRecipe(null)).toBeNull();
    const r = cleanRecipe({ ...DEFAULT_RECIPE, wall: 9e9, colors: { primary: 'url(evil)' }, parts: { chest: { on: true, w: NaN, evil: 1 } }, extra: 1 })!;
    expect(r.wall).toBe(6); expect(r.colors.primary).toBe(DEFAULT_RECIPE.colors.primary); expect(r).not.toHaveProperty('extra'); expect(r.parts.chest).toEqual({ on: true, w: 1 });
  });
  it('cost more for more plastic, and more printers finish sooner', () => {
    const e = (v: number) => estimatePiece({ volume: v, area: v / 1.6, support: 0, size: [200, 200, 100] }, PRINTERS[0], MATERIALS[0], { layer: 0.2, walls: 3, infill: 0.15 }, { kwh: 0.3, wear: 0.1, currency: 'EUR' });
    expect(e(3e5).total).toBeGreaterThan(e(1e5).total); expect(e(1e5).grams).toBeLessThan(124); expect(schedule([10, 8, 6, 4], 2)).toBeLessThan(schedule([10, 8, 6, 4], 1));
  });
});
