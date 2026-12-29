import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { bridge, inspect, look, makeRoom, planMounts } from '../src/engine/build';
import { rigFor } from '../src/engine/body';
import { cutPart } from '../src/engine/cut';
import { heightsOf, sharpen } from '../src/engine/detail';
import { stl, threeMf } from '../src/engine/export';
import { addRaw, prepare } from '../src/engine/import';
import { kernel } from '../src/engine/kernel';
import { makeBody } from '../src/engine/measures';
import { testMotion } from '../src/engine/motion';
import { buildSuit, PARTS, plainPlate } from '../src/engine/parts';
import { bounds, openEdges } from '../src/engine/patch';
import { DEFAULT_RECIPE, type PartId, type Recipe } from '../src/engine/recipe';
import { settingFor } from '../src/engine/setting';
import { type MF, toManifold } from '../src/engine/solid';
import { figuresOn } from '../src/sculpt/sheet';
import { greenDown, matchPictures, roleOf } from '../src/ui/pack';
import { unzipSync, strFromU8 } from 'fflate';

let mf: MF; beforeAll(async () => { mf = await kernel(async () => readFileSync('node_modules/manifold-3d/manifold.wasm') as never); });
const body = makeBody({ id: 'w', name: 'w', height: 1780, weight: 78, frame: 'even' }), rig = rigFor(body), plain: Recipe = { ...DEFAULT_RECIPE, style: 'plain', parts: {} };
/** A closed tube around a limb, as somebody's file: wide enough to wear, too long to move in. */
const sleeve = (id: PartId, k: number, grow: number, wall = 5): Recipe['parts'][PartId] => {
  const s = rig.seg[({ forearm: 'fore', upperarm: 'arm', helm: 'head' } as const)[id as 'forearm']], M = mf.Manifold, y0 = id === 'helm' ? -20 : s.y0 * k, y1 = id === 'helm' ? rig.headH + 30 : Math.min(s.y1, 0) + (k - 1) * 60, h = y1 - y0, c = s.at((y0 + y1) / 2), r = Math.max(c.a, c.bf, c.bb) + grow, at = (R: number, a: number, H: number) => { const q = M.cylinder(H, R, R, 64), t = q.rotate([-90, 0, 0]), o = t.translate([c.cx, y0 + a, c.cz]); return o; }, m = at(r + wall, 0, h).subtract(id === 'helm' ? at(r, -1, h - wall) : at(r, -1, h + 2)), g = m.getMesh(), id32 = (id.charCodeAt(0) * 1e6 + Math.round(grow * 10)).toString(16).padStart(32, '0'), raw = prepare(id32, id, g.vertProperties as Float32Array, g.triVerts), b = bounds(g.vertProperties as Float32Array), p = bounds(plainPlate(rig, plain, id).pos); addRaw(raw);
  return { on: true, file: { id: id32, name: id, rot: 0, unit: 1, size: 1, pos: b.lo.map((v, i) => (v + b.hi[i]) / 2 - (p.lo[i] + p.hi[i]) / 2) as [number, number, number], flip: false, madeFor: body.m.height, follow: 0, from: { id: id32, name: id, rot: 0, size: 1, pos: [0, 0, 0], flip: false, room: 0, wall, body: 'x' } } };
};

describe('build check', () => {
  it('cuts clearance until daily moves are possible, and keeps the pieces closed', () => {
    const r: Recipe = { ...plain, parts: { forearm: sleeve('forearm', 1.12, 16), upperarm: sleeve('upperarm', 1.12, 14) } }, before = testMotion(mf, body, r).find((m) => m.id === 'elbow')!; expect(before.ok).toBe(false);
    const room = makeRoom(mf, body, r, [], () => undefined); expect(room.length).toBeGreaterThan(0); const next: Recipe = { ...r, parts: { ...r.parts } };
    for (const q of room) { expect(q.lost).toBeGreaterThan(0); expect(q.lost).toBeLessThan(0.5); const id = `${q.id.charCodeAt(0).toString(16)}b`.padStart(32, '0'), raw = prepare(id, q.id, q.pos, q.idx), b = bounds(q.pos), p = bounds(plainPlate(rig, plain, q.id).pos); expect(raw.open, q.id).toBe(0); addRaw(raw); next.parts[q.id] = { on: true, file: { ...r.parts[q.id]!.file!, id, pos: b.lo.map((v, i) => (v + b.hi[i]) / 2 - (p.lo[i] + p.hi[i]) / 2) as [number, number, number] } }; }
    const after = testMotion(mf, body, next).find((m) => m.id === 'elbow')!; expect(after.skipped).toBeUndefined(); expect(after.reach).toBeGreaterThan(before.reach); expect(after.ok).toBe(true);
  }, 120000);
  it('never calls a joint free when a piece could not be tested', () => { const pos = Float32Array.from([0, 0, 0, 90, 0, 0, 0, 200, 0, 0, 0, 0, 0, 200, 0, 0, 0, 90, 0, 0, 0, 0, 0, 90, 90, 0, 0, 0, 200, 0, 0, 200, 90, 90, 200, 0]), id = 'ee'.padStart(32, '0'); addRaw(prepare(id, 'open', pos, null)); const q = testMotion(mf, body, { ...plain, parts: { forearm: { on: true, file: { ...sleeve('forearm', 1, 16)!.file!, id } }, upperarm: { on: true } } }).find((m) => m.id === 'elbow')!; expect(q.ok).toBe(false); expect(q.skipped).toContain('forearm'); });
  it('knows whether a hand fits through', () => {
    const wide = inspect(mf, body, { ...plain, parts: { forearm: sleeve('forearm', 1, 20) } }, 'forearm', 'L')!, slim = inspect(mf, body, { ...plain, parts: { forearm: sleeve('forearm', 1, -12) } }, 'forearm', 'L')!;
    expect(wide.on.how).toBe('slides'); expect(slim.on.how).toBe('halves'); expect(wide.on.have).toBeGreaterThan(slim.on.have); expect(wide.wall).toBeGreaterThan(4); expect(wide.wall).toBeLessThan(6.5); expect(wide.gap).toBeGreaterThan(slim.gap); expect(wide.pads.length).toBeGreaterThan(0);
  });
  it('sees nothing from a closed helmet and something once the eyes are cut', () => { const c = sleeve('helm', 1, 12)!, m = toManifold(mf, buildSuit(body, { ...plain, parts: { helm: c } }, 5, ['helm'])[0].solid).m, shut = look(m, rig), y = rig.headH * 0.471, open = look(m.subtract(mf.Manifold.cube([130, 46, 300], true).translate([0, y, 150])), rig); expect(shut.ahead).toBe(0); expect(shut.air).toBeLessThan(0.05); expect(open.ahead).toBeGreaterThan(0.5); expect(open.wide).toBeGreaterThan(20); });
  it('prints strap anchors that hold on to the wall, and cuts halves with magnets', () => {
    const r: Recipe = { ...plain, parts: { forearm: sleeve('forearm', 1, 14) } }, b = buildSuit(body, r, 5, ['forearm'])[0], m = toManifold(mf, b.solid).m, plan = planMounts(m, rig, 'forearm', true); expect(plan.length).toBeGreaterThanOrEqual(4);
    for (const q of plan) { const x = bridge(mf, q[0]), u = m.add(x); expect(u.decompose()).toHaveLength(1); expect(u.volume()).toBeGreaterThan(m.volume()); }
    const k = cutPart(mf, b, { bed: [320, 320, 320], joint: 'pin', tol: 0.2, label: true, halves: rig.seg.fore.at(-80).cz, mounts: plan }); expect(k.problem).toBeUndefined(); expect(k.pieces.length).toBe(2); expect(k.magnets).toBeGreaterThan(0); expect(k.mounts!.length).toBeGreaterThanOrEqual(4); for (const p of k.pieces) expect(openEdges(p.solid)).toBe(0); expect(PARTS.forearm).toBeDefined();
  }, 60000);
});

describe('detail', () => {
  const N = 64, wave = (x: number) => 1.5 * Math.sin((2 * Math.PI * x * 8) / N), slope = (x: number) => ((1.5 * 2 * Math.PI * 8) / N) * Math.cos((2 * Math.PI * x * 8) / N);
  const picture = (down = false) => { const d = new Uint8ClampedArray(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = -slope(x), b = slope(y) * (down ? -1 : 1), l = Math.hypot(a, b, 1), o = (y * N + x) * 4; d[o] = (a / l) * 127.5 + 128; d[o + 1] = (b / l) * 127.5 + 128; d[o + 2] = (1 / l) * 127.5 + 128; d[o + 3] = 255; } return d; };
  it('turns a relief picture back into heights', () => { const h = heightsOf(picture(), N); let e = 0, top = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const w = wave(x) + wave(y); e += (h[y * N + x] - w * 0.75) ** 2; top = Math.max(top, h[y * N + x]); } expect(top).toBeGreaterThan(1.4); expect(Math.sqrt(e / N / N)).toBeLessThan(0.8); });
  it('works that relief into a closed solid', () => {
    const c = mf.Manifold.cube([64, 64, 10]).getMesh(), raw = prepare('dd'.padStart(32, '0'), 'slab', c.vertProperties as Float32Array, c.triVerts), z = 5, q = [[-32, -32], [32, -32], [32, 32], [-32, -32], [32, 32], [-32, 32]], src = { pos: Float32Array.from(q.flatMap(([x, y]) => [x, y, z])), nrm: Float32Array.from(q.flatMap(() => [0, 0, 1])), uv: Float32Array.from(q.flatMap(([x, y]) => [(x + 32) / 64, (32 - y) / 64])), groups: [{ start: 0, count: 6, mat: 'm' }] };
    const s = sharpen(mf, raw, src, new Map([['m', { n: N, h: heightsOf(picture(), N) }]]), { most: 40000, reach: 2.5, depth: 1, round: true })!, b = bounds(s.pos); expect(b.hi[2]).toBeGreaterThan(5.8); expect(b.hi[2]).toBeLessThan(8); expect(b.lo[2]).toBeCloseTo(-5, 1); const m = new mf.Manifold(new mf.Mesh({ numProp: 3, vertProperties: s.pos, triVerts: s.idx })); expect(m.status()).toBe('NoError'); expect(m.volume()).toBeGreaterThan(64 * 64 * 9);
  });
  it('notices a relief picture that is painted upside down', () => { const twist = (down: boolean) => { const d = new Uint8ClampedArray(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const h = (u: number, v: number) => 2 * Math.sin(((u + v) * 2 * Math.PI * 4) / N), a = -(h(x + 1, y) - h(x - 1, y)) / 2, b = ((h(x, y + 1) - h(x, y - 1)) / 2) * (down ? -1 : 1), l = Math.hypot(a, b, 1), o = (y * N + x) * 4; d[o] = (a / l) * 127 + 128; d[o + 1] = (b / l) * 127 + 128; d[o + 2] = (1 / l) * 127 + 128; d[o + 3] = 255; } return d; }; expect(greenDown(twist(false), N, N)).toBe(false); expect(greenDown(twist(true), N, N)).toBe(true); });
});

describe('packs and sheets', () => {
  it('finds the pictures that belong to a material', () => {
    expect(roleOf('T_Guard_Helm_Norm.tga.png').role).toBe('normal'); expect(roleOf('helm_BaseColor.png').role).toBe('colour'); expect(roleOf('gltf_embedded_0@channels=G.jpeg').role).toBe('rough');
    const m = matchPictures(['M_Reef_Body_Armor', 'M_Reef_Body_Base', 'M_Reef_Boots', 'M_Reef_Cape_Alpha'], ['T_KitA01_Body_Diff.png', 'T_KitA01_Body_Norm.png', 'T_Base_BodyB01_Diff.png', 'T_KitA01_Boots_Diff.png', 'T_KitA01_Boots_Norm.png', 'T_Cape_Diff.png', 'Opacity_map.png']);
    expect(m[0].colour).toBe('T_KitA01_Body_Diff.png'); expect(m[0].normal).toBe('T_KitA01_Body_Norm.png'); expect(m[1].colour).toBe('T_Base_BodyB01_Diff.png'); expect(m[2].normal).toBe('T_KitA01_Boots_Norm.png'); expect(m[3].alpha).toBe('Opacity_map.png'); expect(m[2].alpha).toBeUndefined();
  });
  it('finds three figures on a sheet with a dark bar below', () => { const W = 300, H = 200, d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, bar = y > 184, g = bar ? 10 : 150 + ((x * 7 + y * 3) % 5); let c = [g, g, g]; for (const cx of [50, 150, 250]) if (!bar && y > 14 && y < 176 && Math.abs(x - cx) < (y < 45 ? 8 : y < 100 ? 20 : 13)) c = [70, 90, 40]; d.set([...c, 255], o); } const r = figuresOn(d, W, H); expect(r).toHaveLength(3); expect(r[1][0] + r[1][2] / 2).toBeCloseTo(0.5, 1); expect(r[0][3]).toBeGreaterThan(0.75); expect(r[0][1] + r[0][3]).toBeLessThan(0.95); });
  it('gives a knee more walls than a shoulder, also in the print file', () => {
    const base = { layer: 0.2 as const, walls: 4, infill: 0.15 }, k = settingFor('knee', base, true), s = settingFor('pauldron', base, true); expect(k.walls).toBeGreaterThan(s.walls); expect(settingFor('knee', base, false)).toEqual(base);
    const box = { pos: Float32Array.from([0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 9]), idx: [0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2], zone: [0, 0, 0, 0] }, z = unzipSync(threeMf([{ name: 'KN-1', ...box, set: k }, { name: 'SH-1', ...box, set: s }], ['#111111', '#222222', '#333333', '#444444'], 't')), x = strFromU8(z['Metadata/Slic3r_PE_model.config']); expect(x).toContain(`key="perimeters" value="${k.walls}"`); expect(x).toContain(`key="perimeters" value="${s.walls}"`); expect(x.match(/<object id="/g)).toHaveLength(2);
  });

  it('writes an STL that stays closed where two corners share a spot', () => {
    const cube = (d: number) => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [(i & 1) + d, ((i >> 1) & 1) + d, (i >> 2) & 1]), f = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
    const b = stl(Float32Array.from([...cube(0), ...cube(1)]), [...f, ...f.map((v) => v + 8)]), d = new DataView(b.buffer, b.byteOffset), use = new Map<string, number>(); // two cubes that touch along one edge
    for (let i = 0; i < d.getUint32(80, true); i++) { const p = [0, 1, 2].map((k) => [0, 1, 2].map((e) => d.getFloat32(84 + i * 50 + 12 + k * 12 + e * 4, true)).join()); for (let k = 0; k < 3; k++) { const e = [p[k], p[(k + 1) % 3]].sort().join('|'); use.set(e, (use.get(e) ?? 0) + 1); } }
    expect([...use.values()].every((n) => n === 2)).toBe(true);
  });
});
