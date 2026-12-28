import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { rigFor } from '../src/engine/body';
import { cutPart } from '../src/engine/cut';
import { boneRole, FIGURE_PARTS, guessFrame, type Joint, readRig, roleAt, solidPiece, splitFigure, turned, turnFrame, upright } from '../src/engine/figure';
import { addRaw, bodyKey } from '../src/engine/import';
import { kernel } from '../src/engine/kernel';
import { makeBody } from '../src/engine/measures';
import { buildSuit, PARTS, plainPlate } from '../src/engine/parts';
import { bounds, openEdges, volume } from '../src/engine/patch';
import { cleanRecipe, DEFAULT_RECIPE, type PartId, type Recipe } from '../src/engine/recipe';
import type { MF } from '../src/engine/solid';
import { sitLump, wearable } from '../src/engine/wear';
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
  it('turns open skins into closed plates that fit a smaller person', () => {
    const { P, R, q, F } = stand('studio'), part = splitFigure(q, P.codes(R.role, R.side), new Uint8Array(P.truth.length), F), b = makeBody({ id: 'w', name: 'w', height: 1640, weight: 58, frame: 'curved' }), rig = rigFor(b), r0: Recipe = { ...DEFAULT_RECIPE, style: 'plain', parts: {} };
    for (const [id, side, long] of [['chest', 'L', 0], ['forearm', 'R', rig.joint.foreArm], ['shin', 'L', rig.joint.shin], ['pauldron', 'L', 0], ['boot', 'R', 0]] as [PartId, 'L' | 'R', number][]) {
      const c = FIGURE_PARTS.indexOf(id) * 2 + (side === 'R' ? 1 : 0), sel: number[] = []; part.forEach((v, i) => { if (v === c) sel.push(i); }); const pos = new Float32Array(sel.length * 9), rgb = new Uint8Array(sel.length * 9); sel.forEach((t, j) => { pos.set(q.subarray(t * 9, t * 9 + 9), j * 9); rgb.set(P.rgb.subarray(t * 9, t * 9 + 9), j * 9); });
      const s = solidPiece(rig, r0, F, { part: id, side }, pos, rgb, 'ab'.padEnd(32, '0'), id, 1.2e6); expect(s.raw.open, id).toBe(0); expect(openEdges(s.raw), id).toBe(0); expect(volume(s.raw), id).toBeGreaterThan(0); expect(s.raw.rgb).toHaveLength(s.raw.pos.length); if (long) { const B = bounds(s.raw.pos); expect(B.hi[1] - B.lo[1], id).toBeLessThan(long * 1.1); expect(B.hi[1] - B.lo[1], id).toBeGreaterThan(long * 0.5); }
      const m0 = bounds(plainPlate(rig, r0, id).pos), seat = { rot: 0, unit: 1, size: 1, flip: false, pos: s.middle!.map((v, k) => v - (m0.lo[k] + m0.hi[k]) / 2) as [number, number, number] }, w = wearable(mf, rig, r0, id, s.raw, seat, { room: 0, wall: 4, open: true }, id, 'cd'.padEnd(32, '0')); expect(w.raw.open, id).toBe(0); expect(w.report.grams, id).toBeGreaterThan(40); expect(w.report.grams, id).toBeLessThan(1400); addRaw(w.raw);
      const recipe = cleanRecipe({ ...r0, parts: { [id]: { on: true, file: { id: w.raw.id, name: id, rot: 0, unit: 1, size: 1, pos: w.pos, flip: false, madeFor: b.m.height, follow: 1, own: true, from: { id: s.raw.id, name: id, ...seat, room: 0, wall: 4, open: true, body: bodyKey(rig) } } } } })!; expect(recipe.parts[id]!.file!.from!.open).toBe(true);
      for (const p of buildSuit(b, recipe, 5, [id])) { const k = cutPart(mf, p, { bed: [256, 256, 256], joint: 'pin', tol: 0.2, label: true }); expect(k.problem, id).toBeUndefined(); for (const x of k.pieces) expect(openEdges(x.solid), x.code).toBe(0); } expect(PARTS[id]).toBeDefined();
    }
  }, 120000);
  it('sizes a helmet by the head', () => { const { P, R, q, F } = stand('maya'), part = splitFigure(q, P.codes(R.role, R.side), new Uint8Array(P.truth.length), F), rig = rigFor(makeBody({ id: 'w', name: 'w', height: 1640, weight: 58, frame: 'even' })), r0: Recipe = { ...DEFAULT_RECIPE, style: 'plain', parts: {} }, l: number[] = []; part.forEach((v, i) => { if (v === 0) l.push(...q.subarray(i * 9, i * 9 + 9)); }); const s = solidPiece(rig, r0, F, { part: 'helm', side: 'L' }, Float32Array.from(l), undefined, 'ef'.padEnd(32, '0'), 'helm', 1.2e6); expect(s.middle).toBeNull(); const seat = sitLump(s.raw, rig, r0, 'helm', 0, false), B = bounds(s.raw.pos); expect((B.hi[1] - B.lo[1]) * seat.size).toBeGreaterThan(rig.headH); expect((B.hi[1] - B.lo[1]) * seat.size).toBeLessThan(rig.headH * 1.9); }, 60000);
});
