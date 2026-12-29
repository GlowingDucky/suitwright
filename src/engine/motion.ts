import type { Manifold } from 'manifold-3d';
import { type Body } from './measures';
import { type Limb, type Pose, restPose, rigFor, solvePose } from './body';
import { activeParts, buildPart, PARTS } from './parts';
import { mirror } from './patch';
import type { PartId, Recipe } from './recipe';
import { type MF, mat4, toManifold } from './solid';

export type MoveId = 'elbow' | 'knee' | 'hip' | 'raise' | 'yaw' | 'nod';
interface Move { id: MoveId; label: string; act: string; short: string; from: number; to: number; need: number; a: PartId[]; b: PartId[]; both?: boolean; pose: (deg: number) => Pose; fix: Partial<Record<PartId, { l?: number; room?: number }>>; tip: string }
const L = (x: Partial<Limb>): Pose => { const p = restPose(); return { ...p, L: { ...p.L, ...x } }; };
export const MOVES: Move[] = [
  { id: 'elbow', label: 'Bend your elbow', act: 'Drink, eat, touch your face', short: 'You cannot reach your face.', from: 10, to: 145, need: 110, a: ['forearm'], b: ['upperarm'], pose: (d) => L({ elbow: d }), fix: { forearm: { l: 0.86 }, upperarm: { l: 0.9 } }, tip: 'Shorten the forearm and upper arm' },
  { id: 'raise', label: 'Raise your arm', act: 'Wave, hug, take a photo', short: 'You cannot lift your arm to shoulder height.', from: 17, to: 150, need: 90, a: ['pauldron', 'upperarm'], b: ['helm', 'chest', 'back', 'gorget'], pose: (d) => L({ raise: d }), fix: { pauldron: { l: 0.86 }, gorget: { l: 0.8 } }, tip: 'Shorten the shoulder and collar' },
  { id: 'yaw', label: 'Turn your head', act: 'Cross a road, look for friends', short: 'You have to turn your whole body to look sideways.', from: 0, to: 80, need: 45, a: ['helm'], b: ['gorget', 'chest', 'back', 'pauldron'], both: true, pose: (d) => ({ ...restPose(), yaw: d }), fix: { helm: { l: 0.94 }, gorget: { l: 0.85 } }, tip: 'Shorten the helmet and collar' },
  { id: 'nod', label: 'Look down', act: 'Stairs, phone, badge', short: 'You cannot see stairs.', from: 0, to: 50, need: 20, a: ['helm'], b: ['gorget', 'chest', 'pauldron'], both: true, pose: (d) => ({ ...restPose(), nod: d }), fix: { helm: { l: 0.92 }, gorget: { l: 0.82 } }, tip: 'Shorten the helmet and collar' },
  { id: 'hip', label: 'Lift your leg', act: 'Sit, climb stairs', short: 'You cannot sit down.', from: 0, to: 115, need: 85, a: ['tasset', 'thigh'], b: ['belt', 'abdomen'], pose: (d) => L({ hipFlex: d, knee: d }), fix: { tasset: { l: 0.88 }, thigh: { l: 0.84 }, belt: { l: 0.82 } }, tip: 'Shorten the hip plate, thigh and belt' },
  { id: 'knee', label: 'Bend your knee', act: 'Sit, kneel for a photo', short: 'You cannot kneel or sit normally.', from: 2, to: 135, need: 90, a: ['shin'], b: ['thigh'], pose: (d) => L({ knee: d }), fix: { shin: { l: 0.93 }, thigh: { l: 0.9 } }, tip: 'Shorten the thigh and shin' },
];
export interface MoveResult { id: MoveId; reach: number; need: number; max: number; ok: boolean; hits: [PartId, PartId] | null; rest: number; /** Plates that could not be tested. The angle says nothing about them. */ skipped?: PartId[] }

/**
 * Bends each joint until two plates bite into each other. Only plate against plate: skin, foam and
 * strap slack are not simulated, so treat the angle as the best case.
 */
export function testMotion(mf: MF, body: Body, r: Recipe): MoveResult[] {
  const rig = rigFor(body), on = new Set(activeParts(r)), solids = new Map<string, Manifold>(), miss = new Set<PartId>();
  const get = (id: PartId, right = false) => { const k = id + right; let m = solids.get(k); if (!m) { const s = buildPart(rig, r, id, 9); try { m = toManifold(mf, right ? mirror(s) : s).m; } catch { miss.add(id); m = mf.Manifold.cube(0.01).translate([0, -9000, 0]); } solids.set(k, m); } return m; };
  const out: MoveResult[] = [];
  for (const mv of MOVES) {
    const A = mv.a.filter((p) => on.has(p)), B = mv.b.filter((p) => on.has(p));
    if (!A.length || !B.length) { out.push({ id: mv.id, reach: mv.to, need: mv.need, max: mv.to, ok: true, hits: null, rest: 0 }); continue; }
    const only = (p: PartId, R: boolean) => { const o = r.parts[p]?.one; return !!o && o !== (R ? 'R' : 'L'); };
    const pairs = (A.flatMap((a) => B.flatMap((b) => (mv.both && PARTS[b].lr ? [[a, b, false], [a, b, true]] : [[a, b, false]]))) as [PartId, PartId, boolean][]).filter(([a, b, R]) => (PARTS[a].lr && PARTS[b].lr ? !(r.parts[a]?.one && r.parts[b]?.one && r.parts[a]!.one !== r.parts[b]!.one) : !(PARTS[b].lr && mv.both) || !only(b, R)));
    if (!pairs.length) { out.push({ id: mv.id, reach: mv.to, need: mv.need, max: mv.to, ok: true, hits: null, rest: 0 }); continue; }
    const bite = (deg: number) => {
      const M = solvePose(rig, mv.pose(deg));
      return pairs.map(([a, b, right]) => {
        const s = (p: PartId, rt: boolean) => { const d = PARTS[p]; return get(p, rt).transform(mat4(M[d.bone + (d.lr ? (rt ? 'R' : 'L') : '')])); };
        const x = s(a, false), y = s(b, right), z = x.intersect(y), v = z.isEmpty() ? 0 : z.volume();
        x.delete(); y.delete(); z.delete();
        return v;
      });
    };
    const base = bite(mv.from), over = (v: number[]) => { let k = -1, m = 350; v.forEach((q, i) => { if (q - base[i] > m) { m = q - base[i]; k = i; } }); return k; };
    let lo = mv.from, hi = mv.to, hit = -1;
    // Walk first, because plates can clear each other again past the collision.
    const step = (mv.to - mv.from) / 7;
    for (let d = mv.from + step; d <= mv.to + 0.1; d += step) { const k = over(bite(d)); if (k >= 0) { hi = d; hit = k; break; } lo = d; }
    if (hit >= 0) for (let i = 0; i < 4; i++) { const m = (lo + hi) / 2, k = over(bite(m)); if (k >= 0) { hi = m; hit = k; } else lo = m; }
    const reach = Math.round(hit < 0 ? mv.to : lo);
    out.push({ id: mv.id, reach, need: mv.need, max: mv.to, ok: reach >= mv.need, hits: hit < 0 ? null : [pairs[hit][0], pairs[hit][1]], rest: Math.round(Math.max(...base)) });
  }
  for (const m of solids.values()) m.delete();
  if (miss.size) for (const q of out) { const mv = MOVES.find((m) => m.id === q.id)!, l = [...mv.a, ...mv.b].filter((p) => miss.has(p)); if (l.length) { q.skipped = l; q.ok = false; } }
  return out;
}

/** Blend a move's suggested trims into the recipe, a third at a time, until it clears or runs out. */
export function fixMotion(mf: MF, body: Body, r: Recipe, id: MoveId): { recipe: Recipe; result: MoveResult[]; solved: boolean } {
  const mv = MOVES.find((m) => m.id === id)!;
  let recipe = r, result = testMotion(mf, body, r);
  for (const k of [0.4, 0.8, 1.2, 1.7]) {
    const parts = { ...r.parts };
    for (const p in mv.fix) { const f = mv.fix[p as PartId]!, c = r.parts[p as PartId] ?? { on: true }; parts[p as PartId] = { ...c, ...(f.l ? { l: Math.max(0.7, +((c.l ?? 1) * (1 - (1 - f.l) * k)).toFixed(3)) } : {}), ...(f.room ? { room: +((c.room ?? 0) + f.room * k).toFixed(1) } : {}) }; }
    recipe = { ...r, parts }; result = testMotion(mf, body, recipe);
    if (result.find((q) => q.id === id)!.ok) return { recipe, result, solved: true };
  }
  return { recipe, result, solved: false };
}
