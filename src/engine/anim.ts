import { type Foot, type Limb, makePose, planted, type Pose, POSES, type Rig, solvePose } from './body';
import { applyDir, clamp, lerp, rigidInv } from './vec';

/**
 * Moves are plain functions of time, choreographed for people in armour: strong shapes, clear holds and
 * planted feet. Nothing here is taken from a game or a recording.
 */
export type FxKind = 'slam' | 'burst' | 'charge' | 'step' | 'spark';
export interface Clip {
  id: string; name: string; about: string; len: number; loop: boolean;
  pose: (t: number, k: number) => Pose;
  fx?: { t: number; kind: FxKind }[];
  /** Where the camera should look: 1 = whole body, more = closer. */
  zoom?: number;
}

type Ease = 'io' | 'snap' | 'in' | 'out' | 'lin' | 'hold';
const E: Record<Ease, (x: number) => number> = {
  io: (x) => x * x * (3 - 2 * x), lin: (x) => x, in: (x) => x * x * x, out: (x) => 1 - (1 - x) ** 3, hold: () => 0,
  snap: (x) => { const c = 2.1, y = x - 1; return 1 + (c + 1) * y ** 3 + c * y * y; }, // goes a little too far, then settles
};
type Key = [number, number, Ease?];
/** Value of a keyed channel. The ease belongs to the key it arrives at. */
export function key(t: number, k: Key[]): number {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (t <= k[i][0]) { const [a, v] = k[i - 1], [b, w, e = 'io'] = k[i]; return lerp(v, w, E[e]((t - a) / (b - a))); }
  return k[k.length - 1][1];
}
const TAU = Math.PI * 2, sin = (x: number) => Math.sin(x * TAU), cos = (x: number) => Math.cos(x * TAU);
/** Bounce with a hard bottom, like landing on a beat. */
const hit = (x: number) => 1 - Math.abs(Math.sin(x * Math.PI));
/** 0 to 1 to 0 across a window, with a snappy start. */
const pop = (t: number, a: number, up: number, stay: number, down: number) => key(t, [[a, 0], [a + up, 1, 'snap'], [a + up + stay, 1], [a + up + stay + down, 0]]);
/** Holds each value of a list for one beat and snaps to the next. */
const steps = (t: number, beat: number, v: number[], move = 0.38) => { const n = v.length, i = Math.floor(t / beat), a = v[(((i - 1) % n) + n) % n], b = v[((i % n) + n) % n], x = clamp((t / beat - i) / move, 0, 1); return lerp(a, b, E.snap(x)); };

const feet = (k: number, w: number, L: Partial<Foot> = {}, R: Partial<Foot> = {}) => ({ L: { x: w * k, y: 0, z: 40 * k, yaw: 14, heel: 0, ...L }, R: { x: -w * k, y: 0, z: 40 * k, yaw: -14, heel: 0, ...R } });
const mir = (p: Pose): Pose => ({ ...p, L: p.R, R: p.L, yaw: -p.yaw, tilt: -p.tilt, side: -p.side, turn: -p.turn, x: -p.x, spin: -p.spin, roll: -p.roll, feet: p.feet && { L: { ...p.feet.R, x: -p.feet.R.x, yaw: -p.feet.R.yaw }, R: { ...p.feet.L, x: -p.feet.L.x, yaw: -p.feet.L.yaw } } });
const arm = (l: Partial<Limb>) => l;

export const CLIPS: Clip[] = [
  {
    id: 'idle', name: 'Breathe', about: 'Stands and breathes', len: 6, loop: true,
    pose: (t, k) => {
      const b = sin(t / 3), s = sin(t / 6), a = arm({ raise: 21 + b * 1.4, elbow: 19 + b * 2, twist: 6, shrug: b * 3.5, grip: 0.42, fwd: 2 });
      return makePose({ ...a, fwd: 2 + s * 2 }, { ...a, fwd: 2 - s * 2 }, { bend: -1.5 + b * 1.2, x: s * 13 * k, roll: s * 1.3, side: -s * 1.8, yaw: 9 * sin(t / 6 + 0.12), nod: -2 + b, y: -9 * k - Math.abs(s) * 4 * k, turn: s * 2.5, feet: feet(k, 128) });
    },
  },
  {
    id: 'drop', name: 'Drop in', about: 'Falls from the sky and gets up', len: 3.4, loop: false, zoom: 0.9, fx: [{ t: 0.42, kind: 'slam' }, { t: 1.72, kind: 'spark' }],
    pose: (t, k) => {
      const air = t < 0.42, fall = air ? 2900 * (1 - (t / 0.42) ** 2) : 0;
      const c = key(t, [[0, 0.18], [0.36, 0.3], [0.46, 1.08, 'out'], [0.62, 1, 'io'], [1.15, 1], [1.72, -0.06, 'io'], [1.95, 0, 'io']]), up = 1 - clamp(c, 0, 1), rise = key(t, [[1.15, 0], [1.8, 1, 'snap']]);
      const f = feet(k, lerp(210, 135, rise), { z: lerp(170, 40, rise) * k, y: fall, heel: air ? 38 : 0, yaw: 20 }, { z: lerp(-210, 40, rise) * k, y: fall, heel: air ? 48 : lerp(54, 0, rise), yaw: lerp(-26, -14, rise) });
      return makePose(
        { raise: key(t, [[0, 120], [0.42, 96], [0.56, 74, 'out'], [1.15, 70], [1.72, 26, 'snap']]), fwd: key(t, [[0, -20], [0.5, -58, 'out'], [1.15, -52], [1.72, 0]]), elbow: key(t, [[0, 40], [0.5, 22], [1.15, 26], [1.72, 26]]), twist: 8, grip: 0.7 },
        { raise: key(t, [[0, 118], [0.4, 60], [0.5, 12, 'out'], [1.15, 14], [1.72, 30, 'snap']]), fwd: key(t, [[0, 30], [0.5, 62, 'out'], [1.15, 60], [1.72, 0]]), elbow: key(t, [[0, 60], [0.5, 30, 'out'], [1.15, 34], [1.72, 26]]), twist: 0, grip: 1 },
        { y: fall - 418 * clamp(c, -0.1, 1.1) * k, lean: 20 * c, bend: key(t, [[0, -14], [0.5, 40, 'out'], [1.15, 36], [1.72, -5, 'snap'], [2.1, -1]]), nod: key(t, [[0, 6], [0.5, 16, 'out'], [0.95, 12], [1.2, -46, 'snap'], [1.72, -6], [2.1, -2]]), turn: 14 * c, z: -20 * c * k, yaw: key(t, [[1.9, 0], [2.3, 20, 'snap'], [3.4, 14]]), side: up * 0, feet: f });
    },
  },
  {
    id: 'pump', name: 'Crowd pump', about: 'Fist in the air, on the beat', len: 4, loop: true, fx: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map((t) => ({ t: t - 0.02, kind: 'step' as const })),
    pose: (t, k) => {
      const one = (u: number) => {
        const b = hit(u * 2), up = pop(u, 0, 0.16, 1.7, 0.14);
        return makePose(
          { raise: lerp(26, 60, up), elbow: lerp(30, 98, up), twist: lerp(0, -62, up), fwd: -4 - 6 * up, grip: 1, shrug: 6 * b },
          { raise: lerp(26, 152, up) + 9 * (1 - b), elbow: lerp(30, 30 + 50 * b, up), twist: 46 * up, fwd: 14 * up, grip: 1, shrug: 18 * (1 - b) * up },
          { y: (-34 - 62 * b) * k, x: -26 * up * k, roll: -3 * up, side: 8 * up, turn: 12 * up, yaw: -6 * up, nod: -16 + 24 * b, bend: 4 * b, feet: feet(k, 175, { heel: 18 * (1 - b) }, {}) });
      };
      return t < 2 ? one(t) : mir(one(t - 2));
    },
  },
  {
    id: 'clockwork', name: 'Clockwork', about: 'Stiff, sharp and a little rusty', len: 8, loop: true,
    pose: (t, k) => {
      const b = 0.5, L = (v: number[]) => steps(t, b, v), tick = Math.exp(-((t / b) % 1) * 9) * sin(((t / b) % 1) * 3.4) * 2.2;
      return makePose(
        { raise: L([88, 88, 88, 88, 30, 30, 88, 30, 88, 30, 60, 60, 88, 88, 30, 30]) + tick, elbow: L([90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 20, 90, 90, 90, 40]), twist: L([90, 90, -90, -90, 0, 0, 90, 0, 90, 0, -40, -40, -90, 90, 0, 0]), grip: L([0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0]) },
        { raise: L([88, 88, 88, 88, 30, 30, 30, 88, 30, 88, 60, 60, 88, 88, 30, 30]) - tick, elbow: L([90, 90, 90, 90, 90, 20, 90, 90, 90, 90, 20, 90, 90, 90, 90, 40]), twist: L([-90, 90, 90, -90, 0, 0, 0, 90, 0, 90, -40, -40, 90, -90, 0, 0]), grip: L([0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0]) },
        { turn: L([0, 0, 0, 0, 24, -24, 14, -14, 14, -14, 0, 0, 20, -20, 0, 0]), yaw: L([0, 34, -34, 0, 0, 0, 0, 0, 30, -30, 0, 0, -20, 20, 0, 0]) + tick, tilt: L([0, 0, 0, 14, 0, 0, 0, 0, 0, 0, 14, -14, 0, 0, 0, 0]), bend: L([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 38, 0]), nod: L([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 22, -6]), y: (-26 + L([0, -30, 0, -30, 0, 0, -36, -36, 0, 0, 0, 0, -44, 0, -20, 0])) * k, x: L([0, 0, 0, 0, 22, -22, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) * k, feet: feet(k, 150) });
    },
  },
  {
    id: 'stomp', name: 'Rivet stomp', about: 'Heavy boots, hammer arms', len: 2.4, loop: true, zoom: 0.95, fx: [{ t: 0.6, kind: 'slam' }, { t: 1.8, kind: 'slam' }],
    pose: (t, k) => {
      const one = (u: number) => { // lift for half a second, slam, stay heavy
        const lift = key(u, [[0, 0], [0.42, 1, 'out'], [0.6, 0, 'in'], [1.2, 0]]), sq = key(u, [[0, 0.55], [0.42, 0, 'io'], [0.6, 0.4, 'in'], [0.72, 1.05, 'out'], [0.92, 0.8], [1.2, 0.55]]), up = key(u, [[0, 0], [0.42, 1, 'out'], [0.62, -0.25, 'in'], [0.85, 0, 'io'], [1.2, 0]]);
        return makePose(
          { raise: lerp(34, 86, clamp(up, -0.3, 1)), fwd: lerp(22, 28, up), elbow: lerp(76, 104, clamp(up, 0, 1)), twist: lerp(-24, 74, clamp(up, 0, 1)), grip: 1, shrug: 16 * clamp(up, 0, 1) },
          { raise: 34, fwd: lerp(24, -30, clamp(up, 0, 1)), elbow: 78, twist: -20, grip: 1 },
          { y: (-30 - 86 * sq) * k, x: -58 * lift * k, roll: -5 * lift, side: 9 * lift, bend: 6 + 18 * sq, turn: lerp(-12, 14, clamp(up, 0, 1)), nod: -4 + 8 * sq, feet: feet(k, 215, { y: 235 * lift * k, z: (40 + 60 * lift) * k, heel: 24 * lift, yaw: 24 }, { yaw: -24 }) });
      };
      return t < 1.2 ? one(t) : mir(one(t - 1.2));
    },
  },
  {
    id: 'glide', name: 'Workbench glide', about: 'Slides sideways, claps, slides back', len: 4, loop: true,
    pose: (t, k) => {
      const one = (u: number) => { // three swivel steps to the left, then a clap overhead
        const g = key(u, [[0, 0], [1.4, 1, 'lin'], [2, 1]]), sw = Math.sin(g * Math.PI * 3), clap = pop(u, 1.42, 0.14, 0.12, 0.22), b = hit(u * 2), X = lerp(-150, 150, g) * k;
        return makePose(
          { raise: lerp(64 + 26 * sw, 158, clap), elbow: lerp(46 - 20 * sw, 26, clap), twist: lerp(30 * sw, 40, clap), fwd: lerp(8, 20, clap), grip: 0.12, wrist: 16 * sw },
          { raise: lerp(64 - 26 * sw, 158, clap), elbow: lerp(46 + 20 * sw, 26, clap), twist: lerp(-30 * sw, 40, clap), fwd: lerp(8, 20, clap), grip: 0.12, wrist: -16 * sw },
          { x: X, y: (-44 - 34 * b) * k, roll: 4 * sw, side: -10 * sw, turn: -16 * sw, yaw: lerp(18, 0, clap), nod: -4 + 8 * b - 10 * clap, feet: { L: { x: X + (125 + 22 * sw) * k, y: 0, z: 40 * k, yaw: 14 + 30 * sw, heel: 15 * Math.max(0, sw) }, R: { x: X - (125 - 22 * sw) * k, y: 0, z: 40 * k, yaw: -14 + 30 * sw, heel: 15 * Math.max(0, -sw) } } });
      };
      return t < 2 ? one(t) : mir(one(t - 2));
    },
  },
  {
    id: 'ripple', name: 'Weld ripple', about: 'A wave from one hand to the other', len: 4, loop: true,
    pose: (t, k) => {
      const p = t / 2, w = (d: number) => sin(p - d), b = hit(t * 2);
      return makePose(
        { raise: 84 + 20 * w(0.28), elbow: 22 + 26 * w(0.14), twist: 74, wrist: 34 * w(0), shrug: 16 * w(0.36), grip: 0.1 },
        { raise: 84 + 20 * w(0.68), elbow: 22 + 26 * w(0.82), twist: 74, wrist: 34 * w(0.96), shrug: 16 * w(0.6), grip: 0.1 },
        { side: 9 * w(0.48), x: 34 * w(0.5) * k, roll: -4 * w(0.5), turn: 8 * cos(p - 0.48), yaw: 26 * cos(p - 0.05), tilt: -8 * w(0.48), nod: -3 + 4 * b, y: (-44 - 26 * b) * k, feet: feet(k, 165, { heel: 16 * Math.max(0, w(0.5)) }, { heel: 16 * Math.max(0, -w(0.5)) }) });
    },
  },
  {
    id: 'fitcheck', name: 'Fit check', about: 'Left arm, right arm, all the way round', len: 6.4, loop: true, fx: [{ t: 0.5, kind: 'spark' }, { t: 1.6, kind: 'spark' }, { t: 4.4, kind: 'spark' }],
    pose: (t, k) => {
      const a = pop(t, 0.3, 0.24, 0.6, 0.24), c = pop(t, 1.4, 0.24, 0.6, 0.24), sp = key(t, [[2.5, 0], [4.3, 360, 'io'], [6.4, 360]]), hips = pop(t, 4.25, 0.26, 1.5, 0.36), out = pop(t, 2.45, 0.3, 1.45, 0.24), b = sin(t / 3.2) * 0.5, turnK = clamp((sp % 360) / 360, 0, 1) * (t < 4.3 ? 1 : 0);
      const L: Partial<Limb> = { raise: 24 + 66 * a + 44 * out + 22 * hips, elbow: 24 + 92 * a + 14 * out + 74 * hips, twist: 6 + 80 * a - 58 * hips, fwd: -8 * hips, grip: 0.35 + 0.65 * Math.max(a, hips) }, Rr: Partial<Limb> = { raise: 24 + 66 * c + 44 * out + 22 * hips, elbow: 24 + 92 * c + 14 * out + 74 * hips, twist: 6 + 80 * c - 58 * hips, fwd: -8 * hips, grip: 0.35 + 0.65 * Math.max(c, hips) };
      const step = turnK > 0 && turnK < 1, ph = turnK * 4, rot = (x: number, z: number, deg: number) => { const r = (deg * Math.PI) / 180; return [x * Math.cos(r) + z * Math.sin(r), -x * Math.sin(r) + z * Math.cos(r)]; };
      const foot = (sgn: 1 | -1, o: number): Foot => { const q = ph + o, i = Math.floor(q), f = q - i, go = step ? E.io(clamp((f - 0.5) * 2, 0, 1)) : 0, at = step ? clamp(((i - o + go) / 4) * 360 + (o ? 45 : 0), 0, 360) : 0, [x, z] = rot(sgn * 118 * k, 36 * k, at); return { x, y: step ? 58 * Math.sin(Math.PI * go) * k : 0, z, yaw: at + sgn * 14, heel: step ? 16 * Math.sin(Math.PI * go) : 0 }; };
      return makePose(L, Rr, { spin: sp >= 360 ? 0 : sp, side: 7 * c - 7 * a, x: (12 * a - 12 * c) * k, roll: 3 * a - 3 * c, yaw: 34 * a - 34 * c + 10 * hips, nod: 5 * (a + c) - 7 * hips, turn: 10 * a - 10 * c, bend: -4 * hips + b, y: (-14 - 10 * out) * k, feet: { L: foot(1, 0), R: foot(-1, 0.5) } });
    },
  },
  {
    id: 'charge', name: 'Overload', about: 'Shakes, glows and lets go', len: 4, loop: false, fx: [{ t: 0.4, kind: 'charge' }, { t: 2.3, kind: 'burst' }],
    pose: (t, k) => {
      const c = key(t, [[0, 0], [0.4, 1, 'out'], [2.12, 1.22], [2.3, -0.4, 'in'], [2.5, -0.55, 'out'], [3.2, -0.4], [4, 0]]), amp = t > 0.4 && t < 2.3 ? ((t - 0.4) / 1.9) ** 2 : 0, sh = (f: number) => sin(t * f) * amp, o = clamp(-c / 0.5, 0, 1), i = clamp(c, 0, 1.3);
      const a = (s: number): Partial<Limb> => ({ raise: 22 + 26 * i + 64 * o, elbow: 20 + 92 * i + 2 * o + 4 * sh(13), twist: 4 - 14 * i + 40 * o, fwd: -4 - 22 * o + 10 * i, shrug: 24 * i + 6 * sh(17 + s), grip: 0.4 + 0.6 * i - 0.4 * o });
      return makePose(a(0), a(1), { y: (-14 - 125 * i + 6 * o) * k, bend: 26 * i - 20 * o, nod: 20 * i - 30 * o, lean: 5 * i, x: 7 * sh(15) * k, turn: 4 * sh(11), tilt: 3 * sh(12), feet: feet(k, 205, { yaw: 22 }, { yaw: -22 }) });
    },
  },
  {
    id: 'salute', name: 'Crisp salute', about: 'For photos with fans', len: 3.2, loop: false, fx: [{ t: 0.62, kind: 'spark' }],
    pose: (t, k) => {
      const s = key(t, [[0, 0], [0.36, -0.12], [0.62, 1, 'snap'], [2.1, 1], [2.45, 0]]), at = key(t, [[0, 0], [0.4, 1, 'snap'], [2.4, 1], [3, 0]]);
      return makePose({ raise: lerp(21, 9, at), elbow: lerp(18, 5, at), grip: lerp(0.4, 0.9, at), fwd: 0 }, { raise: lerp(19, 74, s), fwd: lerp(0, 32, s), elbow: lerp(14, 143, s), twist: lerp(4, 38, s), grip: lerp(0.4, 0, clamp(s, 0, 1)), wrist: 6 * s }, { bend: -5 * at, nod: -4 * at, y: lerp(-12, 0, at) * k, feet: feet(k, lerp(128, 78, at)) });
    },
  },
  {
    id: 'bow', name: 'Curtain call', about: 'A deep, slow bow', len: 4.2, loop: false,
    pose: (t, k) => {
      const w = key(t, [[0, 0], [0.7, 1, 'out'], [1.1, 1]]), b = key(t, [[0.7, 0], [1.6, 1, 'io'], [2.5, 1], [3.3, 0, 'io']]), e = key(t, [[3.2, 1], [4, 0]]), q = w * e;
      return makePose({ raise: lerp(22, lerp(98, 58, b), q), elbow: lerp(18, 12, q), fwd: lerp(0, -24 * b, q), grip: 0.1 }, { raise: lerp(22, 26, q), fwd: lerp(0, 30, q), elbow: lerp(18, 112, q), twist: lerp(4, -62, q), grip: 0.15 }, { bend: 48 * b, lean: 24 * b, nod: 20 * b - 8 * q * (1 - b), y: (-10 - 56 * b) * k, z: -110 * b * k, turn: 6 * q, feet: feet(k, 105, { z: lerp(40, 175, q) * k, yaw: 10 }, { z: lerp(40, -60, q) * k, yaw: lerp(-14, -46, q) }) });
    },
  },
];
export const clipById = (id: string) => CLIPS.find((c) => c.id === id);
export const scaleOf = (rig: Rig) => rig.body.m.height / 1780;
export const poseAt = (rig: Rig, c: Clip, t: number): Pose => planted(rig, c.pose(c.loop ? ((t % c.len) + c.len) % c.len : clamp(t, 0, c.len), scaleOf(rig)));
export const stillPose = (rig: Rig, id: keyof typeof POSES) => planted(rig, POSES[id]);

export interface Needs { elbow: number; raise: number; knee: number; hip: number; yaw: number }
const needCache = new WeakMap<Rig, Map<string, Needs>>();
/** The biggest bend a move asks of every joint, to compare with what the plates allow. */
export function needs(rig: Rig, c: Clip): Needs {
  let m = needCache.get(rig); if (!m) needCache.set(rig, (m = new Map()));
  const hitC = m.get(c.id); if (hitC) return hitC;
  const n: Needs = { elbow: 0, raise: 0, knee: 0, hip: 0, yaw: 0 };
  for (let i = 0; i <= 60; i++) {
    const p = poseAt(rig, c, (i / 60) * c.len * 0.9999), M = solvePose(rig, p), inv = rigidInv(M.torso);
    for (const s of ['L', 'R'] as const) {
      n.elbow = Math.max(n.elbow, p[s].elbow); n.raise = Math.max(n.raise, p[s].raise);
      const th = applyDir(M['thigh' + s], [0, -1, 0]), sh = applyDir(M['shin' + s], [0, -1, 0]), tl = applyDir(inv, th);
      n.knee = Math.max(n.knee, (Math.acos(clamp(th[0] * sh[0] + th[1] * sh[1] + th[2] * sh[2], -1, 1)) * 180) / Math.PI); n.hip = Math.max(n.hip, (Math.atan2(tl[2], -tl[1]) * 180) / Math.PI);
    }
    n.yaw = Math.max(n.yaw, Math.abs(p.yaw));
  }
  for (const q in n) n[q as keyof Needs] = Math.round(n[q as keyof Needs]);
  m.set(c.id, n); return n;
}
