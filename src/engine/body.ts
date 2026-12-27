import type { Body } from './measures';
import { type M4, type V3, clamp, lerp, mmul, rad, rotX, rotY, rotZ, trans } from './vec';

/**
 * The body is a set of segments. Each one is a stack of rings around a local vertical axis, in the
 * frame of the bone that carries it. x = the body's left, y = up, z = forward, theta 0 = front, 90 = left.
 * Only the left arm and leg exist; the right side is a mirror image.
 */
export type SegId = 'torso' | 'head' | 'helm' | 'arm' | 'fore' | 'hand' | 'thigh' | 'shin' | 'foot';
export type Bone = 'torso' | 'head' | 'clav' | 'arm' | 'elbow' | 'fore' | 'hand' | 'thigh' | 'tasset' | 'knee' | 'shin' | 'foot';
export type Side = 'C' | 'L' | 'R';

interface Ring { y: number; a: number; bf: number; bb: number; n: number; cx: number; cz: number }
const CH = ['a', 'bf', 'bb', 'n', 'cx', 'cz'] as const;

const TAU = Math.PI * 2;

/** Radius of a superellipse with separate front and back depth. */
function se(a: number, b: number, n: number, st: number, ct: number) {
  if (n === 2) return 1 / Math.sqrt((st / a) ** 2 + (ct / b) ** 2);
  return Math.pow(Math.pow(Math.abs(st) / a, n) + Math.pow(Math.abs(ct) / b, n), -1 / n);
}

export function ringPerimeter(a: number, bf: number, bb: number, n: number, N = 96) {
  let p = 0, px = 0, pz = 0;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * TAU, s = Math.sin(t), c = Math.cos(t);
    const r = se(a, c >= 0 ? bf : bb, n, s, c);
    if (i) p += Math.hypot(r * s - px, r * c - pz);
    px = r * s; pz = r * c;
  }
  return p;
}

/** Ring whose tape measurement is `girth`, for a given depth/width ratio. */
export function ringFor(girth: number, ratio: number, front = 0.5, n = 2) {
  const bf = 2 * ratio * front, bb = 2 * ratio * (1 - front);
  const k = girth / ringPerimeter(1, bf, bb, n);
  return { a: k, bf: k * bf, bb: k * bb, n };
}

export class Segment {
  readonly ys: number[];
  private v: number[][];
  private d: number[][];
  constructor(rings: Ring[], readonly map?: number[][]) {
    const r = [...rings].sort((p, q) => p.y - q.y);
    this.ys = r.map((x) => x.y);
    this.v = CH.map((c) => r.map((x) => x[c]));
    this.d = this.v.map((v) => slopes(this.ys, v));
  }
  get y0() { return this.ys[0]; }
  get y1() { return this.ys[this.ys.length - 1]; }
  at(y: number): Omit<Ring, 'y'> {
    const ys = this.ys, n = ys.length;
    const q = clamp(y, ys[0], ys[n - 1]);
    let i = 0;
    while (i < n - 2 && q > ys[i + 1]) i++;
    const h = ys[i + 1] - ys[i], t = (q - ys[i]) / h, t2 = t * t, t3 = t2 * t;
    const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2;
    const f = (c: number) => h0 * this.v[c][i] + h1 * h * this.d[c][i] + h2 * this.v[c][i + 1] + h3 * h * this.d[c][i + 1];
    return { a: f(0), bf: f(1), bb: f(2), n: f(3), cx: f(4), cz: f(5) };
  }
  point(y: number, th: number): V3 {
    const g = this.at(y), s = Math.sin(th), c = Math.cos(th);
    let r = se(g.a, c >= 0 ? g.bf : g.bb, g.n, s, c);
    if (this.map) r *= sampleMap(this.map, (y - this.y0) / (this.y1 - this.y0), th);
    return [g.cx + r * s, y, g.cz + r * c];
  }
  girth(y: number) {
    let p = 0, q = this.point(y, 0);
    for (let i = 1; i <= 72; i++) {
      const w = this.point(y, (i / 72) * TAU);
      p += Math.hypot(w[0] - q[0], w[2] - q[2]);
      q = w;
    }
    return p;
  }
}

export const SCAN_COLS = 24;
function sampleMap(m: number[][], u: number, th: number) {
  const R = m.length, C = m[0].length;
  const y = clamp(u, 0, 1) * (R - 1), i = Math.min(R - 2, Math.floor(y)), fy = y - i;
  const x = ((((th / TAU) % 1) + 1) % 1) * C, j = Math.floor(x) % C, fx = x - Math.floor(x), k = (j + 1) % C;
  return lerp(lerp(m[i][j], m[i][k], fx), lerp(m[i + 1][j], m[i + 1][k], fx), fy);
}

/** Monotone cubic slopes (Fritsch-Carlson), so the skin never overshoots between landmarks. */
function slopes(x: number[], y: number[]) {
  const n = x.length, s: number[] = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) s.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  m[0] = s[0]; m[n - 1] = s[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (s[i - 1] * s[i] <= 0) continue;
    const h0 = x[i] - x[i - 1], h1 = x[i + 1] - x[i], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
    m[i] = (w1 + w2) / (w1 / s[i - 1] + w2 / s[i]);
  }
  return m;
}

export interface Rig {
  body: Body;
  seg: Record<SegId, Segment>;
  /** Heights along the torso, in torso coordinates (0 = crotch). */
  torsoLen: number;
  joint: { shoulder: V3; hip: V3; head: V3; upperArm: number; foreArm: number; thigh: number; shin: number; ankleY: number };
  deltoidR: number; elbowR: number; kneeR: number; headH: number; headR: { a: number; bf: number; bb: number };
}

const cache = new WeakMap<Body, Rig>();
export function rigFor(body: Body): Rig {
  let r = cache.get(body);
  if (!r) cache.set(body, (r = buildRig(body)));
  return r;
}

export const TORSO_U = { hip: 0.14, waist: 0.44, underbust: 0.6, chest: 0.73, shoulder: 0.915 };

function buildRig(b: Body): Rig {
  const m = b.m, H = m.height;
  const R = (y: number, g: { a: number; bf: number; bb: number; n: number }, cz = 0, cx = 0): Ring => ({ y, ...g, cx, cz });
  const L = H * 0.825 - m.inseam;
  const bust = clamp((m.chest / m.underbust - 1.09) * 1.1, 0, 0.16);
  const hip = ringFor(m.hip, b.depth.hip, 0.45, 2.35);
  const waist = ringFor(m.waist, b.depth.waist, 0.5, 2.15);
  const ribs = ringFor(m.underbust, b.depth.chest * 0.98, 0.51, 2.3);
  const chest = ringFor(m.chest, b.depth.chest, 0.52 + bust, 2.35);
  const mix = (p: typeof hip, q: typeof hip, t: number) => ({ a: lerp(p.a, q.a, t), bf: lerp(p.bf, q.bf, t), bb: lerp(p.bb, q.bb, t), n: lerp(p.n, q.n, t) });
  const nk = m.neck / TAU, sh = m.shoulder / 2;
  const torso = new Segment([
    R(-0.03 * L, { a: hip.a * 0.72, bf: hip.bf * 0.62, bb: hip.bb * 0.7, n: 2.2 }, -4),
    R(0.05 * L, { a: hip.a * 0.95, bf: hip.bf * 0.88, bb: hip.bb * 0.95, n: 2.3 }, -5),
    R(0.14 * L, hip, -5),
    R(0.29 * L, mix(hip, waist, 0.52), -3),
    R(0.44 * L, waist, 0),
    R(0.6 * L, ribs, 0),
    R(0.73 * L, chest, -2),
    R(0.83 * L, { a: Math.max(chest.a * 0.97, sh - 22), bf: lerp(chest.bf, ribs.bf, 0.55) * 0.86, bb: chest.bb * 0.98, n: 2.3 }, -5),
    R(0.915 * L, { a: sh - 4, bf: ribs.bf * 0.56, bb: chest.bb * 0.74, n: 2.15 }, -10),
    R(0.955 * L, { a: sh * 0.7, bf: ribs.bf * 0.5, bb: chest.bb * 0.62, n: 2.1 }, -13),
    R(1.0 * L, { a: nk * 1.16, bf: nk * 1.02, bb: nk * 1.12, n: 2 }, -12),
    R(1.05 * L, { a: nk * 0.98, bf: nk * 0.98, bb: nk, n: 2 }, -6),
    R(1.19 * L, { a: nk * 0.93, bf: nk * 0.98, bb: nk * 0.95, n: 2 }, 3),
  ], b.scan?.torso);

  // Head: chin at 0, crown at headH.
  const headH = H * 0.129;
  const hr = ringFor(m.head, 1.24, 0.5, 2.1);
  const hd = (y: number, a: number, f: number, bk: number, cz = 0) => R(y * headH, { a: hr.a * a, bf: hr.bf * f, bb: hr.bb * bk, n: 2.1 }, cz);
  const head = new Segment([
    hd(-0.05, 0.3, 0.3, 0.25, 34), hd(0.02, 0.46, 0.5, 0.42, 26), hd(0.14, 0.68, 0.78, 0.62, 12), hd(0.32, 0.86, 0.92, 0.85, 3),
    hd(0.5, 0.96, 0.96, 0.98), hd(0.66, 1, 1, 1), hd(0.82, 0.88, 0.86, 0.9, -1), hd(0.93, 0.62, 0.6, 0.64, -2), hd(0.985, 0.3, 0.3, 0.3, -3), hd(1, 0.04, 0.04, 0.04, -3),
  ]);
  // What a helmet is built on: the head without the taper to the jaw, so it can be pulled on.
  const helm = new Segment([
    hd(-0.3, 0.98, 0.93, 0.96, 3), hd(-0.12, 0.95, 0.96, 0.95, 5), hd(0.14, 0.94, 1.0, 0.95, 5), hd(0.4, 0.98, 1.0, 0.99, 2),
    hd(0.62, 1, 1, 1), hd(0.78, 0.93, 0.92, 0.94, -1), hd(0.9, 0.72, 0.71, 0.74, -2), hd(0.965, 0.44, 0.44, 0.45, -3), hd(0.995, 0.16, 0.16, 0.16, -3), hd(1.002, 0.02, 0.02, 0.02, -3),
  ]);

  const bi = m.bicep / TAU, elbowR = (m.forearmG * 0.96) / TAU, fr = m.forearmG / TAU, wr = m.wrist / TAU;
  const UA = m.upperArm, FA = m.foreArm, delt = bi * 1.13;
  const tube = (y: number, r: number, k = 1, cz = 0, cx = 0): Ring => {
    const g = ringFor(r * TAU, k, 0.5, 2);
    return R(y, g, cz, cx);
  };
  const arm = new Segment([
    tube(delt * 0.98, delt * 0.12), tube(delt * 0.86, delt * 0.5), tube(delt * 0.55, delt * 0.83), tube(0, delt, 1.02),
    tube(-0.2 * UA, delt * 1.01, 1.04, 0, 2), tube(-0.5 * UA, bi, 1.1, 1), tube(-0.8 * UA, lerp(bi, elbowR, 0.75), 1.05), tube(-UA, elbowR, 0.98), tube(-1.08 * UA, elbowR * 0.95),
  ]);
  const fore = new Segment([
    tube(0.1 * FA, elbowR * 0.96), tube(0, elbowR), tube(-0.2 * FA, fr, 1.02), tube(-0.55 * FA, lerp(fr, wr, 0.42), 1.1),
    tube(-0.85 * FA, lerp(fr, wr, 0.9), 1.3), tube(-FA, wr, 1.42), tube(-1.05 * FA, wr, 1.42),
  ]);
  const hw = H * 0.0235, hl = H * 0.104;
  const hand = new Segment([
    R(4, { a: wr * 0.82, bf: wr * 1.16, bb: wr * 1.16, n: 2 }), R(-0.12 * hl, { a: 17, bf: hw * 0.85, bb: hw * 0.85, n: 2.2 }),
    R(-0.36 * hl, { a: 17, bf: hw * 1.1, bb: hw, n: 2.6 }, 2), R(-0.55 * hl, { a: 15, bf: hw, bb: hw * 0.98, n: 2.8 }),
    R(-0.82 * hl, { a: 11, bf: hw * 0.82, bb: hw * 0.85, n: 2.8 }), R(-hl, { a: 6, bf: hw * 0.5, bb: hw * 0.5, n: 2.4 }),
  ]);

  const th = m.thigh / TAU, kr = m.kneeG / TAU, ca = m.calf / TAU, an = m.ankle / TAU;
  const ankleY = H * 0.045, hipUp = 34;
  const TH = m.inseam + hipUp - m.kneeH, SH = m.kneeH - ankleY;
  const thigh = new Segment([
    tube(24, th * 0.86, 1.02), tube(-hipUp, th, 1.04), tube(-0.28 * TH, th * 0.985, 1.06), tube(-0.62 * TH, lerp(th, kr, 0.5), 1.06),
    tube(-0.9 * TH, lerp(th, kr, 0.93), 1.04, 1), tube(-TH, kr, 1.05, 2), tube(-1.05 * TH, kr * 0.97, 1.05),
  ], b.scan?.thigh);
  const shin = new Segment([
    tube(0.06 * SH, kr * 0.98, 1.05, 1), tube(0, kr, 1.05, 2), tube(-0.13 * SH, lerp(kr, ca, 0.6), 1.05, -3), tube(-0.3 * SH, ca, 1.06, -9),
    tube(-0.6 * SH, lerp(ca, an, 0.52), 1.06, -6), tube(-0.88 * SH, an, 1.12, -4), tube(-SH, an * 1.04, 1.2, -2), tube(-1.05 * SH, an * 1.05, 1.2),
  ], b.scan?.shin);

  // Foot: the ring axis runs heel (+) to toe (-), theta 0 is the instep.
  const F = m.foot, foot = new Segment(
    ([[0.27, 14, 40], [0.25, 28, 62], [0.17, 34, 86], [0.02, 36, ankleY + 6], [-0.14, 38, ankleY - 4], [-0.32, 43, 64], [-0.5, F * 0.176, 50], [-0.63, F * 0.16, 41], [-0.71, 30, 34], [-0.735, 12, 24]] as const)
      .map(([y, a, top]) => ({ y: y * F, a, bf: top / 2, bb: top / 2, n: 2.7, cx: 0, cz: top / 2 - ankleY })),
  );

  return {
    body: b, torsoLen: L,
    seg: { torso, head, helm, arm, fore, hand, thigh, shin, foot },
    joint: {
      shoulder: [sh - 16, 0.915 * L - 14, -9], hip: [hip.a * 0.5, hipUp, -2], head: [0, H * 0.871 - m.inseam, 2],
      upperArm: UA, foreArm: FA, thigh: TH, shin: SH, ankleY,
    },
    deltoidR: delt, elbowR, kneeR: kr, headH, headR: hr,
  };
}

/** Joint angles in degrees. */
export interface Limb { raise: number; fwd: number; twist: number; elbow: number; hipFlex: number; hipOut: number; knee: number }
export interface Pose { L: Limb; R: Limb; yaw: number; nod: number; lean: number; drop: number }
const REST: Limb = { raise: 17, fwd: 0, twist: 0, elbow: 10, hipFlex: 0, hipOut: 4, knee: 2 };
export const restPose = (): Pose => ({ L: { ...REST }, R: { ...REST }, yaw: 0, nod: 0, lean: 0, drop: 0 });
const P = (L: Partial<Limb>, Rr: Partial<Limb> = L, x: Partial<Omit<Pose, 'L' | 'R'>> = {}): Pose => ({ ...restPose(), ...x, L: { ...REST, ...L }, R: { ...REST, ...Rr } });
export const POSES = {
  stand: P({}),
  hero: P({ raise: 22, elbow: 18, hipOut: 8, twist: 6 }, { raise: 30, elbow: 72, hipOut: 9, twist: -52 }, { yaw: 14, nod: -3 }),
  reach: P({ raise: 118, elbow: 14 }, { raise: 24, elbow: 20 }, { nod: -10 }),
  drink: P({ raise: 12 }, { raise: 24, fwd: 42, elbow: 118 }, {}),
  sit: P({ hipFlex: 88, knee: 88, elbow: 38, fwd: 14 }, undefined, { drop: 1 }),
  stride: P({ hipFlex: 28, knee: 18, fwd: -22, elbow: 24 }, { hipFlex: -14, knee: 22, fwd: 26, elbow: 34 }, {}),
} satisfies Record<string, Pose>;
export type PoseId = keyof typeof POSES;

export type BoneKey = `${Bone}${'' | 'L' | 'R'}`;
const MIR: M4 = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** World matrix per bone. Right-side bones already include the mirror, so they carry mirrored geometry. */
export function solvePose(rig: Rig, pose: Pose): Record<string, M4> {
  const j = rig.joint, out: Record<string, M4> = {};
  const drop = pose.drop * (j.thigh * 0.97);
  const root = mmul(trans([0, rig.body.m.inseam - drop, 0]), rotX(rad(pose.lean)));
  out.torso = root;
  out.head = mmul(root, mmul(trans(j.head), mmul(rotY(rad(pose.yaw)), rotX(rad(pose.nod)))));
  const side = (l: Limb) => {
    const o: Record<string, M4> = {};
    const s = trans(j.shoulder);
    const armR = mmul(mmul(rotX(rad(-l.fwd)), rotZ(rad(l.raise))), rotY(rad(l.twist)));
    o.clav = mmul(s, mmul(rotX(rad(-l.fwd * 0.45)), rotZ(rad(Math.max(0, l.raise - 10) * 0.55))));
    o.arm = mmul(s, armR);
    const e = mmul(o.arm, trans([0, -j.upperArm, 0]));
    o.elbow = mmul(e, rotX(rad(-l.elbow / 2)));
    o.fore = mmul(e, rotX(rad(-l.elbow)));
    o.hand = mmul(o.fore, trans([0, -j.foreArm, 0]));
    o.thigh = mmul(trans(j.hip), mmul(rotX(rad(-l.hipFlex)), rotZ(rad(l.hipOut))));
    // Hip plates hang from the belt, so they swing around its lower edge and not around the hip joint.
    const h: V3 = [0, 66, 62], g = Math.max(-12, l.hipFlex * 0.86);
    o.tasset = mmul(trans(j.hip), mmul(trans(h), mmul(rotX(rad(-g)), mmul(trans([-h[0], -h[1], -h[2]]), rotZ(rad(l.hipOut))))));
    const k = mmul(o.thigh, trans([0, -j.thigh, 0]));
    o.knee = mmul(k, rotX(rad(l.knee / 2)));
    o.shin = mmul(k, rotX(rad(l.knee)));
    o.foot = mmul(mmul(o.shin, trans([0, -j.shin, 0])), mmul(rotX(rad(l.hipFlex - l.knee)), mmul(rotZ(rad(-l.hipOut)), rotX(-Math.PI / 2))));
    return o;
  };
  const Lm = side(pose.L), Rm = side(pose.R);
  for (const k in Lm) {
    out[k + 'L'] = mmul(root, Lm[k]);
    out[k + 'R'] = mmul(root, mmul(mmul(MIR, Rm[k]), MIR));
  }
  return out;
}

export interface Tri { pos: Float32Array; idx: Uint32Array }

/** Closed skin of one segment, for drawing the mannequin and for test scans. */
export function skin(seg: Segment, rows = 40, cols = 40, grow = 0): Tri {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const y = lerp(seg.y0, seg.y1, i / rows);
    for (let j = 0; j < cols; j++) {
      const t = (j / cols) * TAU, p = seg.point(y, t);
      pos.push(p[0] + grow * Math.sin(t), p[1], p[2] + grow * Math.cos(t));
    }
  }
  const cap = (row: number, up: boolean) => {
    const g = seg.at(row ? seg.y1 : seg.y0), c = pos.length / 3;
    pos.push(g.cx, row ? seg.y1 : seg.y0, g.cz);
    for (let j = 0; j < cols; j++) {
      const a = row * cols + j, b = row * cols + ((j + 1) % cols);
      idx.push(c, ...(up ? [a, b] : [b, a]));
    }
  };
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const a = i * cols + j, b = i * cols + ((j + 1) % cols), c = a + cols, d = b + cols;
      idx.push(a, b, d, a, d, c);
    }
  cap(0, false); cap(rows, true);
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}
