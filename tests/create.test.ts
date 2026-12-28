import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { CLIPS, needs, poseAt } from '../src/engine/anim';
import { rigFor, solvePose } from '../src/engine/body';
import { cutPart, laid } from '../src/engine/cut';
import { addRaw, autoPlace, guessPiece, prepare, TURNS } from '../src/engine/import';
import { kernel } from '../src/engine/kernel';
import { distance, packBits, unpackBits } from '../src/engine/marks';
import { type Frame, makeBody } from '../src/engine/measures';
import { buildPart, plainPlate, reportOf } from '../src/engine/parts';
import { bounds, openEdges, volume } from '../src/engine/patch';
import { cleanRecipe, decodeRecipe, DEFAULT_RECIPE, encodeRecipe, type Mark, type PartId, type Recipe } from '../src/engine/recipe';
import type { MF } from '../src/engine/solid';
import { SAMPLES } from '../src/data/community';

const body = (height = 1780, weight = 75, frame: Frame = 'even') => makeBody({ id: 'b', name: 'b', height, weight, frame });
const PLATES: PartId[] = ['helm', 'gorget', 'chest', 'back', 'abdomen', 'belt', 'pauldron', 'upperarm', 'elbow', 'forearm', 'hand', 'tasset', 'thigh', 'knee', 'shin', 'boot'];
const plain: Recipe = { ...DEFAULT_RECIPE, style: 'plain' }, opts = { bed: [220, 220, 250] as [number, number, number], joint: 'key' as const, tol: 0.2, label: true };
let mf: MF;
beforeAll(async () => { mf = await kernel(async () => readFileSync('node_modules/manifold-3d/manifold.wasm')); });

const star = packBits((x, y) => { const a = Math.atan2(y - 32, x - 32), r = Math.hypot(x - 32, y - 32); return r < 18 + 10 * Math.cos(5 * a); });
const mark = (m: Partial<Mark>): Mark => ({ k: 'box', x: 0.5, y: 0.5, w: 0.2, h: 0.12, rot: 0, up: 2, bevel: 1.5, round: 0, zone: 1, ...m }) as Mark;
/** One of everything, overlapping on purpose, with one shape running off the edge. */
const busy: Mark[] = [
  mark({ x: 0.3, y: 0.6, w: 0.3, h: 0.24, rot: 18, up: 3, bevel: 2, twin: true }), mark({ k: 'oval', x: 0.42, y: 0.55, w: 0.22, h: 0.1, up: -1.4, bevel: 0.8, zone: 2 }),
  mark({ k: 'poly', w: 1, h: 1, y: 0.4, pts: [[0, 0.16], [-0.12, -0.05], [0.02, -0.02], [0.13, -0.12]], up: 2.5 }), mark({ k: 'stamp', bits: star, w: 0.16, h: 0.16, y: 0.75, zone: 3 }),
  mark({ x: 0.25, y: 0.3, w: 0.1, h: 0.05, rot: 30, hole: true, zone: -1, twin: true }), mark({ k: 'oval', x: 0.32, y: 0.3, w: 0.08, h: 0.08, hole: true, zone: -1 }), mark({ x: 0.98, y: 0.8, w: 0.2, h: 0.1, up: 1.5 }),
];
const drawn = (id: PartId, marks = busy): Recipe => ({ ...plain, parts: { [id]: { on: true, marks } } });

describe('drawing on a plate', () => {
  it('keeps every piece a closed solid', () => {
    for (const b of [body(1520, 46, 'curved'), body(1930, 110, 'broad')]) for (const id of PLATES) for (const style of ['plain', 'vanguard'] as const) {
      const rig = rigFor(b), s = buildPart(rig, { ...drawn(id), style }, id, 7), bare = buildPart(rig, { ...plain, style }, id, 7);
      expect(openEdges(s), `${id} ${style}`).toBe(0); expect(volume(s) / volume(bare), `${id} ${style}`).toBeGreaterThan(0.75); expect(s.pos.every(Number.isFinite), id).toBe(true);
    }
  }, 60000);
  it('follows the outline, not the grid under it', () => {
    const rig = rigFor(body()), area = (s: ReturnType<typeof buildPart>, z: number) => { let a = 0; for (let i = 0; i < s.zone.length; i++) if (s.zone[i] === z) { const p = [0, 1, 2].map((k) => [0, 1, 2].map((e) => s.pos[s.idx[i * 3 + k] * 3 + e])), u = p[1].map((v, e) => v - p[0][e]), v = p[2].map((w, e) => w - p[0][e]); a += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return a; };
    const at = (w: number) => area(buildPart(rig, drawn('abdomen', [mark({ k: 'oval', w, h: w, up: 0, zone: 3 })]), 'abdomen', 7), 3);
    // A disc: area grows with the square of its width, whatever the grid under it does.
    const a = at(0.1), b = at(0.2), c = at(0.137); expect(Math.abs(b / a / 4 - 1)).toBeLessThan(0.02); expect(Math.abs(c / a / 1.8769 - 1)).toBeLessThan(0.02);
  });
  it('still cuts to the bed and joins', () => {
    for (const id of ['chest', 'abdomen', 'helm'] as PartId[]) {
      const s = buildPart(rigFor(body(1850, 85)), drawn(id), id, 7), c = cutPart(mf, { key: id, id, side: 'C', solid: s }, opts);
      expect(c.closed, id).toBe(true); expect(c.pieces.length).toBeGreaterThan(1); expect(c.joints).toBeGreaterThan(0); expect(c.pieces.every((p) => p.fits)).toBe(true);
    }
  }, 60000);
  it('measures distance from the outline, and a picture survives packing', () => {
    const d = distance(mark({ k: 'box', w: 0.2, h: 0.1 }), 400, 300); expect(d(0.5, 0.5)).toBeCloseTo(-20); expect(d(0.6, 0.5)).toBeCloseTo(0); expect(d(0.62, 0.5)).toBeCloseTo(8); expect(d(0.65, 0.5)).toBeGreaterThan(8); expect(d(0.65, 0.5)).toBeLessThanOrEqual(20);
    expect(packBits((x, y) => !!unpackBits(star)[y * 64 + x])).toBe(star);
  });
  it('travels in a share code', () => { const r = drawn('chest'); expect(decodeRecipe('r-' + encodeRecipe(r))!.parts.chest!.marks).toEqual(cleanRecipe(r)!.parts.chest!.marks); });
  it('drops nonsense from a shared design', () => {
    const c = cleanRecipe({ ...plain, parts: { chest: { on: true, marks: [{ k: 'box', x: 'a' }, { k: 'virus' }, null, { ...mark({}), w: 1e9, up: 900 }], file: { id: '<script>', name: 'x' } } } });
    expect(c!.parts.chest!.file).toBeUndefined(); for (const m of c!.parts.chest!.marks ?? []) { expect(m.w).toBeLessThanOrEqual(2); expect(m.up).toBeLessThanOrEqual(40); expect(Number.isFinite(m.x)).toBe(true); }
  });
});

describe('bringing a model file', () => {
  const src = SAMPLES.find((d) => d.id === 'night-ferry')!;
  /** One of our own pieces, turned and in other units, as it could come from any modeller. */
  const file = (id: PartId, turn: number, scale: number) => {
    const s = buildPart(rigFor(src.body), src.recipe, id, 7), R = TURNS[turn], tri: number[] = [];
    for (const v of s.idx) { const p = [0, 1, 2].map((e) => s.pos[v * 3 + e]); tri.push(...[0, 1, 2].map((r) => (R[r * 3] * p[0] + R[r * 3 + 1] * p[1] + R[r * 3 + 2] * p[2]) * scale + 40)); }
    const raw = prepare((id + turn).split('').map((c) => (c.charCodeAt(0) % 16).toString(16)).join('').padEnd(16, '0'), `${id}.stl`, tri, null); addRaw(raw); return raw;
  };
  for (const [id, turn, scale] of [['helm', 5, 1], ['chest', 11, 0.1], ['forearm', 17, 1 / 25.4], ['shin', 22, 1], ['thigh', 3, 0.1]] as [PartId, number, number][]) it(`turns, sizes and refits a ${id}`, () => {
    const raw = file(id, turn, scale); expect(raw.open).toBe(0);
    for (const b of [body(1590, 52, 'curved'), body(1880, 98, 'broad')]) {
      const rig = rigFor(b), pl = autoPlace(raw, plainPlate(rig, plain, id), false), B = TURNS[pl.rot], A = TURNS[turn];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect([0, 1, 2].reduce((a, q) => a + B[i * 3 + q] * A[q * 3 + j], 0)).toBeCloseTo(i === j ? 1 : 0);
      const r: Recipe = { ...plain, pad: 9, parts: { [id]: { on: true, file: { id: raw.id, name: raw.name, size: 1, madeFor: 1740, follow: 1, ...pl } } } }, s = buildPart(rig, r, id, 7), rep = reportOf(s)!;
      expect(openEdges(s)).toBe(0); expect(rep.min).toBeGreaterThan(1); expect(rep.mid).toBeLessThan(25); expect(rep.thin).toBeGreaterThan(2.7);
      const c = cutPart(mf, { key: id, id, side: 'L', solid: s }, opts); expect(c.closed).toBe(true); expect(c.problem).toBeFalsy();
      for (const q of c.pieces) { const z = bounds(laid(q)).size; expect(q.fits).toBe(true); expect(z[2]).toBeLessThanOrEqual(250); }
    }
  }, 60000);
  it('says so when a file has holes', () => {
    const s = buildPart(rigFor(body()), plain, 'shin', 7), tri: number[] = []; for (const v of s.idx.slice(0, s.idx.length - 60)) tri.push(s.pos[v * 3], s.pos[v * 3 + 1], s.pos[v * 3 + 2]);
    const raw = prepare('dead'.repeat(4), 'shin.stl', tri, null); addRaw(raw); expect(raw.open).toBeGreaterThan(0);
    const r: Recipe = { ...plain, parts: { shin: { on: true, file: { id: raw.id, name: raw.name, size: 1, madeFor: 1780, follow: 1, ...autoPlace(raw, plainPlate(rigFor(body()), plain, 'shin'), false) } } } };
    expect(cutPart(mf, { key: 'shin', id: 'shin', side: 'L', solid: buildPart(rigFor(body()), r, 'shin', 7) }, opts).problem).toBeTruthy();
  });
  it('reads the piece from a file name', () => {
    for (const [n, p, s] of [['Helmet_v2.stl', 'helm', null], ['L_Forearm.stl', 'forearm', 'L'], ['right shoulder bell.obj', 'pauldron', 'R'], ['ChestPlate-Front.stl', 'chest', null], ['thigh-R.stl', 'thigh', 'R'], ['part07.stl', null, null]] as const) expect(guessPiece(n), n).toEqual({ part: p, side: s });
  });
});

describe('moves', () => {
  it('never lose a foot in the floor or a number', () => {
    for (const b of [body(1520, 46, 'curved'), body(1980, 130, 'broad')]) { const rig = rigFor(b); for (const c of CLIPS) { for (let t = 0; t <= c.len; t += c.len / 24) for (const m of Object.values(solvePose(rig, poseAt(rig, c, t)))) expect(m.every(Number.isFinite), `${c.id} ${t}`).toBe(true); const n = needs(rig, c); expect(Object.values(n).every(Number.isFinite), c.id).toBe(true); } }
  });
});
