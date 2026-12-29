import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { rigFor } from '../src/engine/body';
import { cutPart } from '../src/engine/cut';
import { boneRole, cleanCuts, FIGURE_PARTS, type Frame, guessFrame, hangs, type Joint, readRig, refineFrame, roleAt, scraps, solidPiece, splitFigure, turned, turnFrame, upright, type V3 } from '../src/engine/figure';
import { addRaw, bodyKey } from '../src/engine/import';
import { kernel } from '../src/engine/kernel';
import { makeBody } from '../src/engine/measures';
import { buildPart, buildSuit, drawn, PARTS, plainPlate } from '../src/engine/parts';
import { bounds, openEdges, volume } from '../src/engine/patch';
import { cleanRecipe, DEFAULT_RECIPE, type FileRef, type PartId, type Recipe } from '../src/engine/recipe';
import { addSkin, moved, type Skin, skinOf, unmade, worn } from '../src/engine/skins';
import type { MF } from '../src/engine/solid';
import { wearable } from '../src/engine/wear';
import { NAMES, puppet } from './puppet';

let mf: MF; beforeAll(async () => { mf = await kernel(async () => readFileSync('node_modules/manifold-3d/manifold.wasm') as never); });
const stand = (names: string, o: Parameters<typeof puppet>[1] = {}) => { const P = puppet(names, o), R = readRig(P.joints)!, u = upright(R.frame), q = new Float32Array(P.pos.length); for (let i = 0; i < q.length; i += 3) q.set(turned(u, [P.pos[i], P.pos[i + 1], P.pos[i + 2]]), i); return { P, R, q, F: turnFrame(u, R.frame) }; };
const right = (a: Uint8Array, b: Uint8Array) => a.reduce((n, v, i) => n + (v === b[i] ? 1 : 0), 0) / a.length;

describe('a whole rigged figure', () => {
  it('reads bone names from many programs', () => {
    const T: [string, string, string | undefined][] = [['mixamorig:LeftForeArm', 'fore', 'L'], ['mixamorigRightUpLeg', 'thigh', 'R'], ['mixamorig:LeftLeg', 'shin', 'L'], ['Bip01 L Calf', 'shin', 'L'], ['Bip01_R_UpperArm', 'upper', 'R'], ['clavicle_l', 'clav', 'L'], ['lowerarm_twist_01_r', 'fore', 'R'], ['DEF-thigh.L.001', 'thigh', 'L'], ['J_Bip_R_LowerLeg', 'shin', 'R'], ['leg_rollupperpin1_lf_018', 'thigh', 'L'], ['arm_rolllowerpin2_rt', 'fore', 'R'], ['Head_end', 'head', undefined], ['spine_03', 'torso', undefined], ['LeftHandIndex1', 'hand', 'L'], ['foot_r', 'foot', 'R'], ['neck_01', 'neck', undefined]];
    for (const [n, r, s] of T) expect([n, boneRole(n).role, boneRole(n).side]).toEqual([n, r, s]); expect(boneRole('chainhip_part01_lf').role).toBeUndefined(); expect(boneRole('LeftArmTwist').role).toBeUndefined(); expect(boneRole('hand_ik_l').role).toBeUndefined();
  });
  it('says no to a skeleton that is not a person', () => { const J: Joint[] = ['root', 'body', 'leg_1', 'leg_2', 'leg_3', 'tail'].map((name, i) => ({ name, up: i ? 0 : -1, pos: [i, 0, 0] })); expect(readRig(J)).toBeNull(); expect(readRig([])).toBeNull(); });
  for (const [names, o] of [['mixamo', { raise: 86 }], ['studio', { raise: 48, turn: 90, scale: 0.01 }], ['maya', { raise: 60, turn: -35, scale: 25 }]] as const) it(`sorts plates by ${names} bones, whatever the size and direction`, () => { const { P, R, q, F } = stand(names, o); expect(NAMES[names]).toBeDefined(); expect(right(splitFigure(q, P.codes(R.role, R.side), new Uint8Array(P.truth.length), F), P.truth)).toBeGreaterThan(0.99); }, 60000);
  it('still sorts most of it without a skeleton', () => { const { P, q } = stand('mixamo', { raise: 70 }), F = guessFrame(q), code = new Uint8Array(P.truth.length); for (let i = 0; i < code.length; i++) code[i] = roleAt(F, [q[i * 9], q[i * 9 + 1], q[i * 9 + 2]]); expect(right(splitFigure(q, code, new Uint8Array(code.length), F), P.truth)).toBeGreaterThan(0.75); }, 60000);
  const hex = (n: number) => (n + 0xabc000).toString(16).padStart(32, '0'), plain: Recipe = { ...DEFAULT_RECIPE, style: 'plain', parts: {} };
  /** One plate of the figure as the screen keeps it: the original triangles, with a direction and a picture place for each corner. */
  const pick = (q: Float32Array, part: Uint8Array, F: Frame, id: PartId, side: 'L' | 'R', turn = 1): Skin => {
    const c = FIGURE_PARTS.indexOf(id) * 2 + (side === 'R' ? 1 : 0), l: number[] = []; part.forEach((v, i) => { if (v === c) l.push(...q.subarray(i * 9, i * 9 + 9)); }); const pos = Float32Array.from(l), nrm = new Float32Array(l.length);
    for (let i = 0; i < l.length; i += 9) { const u = [0, 1, 2].map((k) => l[i + 3 + k] - l[i + k]), v = [0, 1, 2].map((k) => l[i + 6 + k] - l[i + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], h = Math.hypot(...n) || 1; for (let e = 0; e < 3; e++) nrm.set(n.map((x) => x / h), i + e * 3); }
    const s: Skin = { id: hex(c), name: id, part: id, side, turn, frame: F, pos, nrm, uv: new Float32Array((l.length / 3) * 2), groups: [{ start: 0, count: l.length / 3, mat: 'm' }] }; addSkin(s); return s;
  };
  const ref = (s: Skin, body: string, height: number): FileRef => ({ id: s.id, name: s.name, rot: 0, unit: 1, size: 1, pos: [0, 0, 0], flip: false, madeFor: height, follow: 1, from: { id: s.id, name: s.name, rot: 0, size: 1, pos: [0, 0, 0], flip: false, room: 0, wall: 4, open: true, look: true, body } });
  const box = (p: Float32Array) => { const b = bounds(p); return b.hi.map((v, k) => v - b.lo[k]); }, people = [makeBody({ id: 's', name: 's', height: 1640, weight: 58, frame: 'curved' }), makeBody({ id: 't', name: 't', height: 2010, weight: 95, frame: 'even' })];

  it('keeps the proportions of the figure on a small and on a tall person', () => {
    const { P, R, q, F } = stand('studio'), part = splitFigure(q, P.codes(R.role, R.side), new Uint8Array(P.truth.length), F);
    for (const b of people) {
      const rig = rigFor(b), grow = (id: PartId) => { const s = pick(q, part, F, id, 'L'), w = worn(rig, plain, s); expect(w.pos).toHaveLength(s.pos.length); return Math.hypot(...box(w.pos)) / Math.hypot(...box(s.pos)); };
      const all = (['helm', 'chest', 'pauldron', 'knee', 'thigh', 'shin'] as PartId[]).map((id) => [id, grow(id)] as const), mid = all.map((v) => v[1]).sort((x, y) => x - y)[2];
      for (const [id, k] of all) { expect(k / mid, `${id} at ${b.m.height}`).toBeGreaterThan(0.8); expect(k / mid, `${id} at ${b.m.height}`).toBeLessThan(id === 'helm' ? 1.4 : 1.25); }
      const h = worn(rig, plain, pick(q, part, F, 'helm', 'L')), hb = bounds(h.pos); expect(hb.hi[1]).toBeGreaterThan(rig.headH); expect(hb.hi[1]).toBeLessThan(rig.headH * 1.6); expect(hb.lo[1]).toBeLessThan(rig.headH * 0.45);
      for (let i = 0; i < h.nrm!.length; i += 300) expect(Math.hypot(h.nrm![i], h.nrm![i + 1], h.nrm![i + 2])).toBeCloseTo(1, 3);
    }
  }, 120000);
  it('faces outward on both sides of the body', () => {
    const { P, R, q, F } = stand('studio'), part = splitFigure(q, P.codes(R.role, R.side), new Uint8Array(P.truth.length), F), rig = rigFor(people[0]);
    for (const side of ['L', 'R'] as const) { const w = worn(rig, plain, pick(q, part, F, 'shin', side)), p = w.raw.pos, x = w.raw.idx, c = rig.seg.shin; let out = 0, n = 0, same = 0; for (let i = 0; i < x.length; i += 3) { const [A, B, C] = [x[i], x[i + 1], x[i + 2]].map((v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]), u = B.map((v, k) => v - A[k]), v = C.map((w2, k) => w2 - A[k]), m = [u[1] * v[2] - u[2] * v[1], 0, u[0] * v[1] - u[1] * v[0]], s = c.at(A[1]); n++; if (m[0] * (A[0] - s.cx) + m[2] * (A[2] - s.cz) > 0) out++; } for (let i = 0; i < w.pos.length; i += 3) { const s = c.at(w.pos[i + 1]); if (w.nrm![i] * (w.pos[i] - s.cx) + w.nrm![i + 2] * (w.pos[i + 2] - s.cz) > 0) same++; } expect(out / n, side).toBeGreaterThan(0.9); expect(same / (w.pos.length / 3), side).toBeGreaterThan(0.9); }
  }, 60000);
  it('shows the original first and makes closed shapes for the printer later', () => {
    const { P, R, q, F } = stand('studio'), part = splitFigure(q, P.codes(R.role, R.side), new Uint8Array(P.truth.length), F), b = people[0], rig = rigFor(b);
    for (const [id, side, long] of [['helm', 'L', 0], ['chest', 'L', 0], ['forearm', 'R', rig.joint.foreArm], ['shin', 'L', rig.joint.shin], ['pauldron', 'L', 0], ['boot', 'R', 0]] as [PartId, 'L' | 'R', number][]) {
      const s = pick(q, part, F, id, side), r1 = cleanRecipe({ ...plain, parts: { [id]: { on: true, file: ref(s, bodyKey(rig), b.m.height) } } })!, f = r1.parts[id]!.file!; expect(f.from!.look, id).toBe(true); expect(f.from!.open, id).toBe(true); expect(unmade(f), id).toBe(true); expect(skinOf(f), id).toBe(s);
      const w = worn(rig, r1, s), seen = buildPart(rig, r1, id, 5)!; expect(seen.idx.length, id).toBe(s.pos.length / 3); // every triangle of the maker, nothing rebuilt
      const flat = drawn(rig, r1).parts[id]!.file!; expect(unmade(flat), id).toBe(false);
      const go = moved(w, f.from!), at = new Float32Array(w.pos.length); for (let i = 0; i < at.length; i += 3) at.set(go.p([w.pos[i], w.pos[i + 1], w.pos[i + 2]]), i); expect(Math.abs(at[0] - w.pos[0]), id).toBeLessThan(0.01);
      const long2 = moved(w, f.from!, { l: 1.2 }), up = new Float32Array(w.pos.length); for (let i = 0; i < up.length; i += 3) up.set(long2.p([w.pos[i], w.pos[i + 1], w.pos[i + 2]]), i); expect(box(up)[1] / box(at)[1], id).toBeCloseTo(1.2, 2); expect(box(up)[0], id).toBeCloseTo(box(at)[0], 1);
      const made = solidPiece(at, w.line.map(go.p) as V3[], hex(900 + FIGURE_PARTS.indexOf(id)), id, 1.2e6); expect(made.raw.open, id).toBe(0); expect(openEdges(made.raw), id).toBe(0); expect(volume(made.raw), id).toBeGreaterThan(0); box(made.raw.pos).forEach((v, k) => expect(Math.abs(v - box(at)[k]), `${id} ${k}`).toBeLessThan(16)); if (long) expect(box(made.raw.pos)[1], id).toBeLessThan(long * 1.25);
      const m0 = bounds(plainPlate(rig, r1, id).pos), done = wearable(mf, rig, r1, id, made.raw, { rot: 0, unit: 1, size: 1, flip: false, pos: made.middle.map((v, k) => v - (m0.lo[k] + m0.hi[k]) / 2) as V3 }, { room: 0, wall: 4, open: true }, id, hex(950 + FIGURE_PARTS.indexOf(id))); expect(done.raw.open, id).toBe(0); expect(done.report.grams, id).toBeGreaterThan(40); expect(done.report.grams, id).toBeLessThan(1500); addRaw(done.raw); if (id === 'helm') expect(box(done.raw.pos)[1]).toBeGreaterThan(box(at)[1] * 0.8); // the chin stays on
      const r2 = cleanRecipe({ ...plain, parts: { [id]: { on: true, file: { ...f, id: done.raw.id, pos: done.pos, from: { ...f.from, halves: id === 'helm' } } } } })!; expect(unmade(r2.parts[id]!.file), id).toBe(false); expect(r2.parts[id]!.file!.from!.halves, id).toBe(id === 'helm');
      for (const p of buildSuit(b, r2, 5, [id])) { const k = cutPart(mf, p, { bed: [256, 256, 256], joint: 'pin', tol: 0.2, label: true, ...(id === 'helm' ? { halves: rig.seg.helm.at(rig.headH / 2).cz } : {}) }); expect(k.problem, id).toBeUndefined(); if (id === 'helm') expect(k.pieces.length).toBeGreaterThan(1); for (const x of k.pieces) expect(openEdges(x.solid), x.code).toBe(0); } expect(PARTS[id]).toBeDefined();
    }
  }, 240000);
  it('cuts skins that run over a joint along a clean line', () => {
    const { P, R, q, F } = stand('studio'), code = P.codes(R.role, R.side), n = code.length, g = cleanCuts({ pos: q, nrm: new Float32Array(n * 9).fill(0.5), uv: new Float32Array(n * 6), code, layer: new Uint8Array(n) }, F), area = (p: Float32Array) => { let a = 0; for (let i = 0; i < p.length; i += 9) { const u = [0, 1, 2].map((k) => p[i + 3 + k] - p[i + k]), v = [0, 1, 2].map((k) => p[i + 6 + k] - p[i + k]); a += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); } return a; };
    expect(g.code.length).toBeGreaterThan(n); expect(g.pos).toHaveLength(g.code.length * 9); expect(g.uv).toHaveLength(g.code.length * 6); expect(area(g.pos) / area(q)).toBeCloseTo(1, 3);
    const y = F.hip[1] + (F.neck[1] - F.hip[1]) * 0.44; let across = 0; for (let i = 0; i < g.code.length; i++) { if (g.code[i] >> 1 !== 2) continue; const l = [1, 4, 7].map((k) => g.pos[i * 9 + k]); if (Math.min(...l) < y - 0.2 && Math.max(...l) > y + 0.2) across++; } expect(across).toBe(0);
  }, 60000);
  it('leaves out a cape, and no armour', () => {
    const { P, R, q, F } = stand('studio'), code = P.codes(R.role, R.side), n = code.length, shell = new Int32Array(n); splitFigure(q, code, new Uint8Array(n), F, shell); expect(hangs(q, shell, code, F)).toEqual([]);
    const cape: number[] = [], z = Math.min(F.hip[2], F.neck[2]) - 380, y0 = F.hip[1] - 600, y1 = F.neck[1] - 60; for (let i = 0; i < 10; i++) for (let j = 0; j < 20; j++) { const x = (a: number) => -300 + a * 60, y = (b: number) => y0 + ((y1 - y0) * b) / 20; cape.push(x(i), y(j), z, x(i + 1), y(j), z, x(i + 1), y(j + 1), z, x(i), y(j), z, x(i + 1), y(j + 1), z, x(i), y(j + 1), z); }
    const all = new Float32Array(q.length + cape.length); all.set(q); all.set(cape, q.length); const c2 = new Uint8Array(all.length / 9).fill(4); c2.set(code); const s2 = new Int32Array(c2.length); splitFigure(all, c2, new Uint8Array(c2.length), F, s2); const out = hangs(all, s2, c2, F); expect(out).toEqual([s2[c2.length - 1]]);
  }, 60000);
  it('finds the joints of a figure without a skeleton', () => { const { q, F } = stand('mixamo', { raise: 28 }), g = refineFrame(q, guessFrame(q)), d = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); for (const s of ['L', 'R'] as const) { expect(d(g.arm[s][1], F.arm[s][1]), `elbow ${s}`).toBeLessThan(110); expect(d(g.leg[s][1], F.leg[s][1]), `knee ${s}`).toBeLessThan(110); expect(d(g.leg[s][2], F.leg[s][2]), `ankle ${s}`).toBeLessThan(90); } }, 60000);
  it('does not take a strap beside the neck for a shoulder plate', () => {
    const { P, F } = (() => { const q = stand('mixamo', { raise: 70 }); return { P: q.q, F: guessFrame(q.q) }; })(), n = P.length / 9, part = new Uint8Array(n).fill(FIGURE_PARTS.indexOf('back') * 2), me = FIGURE_PARTS.indexOf('pauldron') * 2; part[0] = me; for (let i = 1; i < n; i += 2) part[i] = me + 1;
    const o = scraps(P, part, () => true, F); expect(['chest', 'back']).toContain(FIGURE_PARTS[o[0] >> 1]); expect(o[1]).toBe(me + 1); expect(part[0]).toBe(me);
  });
  it('wears a plate on one side when it only exists there', () => {
    const one = cleanRecipe({ ...DEFAULT_RECIPE, parts: { pauldron: { on: true, one: 'R' }, chest: { on: true } } })!, l = buildSuit(makeBody({ id: 'o', name: 'o', height: 1780, weight: 76, frame: 'even' }), one, 12);
    expect(l.filter((b) => b.id === 'pauldron').map((b) => b.side)).toEqual(['R']); expect(bounds(l.find((b) => b.key === 'pauldronR')!.solid.pos)).toBeTruthy();
  });
});
