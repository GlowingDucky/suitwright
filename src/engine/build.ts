import type { Manifold } from 'manifold-3d';
import { type Rig, rigFor, solvePose } from './body';
import type { Body } from './measures';
import { MOVES, type MoveId } from './motion';
import { activeParts, buildPart, PARTS } from './parts';
import { cfg, type PartId, type Recipe } from './recipe';
import { type MF, mat4, toManifold } from './solid';
import { add, cross, dot, len, mul, norm, sub, type V3 } from './vec';
import { NEAR, TUBE } from './wear';

type M4 = ArrayLike<number>;
type Slot = 'L' | 'R' | 'C';
const app = (m: M4, p: V3): V3 => [0, 1, 2].map((r) => m[r] * p[0] + m[r + 4] * p[1] + m[r + 8] * p[2] + m[r + 12]) as V3;
const inv = (m: M4) => { const o = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1]; for (let r = 0; r < 3; r++) o[12 + r] = -(m[r * 4] * m[12] + m[r * 4 + 1] * m[13] + m[r * 4 + 2] * m[14]); return o; };
const times = (a: M4, b: M4) => Array.from({ length: 16 }, (_, i) => { const r = i % 4, c = i - r; return a[r] * b[c] + a[r + 4] * b[c + 1] + a[r + 8] * b[c + 2] + a[r + 12] * b[c + 3]; });
const boneOf = (id: PartId) => PARTS[id].bone + (PARTS[id].lr ? 'L' : '');

/** Which plate gives way where two of them would cut through each other while you simply stand. The first slides under. */
const REST: [PartId, PartId][] = [['gorget', 'helm'], ['chest', 'helm'], ['back', 'helm'], ['gorget', 'chest'], ['gorget', 'back'], ['abdomen', 'chest'], ['abdomen', 'back'], ['abdomen', 'belt'], ['chest', 'pauldron'], ['back', 'pauldron'], ['upperarm', 'pauldron'], ['upperarm', 'elbow'], ['forearm', 'elbow'], ['upperarm', 'forearm'], ['hand', 'forearm'], ['tasset', 'belt'], ['thigh', 'belt'], ['thigh', 'tasset'], ['thigh', 'knee'], ['shin', 'knee'], ['thigh', 'shin'], ['boot', 'shin']];
/** Who gives way to whom in a move. `fill` treats the other plate as a solid block, because your body fills it. */
const GIVE: { move: MoveId; cut: PartId; by: PartId; fill: boolean; /** Share of the plate that has to stay in this step. */ keep?: number }[] = [
  ...(['chest', 'back', 'gorget'] as const).map((cut) => ({ move: 'raise' as const, cut, by: 'upperarm' as const, fill: true })),
  ...(['gorget', 'helm'] as const).map((by) => ({ move: 'raise' as const, cut: 'pauldron' as const, by, fill: true })), ...(['chest', 'back'] as const).map((by) => ({ move: 'raise' as const, cut: 'pauldron' as const, by, fill: false })),
  ...(['chest', 'back'] as const).map((cut) => ({ move: 'raise' as const, cut, by: 'pauldron' as const, fill: false, keep: 0.8 })), // only what the shoulder plate itself could not give
  ...(['yaw', 'nod'] as const).flatMap((move) => (['gorget', 'chest', 'back', 'pauldron'] as const).map((cut) => ({ move, cut, by: 'helm' as const, fill: false }))),
  { move: 'hip', cut: 'tasset', by: 'abdomen', fill: true },
];
const HINGE: { move: MoveId; a: PartId; b: PartId }[] = [{ move: 'elbow', a: 'forearm', b: 'upperarm' }, { move: 'knee', a: 'shin', b: 'thigh' }, { move: 'hip', a: 'thigh', b: 'belt' }, { move: 'hip', a: 'thigh', b: 'abdomen' }, { move: 'hip', a: 'tasset', b: 'belt' }];
/** How much of a piece has to stay, whatever is in the way. A collar sits hidden under the chin and may lose most. */
const STAY: Partial<Record<PartId, number>> = { gorget: 0.3, tasset: 0.4, thigh: 0.45, belt: 0.45 };

export interface Room { id: PartId; side: Slot; pos: Float32Array; idx: Uint32Array; /** Share of the piece that had to go. */ lost: number }
/**
 * Takes away what collides. First where plates cross at rest, then along each daily move. Elbows and knees are trimmed on
 * both sides of the plane between the two limbs; elsewhere the plate you see least gives way.
 */
export function makeRoom(mf: MF, body: Body, r: Recipe, changed: PartId[], say: (t: string) => void): Room[] {
  const M = mf.Manifold, rig = rigFor(body), on = new Set(activeParts(r)), bin: Manifold[] = [], t = <T extends Manifold>(m: T) => { bin.push(m); return m; }, out: Room[] = [];
  /** `thin` is a light copy that all testing is done with, `tool` is everything that has to go. The detailed piece is cut once, at the end. */
  interface P { id: PartId; side: Slot; thin: Manifold; tool: Manifold | null; start: number; cuts: Manifold[] }
  const all = new Map<string, P>(); let any = false;
  const whole = (id: PartId, side: Slot): Manifold | null => { try { const m = toManifold(mf, buildPart(rig, r, id, 5, side === 'R' && !!cfg(r, id).fileR)).m; if (!m.isEmpty() && m.status() === 'NoError') return m; m.delete(); } catch { /* not closed, so it cannot be cut */ } return null; };
  const loose = (n: Manifold): Manifold | null => { const parts = n.decompose().map(t), v = parts.map((q) => q.volume()), big = Math.max(0, ...v), keep = parts.filter((_, i) => v[i] > Math.max(250, big * 0.05)); return !keep.length ? null : keep.length > 1 ? t(M.union(keep)) : keep[0]; };
  for (const id of on) for (const side of (PARTS[id].lr ? ['L', 'R'] : ['C']) as Slot[]) {
    const c = cfg(r, id), f = side === 'R' ? (c.fileR ?? c.file) : c.file; if (c.one && !c.fileR ? c.one !== side && PARTS[id].lr : side === 'R' && !c.fileR && c.file) continue; // a mirrored pair is cut once
    const m = whole(id, side); if (!m) continue; const thin = t(m.simplify(0.7)), start = thin.volume(); m.delete(); all.set(id + side, { id, side, thin, tool: null, start, cuts: [] }); if (f?.from) any = true;
  }
  if (!any) { for (const m of bin) m.delete(); return []; }
  const mine = (p: P) => { const c = cfg(r, p.id); return !!(p.side === 'R' ? c.fileR ?? c.file : c.file)?.from; }, flip = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const get = (id: PartId, side: Slot) => all.get(id + (PARTS[id].lr ? side : 'C')) ?? (PARTS[id].lr && !cfg(r, id).one ? all.get(id + 'L') : undefined);
  /** A plate in the world of one side of the body. The right side is worked on as if it were a left one. */
  const seen = (m: Manifold, id: PartId, side: Slot) => (side === 'R' && !PARTS[id].lr ? t(m.transform(mat4(flip))) : m), home = (m: Manifold, id: PartId, side: Slot) => (side === 'R' && !PARTS[id].lr ? t(m.transform(mat4(flip))) : m);
  const swollen = (m: Manifold, d: number): Manifold => { const g = m.getMesh(), n = g.vertProperties.length / g.numProp, p = new Float32Array(n * 3), N = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = g.vertProperties[i * g.numProp + k]; for (let i = 0; i < g.triVerts.length; i += 3) { const [a, b, c] = [0, 1, 2].map((e) => g.triVerts[i + e] * 3), u = [0, 1, 2].map((k) => p[b + k] - p[a + k]) as V3, v = [0, 1, 2].map((k) => p[c + k] - p[a + k]) as V3, x = cross(u, v); for (const q of [a, b, c]) for (let k = 0; k < 3; k++) N[q + k] += x[k]; } for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) p[i * 3 + k] += (N[i * 3 + k] / l) * d; } try { const o = new M(new mf.Mesh({ numProp: 3, vertProperties: p, triVerts: g.triVerts, mergeFromVert: g.mergeFromVert, mergeToVert: g.mergeToVert })); return t(o); } catch { return m; } };
  /** The plate with everything inside it, slice by slice. */
  const blocks = new Map<string, Manifold>(), block = (p: P): Manifold => { const k = p.id + p.side; let b = blocks.get(k); if (b) return b; const x = p.thin.boundingBox(), lo = x.min[1], hi = x.max[1], n = Math.max(1, Math.round((hi - lo) / 38)), hulls: Manifold[] = []; for (let i = 0; i < n; i++) { const slab = t(t(p.thin.trimByPlane([0, 1, 0], lo + ((hi - lo) * i) / n - 3)).trimByPlane([0, -1, 0], -(lo + ((hi - lo) * (i + 1)) / n + 3))); if (!slab.isEmpty()) hulls.push(t(slab.hull())); } b = hulls.length ? t(t(M.union(hulls)).simplify(1)) : p.thin; blocks.set(k, b); return b; };
  const lights = new Map<string, Manifold>(), light = (p: P): Manifold => { const k = p.id + p.side; let m = lights.get(k); if (!m) lights.set(k, (m = t(p.thin.simplify(1.5)))); return m; };
  /** Frees every helper shape that is no longer in use. A suit in full detail does not fit in memory twice. */
  const sweep = (hold: Manifold[] = []) => { const keep = new Set<Manifold>([...blocks.values(), ...lights.values(), ...hold]); for (const p of all.values()) { keep.add(p.thin); if (p.tool) keep.add(p.tool); for (const c of p.cuts) keep.add(c); } for (let i = bin.length - 1; i >= 0; i--) if (!keep.has(bin[i])) { bin[i].delete(); bin.splice(i, 1); } };
  const flush = (keep = 0, hold: Manifold[] = []): boolean => { // all cuts of a plate at once, then only what still hangs together
    let ok = true;
    for (const p of all.values()) {
      if (!p.cuts.length) continue; const list = p.cuts; p.cuts = []; if (!mine(p)) continue;
      const c = t(M.union(list)), n = loose(t(p.thin.subtract(c))); if (!n) continue; const v = n.volume(); if (v < Math.max(p.start * (STAY[p.id] ?? 0.5), p.thin.volume() * keep)) { ok = false; continue; } if (v > p.thin.volume() - 40) continue; // rather a stiff plate than half a plate
      p.thin = n; p.tool = p.tool ? t(t(p.tool.add(c)).simplify(0.2)) : c; blocks.delete(p.id + p.side); lights.delete(p.id + p.side);
    }
    sweep(hold); return ok;
  };
  const news = (a: PartId, b: PartId) => !changed.length || changed.includes(a) || changed.includes(b), S = solvePose(rig, MOVES[0].pose(MOVES[0].from)), sides: Slot[] = [...on].some((id) => PARTS[id].lr && all.has(id + 'R')) ? ['L', 'R'] : ['L'];
  say('Where plates cross');
  for (const side of sides) for (const [under, over] of REST) {
    if (!news(under, over)) continue;
    const a = get(under, side), b = get(over, side); if (!a || !b || (side === 'R' && a === get(under, 'L') && b === get(over, 'L') && PARTS[under].lr)) continue; const Ma = S[boneOf(under)], Mb = S[boneOf(over)], B = t(seen(b.thin, over, side).transform(mat4(times(inv(Ma), Mb)))), hit = t(seen(a.thin, under, side).intersect(B)); if (hit.isEmpty() || hit.volume() < 60) { sweep(); continue; }
    a.cuts.push(home(swollen(B, 1.2), under, side)); flush();
  }
  for (const p of all.values()) p.start = (p.start + p.thin.volume()) / 2; // what lies hidden under another plate counts for half
  const range = (id: MoveId, n: number) => { const m = MOVES.find((q) => q.id === id)!, to = Math.min(m.to, m.need + 8); return Array.from({ length: n + 1 }, (_, i) => m.from + ((to - m.from) * i) / n).map((d) => solvePose(rig, m.pose(d))); };
  for (const h of HINGE) {
    if (!news(h.a, h.b)) continue;
    say(MOVES.find((m) => m.id === h.move)!.label);
    for (const side of sides) {
      const a = get(h.a, side), b = get(h.b, side); if (!a || !b || (side === 'R' && a === get(h.a, 'L') && b === get(h.b, 'L'))) continue; const poses = range(h.move, 10).slice(1);
      for (const reach of [1, 0.7, 0.45]) { const A = block(a), B = block(b); for (const Q of poses.slice(0, Math.max(1, Math.round(poses.length * reach)))) {
        const Ma = Q[boneOf(h.a)], Mb = Q[boneOf(h.b)], o: V3 = [Ma[12], Ma[13], Ma[14]], da = mul([Ma[4], Ma[5], Ma[6]], -1) as V3, db: V3 = [Mb[4], Mb[5], Mb[6]], n = norm(sub(da, db)), d = dot(o, n); // a hangs from the joint, b stands on it
        const WA = t(A.transform(mat4(Ma))), WB = t(B.transform(mat4(Mb))), both = t(WA.intersect(WB)); if (both.isEmpty() || both.volume() < 100) continue;
        const inB = t(WB.trimByPlane(mul(n, -1) as V3, -d - 1.2)), inA = t(WA.trimByPlane(n, d - 1.2)); if (!inB.isEmpty()) a.cuts.push(t(inB.transform(mat4(inv(Ma))))); if (!inA.isEmpty()) b.cuts.push(t(inA.transform(mat4(inv(Mb)))));
      }
      if (flush()) break; } // rather bend a little less than lose half a plate
    }
  }
  for (const mv of ['raise', 'yaw', 'nod', 'hip'] as MoveId[]) {
    say(MOVES.find((m) => m.id === mv)!.label); const poses = range(mv, mv === 'raise' || mv === 'hip' ? 9 : 6), both = mv === 'yaw' ? poses.flatMap((q, i) => (i ? [q, solvePose(rig, MOVES.find((m) => m.id === 'yaw')!.pose(-((53 * i) / 6)))] : [q])) : poses;
    for (const side of sides) for (const g of GIVE) {
      if (g.move !== mv || !news(g.cut, g.by)) continue; const a = get(g.cut, side), b = get(g.by, side); if (!a || !b) continue; if (side === 'R' && !PARTS[g.cut].lr && !PARTS[g.by].lr) continue; if (side === 'R' && PARTS[g.cut].lr && a === get(g.cut, 'L')) continue;
      // Only what comes near the plate matters, and a clearance cut needs no fine detail. That keeps big shoulder plates quick.
      const mineA = seen(a.thin, g.cut, side), x = mineA.boundingBox(), near = t(t(M.cube([x.max[0] - x.min[0] + 8, x.max[1] - x.min[1] + 8, x.max[2] - x.min[2] + 8])).translate([x.min[0] - 4, x.min[1] - 4, x.min[2] - 4])), tool = seen(g.fill ? block(b) : light(b), g.by, side);
      const T = both.map((Q) => t(t(tool.transform(mat4(times(inv(Q[boneOf(g.cut)]), Q[boneOf(g.by)])))).intersect(near)));
      if (!T.some((m) => { if (m.isEmpty()) return false; const h = t(mineA.intersect(m)); return !h.isEmpty() && h.volume() > 60; })) { sweep(); continue; }
      for (const reach of [1, 0.65, 0.35]) { const l = T.slice(0, Math.max(1, Math.round(T.length * reach))).filter((m) => !m.isEmpty()); if (!l.length) break; a.cuts.push(home(swollen(t(t(M.union(l)).simplify(0.5)), 1.2), g.cut, side)); if (flush(g.keep, T)) break; }
      sweep();
    }
  }
  say('Cutting the detailed pieces');
  for (const p of all.values()) {
    if (!p.tool) continue; const full = whole(p.id, p.side); if (!full) continue; t(full); const n = loose(t(full.subtract(p.tool))); if (n) { const g = t(n.simplify(0.02)).getMesh(), pos = new Float32Array((g.vertProperties.length / g.numProp) * 3); for (let i = 0; i < pos.length / 3; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = g.vertProperties[i * g.numProp + k]; out.push({ id: p.id, side: p.side, pos, idx: g.triVerts.slice(), lost: Math.max(0, 1 - n.volume() / full.volume()) }); }
    p.tool = null; sweep();
  }
  for (const m of bin) m.delete(); return out;
}

/** What has to pass through a closed piece before it sits, mm around. */
function passes(rig: Rig, id: PartId): { need: number; what: string } | null {
  const m = rig.body.m, H = m.height, foot = (m.foot - 12) * 1.26;
  switch (id) {
    case 'helm': return { need: m.head * 1.06 + 12, what: 'head' };
    case 'gorget': return { need: m.head * 1.04, what: 'head' };
    case 'upperarm': return { need: Math.max(m.forearmG, H * 0.118) + 14, what: 'elbow' };
    case 'forearm': return { need: H * 0.122 + 12, what: 'hand' };
    case 'thigh': return { need: Math.max(foot, m.kneeG, m.calf) + 14, what: 'foot and knee' };
    case 'shin': return { need: Math.max(foot, m.calf * 0.96) + 10, what: 'foot' };
    case 'belt': return { need: m.hip + 20, what: 'hips' };
    case 'abdomen': return { need: Math.max(m.hip, m.chest) + 20, what: 'hips or shoulders' };
    default: return null;
  }
}
export interface Pad { where: string; mm: number }
export interface Sight { /** Degrees you see to each side, and up and down, with both eyes. */ wide: number; up: number; down: number; /** Share of straight ahead that is open. */ ahead: number; /** Share of directions around mouth and nose that let air through. */ air: number }
export interface PieceCheck { id: PartId; side: Slot; /** Into how many loose parts it falls apart. */ parts: number; /** Solid volume in mm3. */ volume: number; /** Wall thickness, typical and at the thinnest twentieth. */ wall: number; thin: number; /** Gap to your skin. */ gap: number; tight: number; on: { how: 'slides' | 'side' | 'halves' | 'straps'; need: number; have: number; what: string }; pads: Pad[]; sight?: Sight }

/** Measures finished pieces by shooting rays through them. */
export function inspect(mf: MF, body: Body, r: Recipe, id: PartId, side: Slot): PieceCheck | null {
  const rig = rigFor(body), c = cfg(r, id); let m: Manifold; try { m = toManifold(mf, buildPart(rig, r, id, 5, side === 'R' && !!c.fileR)).m; } catch { return null; }
  if (m.isEmpty()) { m.delete(); return null; } const g = m.getMesh(), np = g.numProp, nt = g.triVerts.length / 3, at = (i: number): V3 => { const o = g.triVerts[i] * np; return [g.vertProperties[o], g.vertProperties[o + 1], g.vertProperties[o + 2]]; }, walls: number[] = [], pc = (l: number[], q: number) => { if (!l.length) return NaN; l.sort((a, b) => a - b); return l[Math.min(l.length - 1, Math.floor(q * l.length))]; };
  // Walls: from random spots, weighted by area, straight in until the other side.
  let sum = 0; const area = new Float64Array(nt); for (let i = 0; i < nt; i++) { const [a, b, d] = [at(i * 3), at(i * 3 + 1), at(i * 3 + 2)]; sum += len(cross(sub(b, a), sub(d, a))); area[i] = sum; }
  for (let k = 0; k < 900; k++) { const x = ((k * 0.61803398875) % 1) * sum; let lo = 0, hi = nt - 1; while (lo < hi) { const q = (lo + hi) >> 1; if (area[q] < x) lo = q + 1; else hi = q; } const [a, b, d] = [at(lo * 3), at(lo * 3 + 1), at(lo * 3 + 2)], n = norm(cross(sub(b, a), sub(d, a))), p = mul(add(add(a, b), d), 1 / 3), h = m.rayCast(sub(p, mul(n, 0.02)) as V3, sub(p, mul(n, 40)) as V3); if (h.length) { const q = h[0].position, w = len(sub(p, q as unknown as V3)); if (w > 0.05) walls.push(w); } }
  // Gaps: from the middle of the limb outward until the plate.
  const tube = TUBE[id], bx = m.boundingBox(), seg = id === 'helm' ? rig.seg.head : tube ? rig.seg[tube] : null, NA = 40, gaps: number[] = [], dirs = new Map<string, number[]>(), rings: { have: number; open: number }[] = [];
  if (seg) for (let i = 1; i < 14; i++) {
    const y = bx.min[1] + ((bx.max[1] - bx.min[1]) * i) / 14, C = seg.at(y), pts: ([number, number] | null)[] = []; if (id === 'helm' && y > rig.headH * 0.8) continue;
    for (let a = 0; a < NA; a++) { const th = (a / NA) * Math.PI * 2, u: V3 = [Math.sin(th), 0, Math.cos(th)], o: V3 = [C.cx, y, C.cz], h = m.rayCast(o as V3, add(o, mul(u, 420)) as V3); if (!h.length) { pts.push(null); continue; } const e = h[0].distance <= 1.0001 ? h[0].distance * 420 : h[0].distance, p = h[0].position as unknown as V3, d = Math.hypot(p[0] - o[0], p[2] - o[2]); void e; pts.push([p[0], p[2]]); if (y > seg.y0 + (id === 'helm' ? rig.headH * 0.12 : 0) && y < seg.y1) { const k = seg.point(y, th), gp = d - Math.hypot(k[0] - C.cx, k[2] - C.cz); if (gp > -25 && gp < 160) { gaps.push(gp); const w = Math.abs(u[2]) > 0.7 ? (u[2] > 0 ? 'front' : 'back') : u[0] > 0 ? 'outside' : 'inside', key = `${i > 9 ? 'top' : i < 5 ? 'bottom' : 'middle'} ${w}`, l = dirs.get(key); if (l) l.push(gp); else dirs.set(key, [gp]); } } }
    let run = 0, worst = 0; for (let k = 0; k < NA * 2; k++) { run = pts[k % NA] ? 0 : run + 1; worst = Math.max(worst, Math.min(run, NA)); } const P = pts.filter((q): q is [number, number] => !!q); if (P.length < 8) continue; rings.push({ have: girth(P), open: (worst / NA) * 360 });
  }
  const need = passes(rig, id), cut = (side === 'R' && c.fileR ? c.fileR : c.file)?.from?.halves; let on: PieceCheck['on'] = { how: 'straps', need: 0, have: 0, what: '' };
  if (need && rings.length) { const shut = rings.filter((q) => q.open < 75), have = Math.min(...(shut.length ? shut : rings).map((q) => q.have)); on = { how: cut ? 'halves' : !shut.length || shut.length < rings.length * 0.12 ? 'side' : have >= need.need ? 'slides' : 'halves', need: Math.round(need.need), have: Math.round(have), what: need.what }; }
  const foam = [5, 10, 15, 20, 25], pads: Pad[] = [...dirs].map(([where, l]) => ({ where, gap: pc(l, 0.3) })).filter((q) => q.gap >= 6).map((q) => ({ where: q.where, mm: foam.reduce((a, f) => (f <= q.gap + 1 ? f : a), 5) }));
  const bits = m.decompose(), sizes = bits.map((q) => q.volume()), parts = sizes.filter((v) => v > m.volume() * 0.03).length; for (const q of bits) q.delete();
  const out: PieceCheck = { id, side, parts, volume: m.volume(), wall: pc(walls, 0.5), thin: pc(walls, 0.05), gap: pc(gaps, 0.5), tight: pc(gaps, 0.04), on, pads, ...(id === 'helm' ? { sight: look(m, rig) } : {}) }; m.delete(); return out;
}
/** Tight string around a ring of points. */
function girth(P: [number, number][]): number {
  const s = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (l: typeof s) => { const h: typeof s = []; for (const p of l) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(p); } h.pop(); return h; }, H = [...half(s), ...half(s.reverse())];
  return H.reduce((a, p, i) => { const q = H[(i + 1) % H.length]; return a + Math.hypot(p[0] - q[0], p[1] - q[1]); }, 0);
}
/** What the wearer sees and breathes through. */
export function look(m: Manifold, rig: Rig): Sight {
  const H = rig.headH, k = H / 230, y = H * 0.471, face = rig.seg.head.point(y, 0)[2], eyes: V3[] = [[-32 * k, y, face - 14 * k], [32 * k, y, face - 14 * k]], free = (o: V3, yaw: number, pitch: number) => { const a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180, u: V3 = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)]; return m.rayCast(o as V3, add(o, mul(u, 330)) as V3).length === 0; }, sees = (yaw: number, pitch: number) => eyes.some((e, i) => (i ? yaw > -50 : yaw < 50) && free(e, yaw, pitch));
  const span = (f: (d: number) => boolean, to: number) => { let last = 0, miss = 0; for (let d = 0; d <= to; d += 4) { if (f(d)) { last = d; miss = 0; } else if (++miss > 2) break; } return last; }; let hit = 0, all = 0; for (let a = -20; a <= 20; a += 5) for (let b = -20; b <= 10; b += 5) { all++; if (sees(a, b)) hit++; }
  const mouth: V3 = [0, H * 0.2, rig.seg.head.point(H * 0.2, 0)[2] + 4]; let air = 0, n = 0; for (let a = -80; a <= 80; a += 8) for (let b = -60; b <= 40; b += 8) { n++; if (free(mouth, a, b)) air++; }
  return { wide: Math.round((span((d) => sees(d, 0) || sees(d, -4), 90) + span((d) => sees(-d, 0) || sees(-d, -4), 90)) / 2), up: span((d) => sees(0, d) || sees(8, d) || sees(-8, d), 60), down: span((d) => sees(0, -d) || sees(8, -d) || sees(-8, -d), 70), ahead: hit / all, air: air / n };
}

/** A printed bridge inside a plate that webbing threads through. */
export interface Mount { p: V3; /** Along the strap. */ t: V3; /** Towards the body. */ n: V3; width: 25 | 40; tag: string; to: string }
/** The middle of the limb behind a piece, in the frame of that piece. */
export function coreOf(rig: Rig, id: PartId, right = false): (p: V3) => V3 {
  const tube = TUBE[id], near = (NEAR[id] ?? [])[0]; if (tube) { const s = id === 'helm' ? rig.seg.head : rig.seg[tube]; return (p) => { const y = Math.min(s.y1 - (id === 'helm' ? rig.headH * 0.45 : 0), Math.max(s.y0, p[1])), c = s.at(y); return [right ? -c.cx : c.cx, y, c.cz]; }; }
  if (!near) return () => [0, 0, 0]; const S = solvePose(rig, MOVES[0].pose(MOVES[0].from)), s = rig.seg[near[0]], T = times(inv(S[boneOf(id)]), S[near[1]]), B = inv(T); return (p) => { const l = app(B, right ? [-p[0], p[1], p[2]] : p), y = Math.min(s.y1, Math.max(s.y0, l[1])), c = s.at(y), o = app(T, [c.cx, y, c.cz]); return right ? [-o[0], o[1], o[2]] : o; };
}
/** Where straps hold a brought-along piece, each with a few places nearby to try. */
export function planMounts(m: Manifold, rig: Rig, id: PartId, halves: boolean): Mount[][] {
  const tube = TUBE[id], bx = m.boundingBox(), h = bx.max[1] - bx.min[1], out: Mount[][] = [], S = solvePose(rig, MOVES[0].pose(MOVES[0].from));
  const near = (NEAR[id] ?? [])[0], axis = (f: number): V3 => { const y = bx.min[1] + h * f; if (tube) { const c = rig.seg[tube].at(y); return [c.cx, y, c.cz]; } const s = rig.seg[near[0]], T = times(inv(S[boneOf(id)]), S[near[1]]), l = app(inv(T), [(bx.min[0] + bx.max[0]) / 2, y, (bx.min[2] + bx.max[2]) / 2]), c = s.at(l[1]); return app(T, [c.cx, Math.min(s.y1, Math.max(s.y0, l[1])), c.cz]); };
  const mid: V3 = [(bx.min[0] + bx.max[0]) / 2, (bx.min[1] + bx.max[1]) / 2, (bx.min[2] + bx.max[2]) / 2], face = tube ? 0 : (() => { const a = axis(0.5); return Math.atan2(mid[0] - a[0], mid[2] - a[2]); })();
  /** `deg` runs around the limb from the middle of the plate, `f` from its lower to its upper edge. */
  const spot = (deg: number, f: number, along: 'round' | 'up', width: 25 | 40, tag: string, to: string) => { const tries: Mount[] = []; for (const [dd, df] of [[0, 0], [0, -0.06], [0, 0.06], [-8, 0], [8, 0], [-8, -0.08], [8, 0.08], [0, -0.14], [0, 0.14], [-16, 0], [16, 0], [-24, -0.05], [24, 0.05]]) { const a = axis(Math.min(0.96, Math.max(0.04, f + df))), th = face + ((deg + dd) * Math.PI) / 180, u: V3 = [Math.sin(th), 0, Math.cos(th)], hit = m.rayCast(a as V3, add(a, mul(u, 400)) as V3); if (hit.length < 2) continue; const p = hit[0].position as unknown as V3, q = hit[1].position as unknown as V3; if (len(sub(q, p)) < 3.2) continue; let n = norm(hit[0].normal as unknown as V3); if (dot(n, u) > 0) n = mul(n, -1) as V3; if (dot(n, u) > -0.45) n = mul(u, -1) as V3; const up: V3 = [0, 1, 0], side = norm(cross(up, n)), t0 = along === 'round' ? side : norm(cross(n, side)); tries.push({ p, t: norm(sub(t0, mul(n, dot(t0, n)))), n, width, tag, to }); } if (tries.length) out.push(tries); };
  switch (id) {
    case 'chest': case 'back': { const o = id === 'chest' ? 'Back plate' : 'Chest plate', z = id === 'back' ? 180 : 0; spot(z - 26, 0.88, 'up', 40, 'A', `${o}, over the shoulder`); spot(z + 26, 0.88, 'up', 40, 'B', `${o}, over the shoulder`); spot(z - 66, 0.28, 'round', 40, 'C', `${o}, at the ribs`); spot(z + 66, 0.28, 'round', 40, 'D', `${o}, at the ribs`); break; }
    case 'gorget': spot(150, 0.5, 'round', 25, 'A', 'its other end, behind the neck'); spot(-150, 0.5, 'round', 25, 'B', 'its other end, behind the neck'); break;
    case 'abdomen': spot(-24, 0.82, 'up', 25, 'A', 'Chest plate, elastic'); spot(24, 0.82, 'up', 25, 'B', 'Chest plate, elastic'); spot(-70, 0.4, 'round', 40, 'C', 'its other side, behind your back'); spot(70, 0.4, 'round', 40, 'D', 'its other side, behind your back'); break;
    case 'belt': for (const [i, d] of [-40, 40, -140, 140].entries()) spot(d, 0.6, 'round', 40, 'ABCD'[i], 'the webbing belt that runs all round'); break;
    case 'pauldron': spot(0, 0.86, 'up', 25, 'A', 'Chest shoulder strap'); spot(-52, 0.34, 'round', 25, 'B', 'elastic around the arm'); spot(52, 0.34, 'round', 25, 'C', 'elastic around the arm'); break;
    case 'upperarm': spot(90, 0.86, 'up', 25, 'A', 'Shoulder piece'); if (halves) { spot(80, 0.35, 'round', 25, 'B', 'the other half'); spot(-80, 0.35, 'round', 25, 'C', 'the other half'); } else { spot(35, 0.35, 'round', 25, 'B', 'elastic around the arm'); spot(145, 0.35, 'round', 25, 'C', 'elastic around the arm'); } break;
    case 'forearm': case 'shin': for (const [i, f] of [0.78, 0.24].entries()) { spot(52, f, 'round', 25, 'AC'[i], halves ? 'the back half' : 'its other edge'); spot(-52, f, 'round', 25, 'BD'[i], halves ? 'the back half' : 'its other edge'); if (halves) { spot(128, f, 'round', 25, 'EG'[i], 'the front half'); spot(-128, f, 'round', 25, 'FH'[i], 'the front half'); } } break;
    case 'thigh': spot(78, 0.86, 'up', 25, 'A', 'the webbing belt, carries the weight'); spot(48, 0.32, 'round', 25, 'B', halves ? 'the back half' : 'behind the leg'); spot(-48, 0.32, 'round', 25, 'C', halves ? 'the back half' : 'behind the leg'); if (halves) { spot(130, 0.32, 'round', 25, 'D', 'the front half'); spot(-130, 0.32, 'round', 25, 'E', 'the front half'); } break;
    case 'tasset': spot(-18, 0.86, 'up', 25, 'A', 'the webbing belt'); spot(18, 0.86, 'up', 25, 'B', 'the webbing belt'); break;
    case 'knee': case 'elbow': spot(-44, 0.55, 'round', id === 'knee' ? 40 : 25, 'A', 'wide elastic behind the joint'); spot(44, 0.55, 'round', id === 'knee' ? 40 : 25, 'B', 'wide elastic behind the joint'); break;
    default: break;
  }
  return out;
}
/** The bridge itself: two feet sunk into the wall and a bar the webbing slides under. */
export function bridge(mf: MF, q: Mount): Manifold {
  const M = mf.Manifold, w = q.width + 2, b = cross(q.n, q.t), mk = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => { const a = M.cube([x1 - x0, y1 - y0, z1 - z0]), c = a.translate([x0, y0, z0]); a.delete(); return c; };
  // x along the strap, y across it, z towards the body
  const l = [mk(-6, 6, -w / 2 - 4, -w / 2, -2.6, 6.2), mk(-6, 6, w / 2, w / 2 + 4, -2.6, 6.2), mk(-6, 6, -w / 2 - 4, w / 2 + 4, 3.6, 6.2)], u = M.union(l), o = u.transform(mat4([...q.t, 0, ...b, 0, ...q.n, 0, ...q.p, 1] as unknown as never)); for (const m of [...l, u]) m.delete(); return o;
}
