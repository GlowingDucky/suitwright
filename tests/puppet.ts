import { SAMPLES } from '../src/data/community';
import { POSES, planted, rigFor, solvePose } from '../src/engine/body';
import { FIGURE_PARTS, type Joint, ROLES, type V3 } from '../src/engine/figure';
import { makeBody } from '../src/engine/measures';
import { buildSuit, PARTS } from '../src/engine/parts';
import type { PartId } from '../src/engine/recipe';

/** A rigged figure of our own: a suit from the catalogue on a large body, as open skins without thickness, the way games store them. */
export const NAMES: Record<string, (r: string, s: string) => string> = {
  mixamo: (r, s) => `mixamorig:${s === 'L' ? 'Left' : s === 'R' ? 'Right' : ''}${{ hips: 'Hips', spine: 'Spine2', neck: 'Neck', head: 'Head', clav: 'Shoulder', upper: 'Arm', fore: 'ForeArm', hand: 'Hand', tip: 'HandMiddle3', thigh: 'UpLeg', shin: 'Leg', foot: 'Foot', toe: 'ToeBase', extra: 'Shoulder_plate' }[r]}`,
  studio: (r, s) => `${{ hips: 'hips_part01', spine: 'spine_part04', neck: 'neck_part01', head: 'head_part01', clav: 'arm_clavicle', upper: 'arm_upper', fore: 'arm_lower', hand: 'arm_hand', tip: 'arm_end', thigh: 'leg_upper', shin: 'leg_lower', foot: 'leg_foot', toe: 'leg_toe', extra: 'shoulderarmor_result' }[r]}_${s === 'L' ? 'lf' : s === 'R' ? 'rt' : 'md'}_0${r.length}`,
  maya: (r, s) => `${s ? s.toLowerCase() + '_' : ''}${{ hips: 'root', spine: 'spine3', neck: 'neck', head: 'head', clav: 'collar', upper: 'shoulder', fore: 'elbow', hand: 'wrist', tip: 'finger_mid3', thigh: 'hip', shin: 'knee', foot: 'ankle', toe: 'ball', extra: 'spike' }[r]}_JNT`,
};
export function puppet(names: keyof typeof NAMES, o: { raise?: number; turn?: number; scale?: number; suit?: string } = {}) {
  const body = makeBody({ id: 'p', name: 'p', height: 1960, weight: 118, frame: 'broad' }), rig = rigFor(body), d = SAMPLES.find((s) => s.id === (o.suit ?? 'night-ferry'))!, limb = { ...POSES.stand.L, raise: o.raise ?? 48, fwd: 0, twist: 0, elbow: 0 }, M = solvePose(rig, planted(rig, { ...POSES.stand, L: limb, R: limb })) as Record<string, ArrayLike<number>>, j = rig.joint;
  const a = ((o.turn ?? 0) * Math.PI) / 180, k = o.scale ?? 0.01, spin = (v: V3): V3 => [(v[0] * Math.cos(a) + v[2] * Math.sin(a)) * k, v[1] * k, (-v[0] * Math.sin(a) + v[2] * Math.cos(a)) * k], app = (m: ArrayLike<number>, p: V3): V3 => spin([m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]);
  const J: Joint[] = [], N = NAMES[names], put = (r: string, s: string, up: number, m: string, p: V3) => { J.push({ name: N(r, s), up, pos: app(M[m], p) }); return J.length - 1; }, bone: Record<string, number> = {};
  const root = J.push({ name: 'Armature', up: -1, pos: [0, 0, 0] }) - 1, hips = (bone.torso = bone.waist = put('hips', '', root, 'torso', [0, j.hip[1], 0])), spine = (bone.chest = put('spine', '', hips, 'chest', [0, 0.6 * rig.torsoLen, 0])), neck = (bone.neck = put('neck', '', spine, 'chest', [0, 0.98 * rig.torsoLen, 0])); bone.head = put('head', '', neck, 'head', [0, 0, 0]);
  for (const s of ['L', 'R']) {
    const sg = s === 'L' ? 1 : -1, clav = (bone['clav' + s] = put('clav', s, spine, 'chest', [sg * 40, j.shoulder[1], 0])), up = (bone['arm' + s] = put('upper', s, clav, 'arm' + s, [0, 0, 0])), fore = (bone['fore' + s] = bone['elbow' + s] = put('fore', s, up, 'fore' + s, [0, 0, 0])), hand = (bone['hand' + s] = put('hand', s, fore, 'hand' + s, [0, 0, 0])); put('tip', s, hand, 'hand' + s, [0, -165, 0]); bone['plate' + s] = put('extra', s, up, 'arm' + s, [0, 0, 0]);
    const thigh = (bone['thigh' + s] = bone['tasset' + s] = put('thigh', s, hips, 'thigh' + s, [0, 0, 0])), shin = (bone['shin' + s] = bone['knee' + s] = put('shin', s, thigh, 'shin' + s, [0, 0, 0])), foot = (bone['foot' + s] = put('foot', s, shin, 'shin' + s, [0, -j.shin, 0])); put('toe', s, foot, 'foot' + s, [0, -180, -60]);
  }
  const pos: number[] = [], at: number[] = [], truth: number[] = [], rgb: number[] = [];
  for (const b of buildSuit(body, d.recipe, 9)) {
    if (!FIGURE_PARTS.includes(b.id)) continue; const m = M[b.bone], S = b.solid, n = S.pos.length / 3, c = [0, 0, 0]; for (let i = 0; i < n * 3; i++) c[i % 3] += S.pos[i] / n; const tube = ['helm', 'gorget', 'chest', 'back', 'abdomen', 'belt', 'upperarm', 'forearm', 'thigh', 'shin'].includes(b.id);
    for (let i = 0; i < S.idx.length; i += 3) {
      const q = [0, 1, 2].map((e) => [0, 1, 2].map((x) => S.pos[S.idx[i + e] * 3 + x]) as V3), u = q[1].map((v, x) => v - q[0][x]), v = q[2].map((w, x) => w - q[0][x]), nr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], g = (S.zone[i / 3] * 37 + 60) % 200;
      const out = tube ? [q[0][0], 0, q[0][2]] : q[0].map((w, x) => w - c[x] * 0.4); if (nr[0] * out[0] + nr[1] * out[1] + nr[2] * out[2] < 0) continue; // only what you see from outside
      for (const w of q) { pos.push(...app(m, w)); rgb.push(g, 120, 200 - g); } at.push(bone[b.id === 'pauldron' ? 'plate' + b.side : b.bone] ?? bone.torso); truth.push(FIGURE_PARTS.indexOf(b.id) * 2 + (PARTS[b.id].lr && b.side === 'R' ? 1 : 0));
    }
  }
  return { joints: J, pos: Float32Array.from(pos), rgb: Uint8Array.from(rgb), bone: at, truth: Uint8Array.from(truth), codes: (role: string[], side: string[]) => Uint8Array.from(at, (b) => ROLES.indexOf(role[b] as never) * 2 + (side[b] === 'R' ? 1 : 0)), parts: [...new Set(truth.map((t) => FIGURE_PARTS[t >> 1]))] as PartId[] };
}
