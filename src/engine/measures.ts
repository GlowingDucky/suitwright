/** Every length is in millimetres. Girths are tape measurements. */
export const MEASURE_KEYS = [
  'height', 'shoulder', 'neck', 'chest', 'underbust', 'waist', 'hip', 'inseam', 'upperArm', 'foreArm',
  'bicep', 'forearmG', 'wrist', 'kneeH', 'thigh', 'kneeG', 'calf', 'ankle', 'head', 'foot',
] as const;
export type MeasureKey = (typeof MEASURE_KEYS)[number];
export type Source = 'estimate' | 'photo' | 'scan' | 'tape';

export interface MeasureInfo { label: string; how: string; kind: 'length' | 'girth'; group: 'Overall' | 'Torso' | 'Arms' | 'Legs' | 'Head'; min: number; max: number }
export const MEASURE_INFO: Record<MeasureKey, MeasureInfo> = {
  height: { label: 'Height', how: 'Barefoot, back against a wall.', kind: 'length', group: 'Overall', min: 1200, max: 2200 },
  shoulder: { label: 'Shoulder width', how: 'Across the back, from one bony shoulder point to the other.', kind: 'length', group: 'Torso', min: 280, max: 560 },
  neck: { label: 'Neck', how: 'Around the base, where a collar sits.', kind: 'girth', group: 'Torso', min: 260, max: 520 },
  chest: { label: 'Chest or bust', how: 'Around the fullest part, tape level, breathing normally.', kind: 'girth', group: 'Torso', min: 600, max: 1600 },
  underbust: { label: 'Rib cage', how: 'Around the ribs, just below the chest.', kind: 'girth', group: 'Torso', min: 550, max: 1500 },
  waist: { label: 'Waist', how: 'Around the narrowest part, about the height of your navel.', kind: 'girth', group: 'Torso', min: 500, max: 1600 },
  hip: { label: 'Hips', how: 'Around the widest part of your seat.', kind: 'girth', group: 'Torso', min: 650, max: 1700 },
  inseam: { label: 'Inseam', how: 'Crotch to floor, barefoot.', kind: 'length', group: 'Legs', min: 500, max: 1100 },
  upperArm: { label: 'Upper arm length', how: 'Shoulder point to elbow, arm bent.', kind: 'length', group: 'Arms', min: 200, max: 450 },
  foreArm: { label: 'Forearm length', how: 'Elbow to wrist bone.', kind: 'length', group: 'Arms', min: 160, max: 380 },
  bicep: { label: 'Upper arm', how: 'Around the fullest part, flexed.', kind: 'girth', group: 'Arms', min: 180, max: 600 },
  forearmG: { label: 'Forearm', how: 'Around the fullest part, just below the elbow.', kind: 'girth', group: 'Arms', min: 160, max: 450 },
  wrist: { label: 'Wrist', how: 'Around the wrist bone.', kind: 'girth', group: 'Arms', min: 110, max: 260 },
  kneeH: { label: 'Knee height', how: 'Middle of the kneecap to the floor.', kind: 'length', group: 'Legs', min: 300, max: 700 },
  thigh: { label: 'Thigh', how: 'Around the fullest part, just below the crotch.', kind: 'girth', group: 'Legs', min: 350, max: 1000 },
  kneeG: { label: 'Knee', how: 'Around the middle of the kneecap.', kind: 'girth', group: 'Legs', min: 260, max: 650 },
  calf: { label: 'Calf', how: 'Around the fullest part.', kind: 'girth', group: 'Legs', min: 240, max: 620 },
  ankle: { label: 'Ankle', how: 'Around the narrowest part, above the bone.', kind: 'girth', group: 'Legs', min: 160, max: 400 },
  head: { label: 'Head', how: 'Around the forehead, just above your ears.', kind: 'girth', group: 'Head', min: 480, max: 660 },
  foot: { label: 'Shoe length', how: 'Outside length of the shoe you will wear, heel to toe.', kind: 'length', group: 'Legs', min: 200, max: 380 },
};

export type Measures = Record<MeasureKey, number>;
export type Frame = 'broad' | 'even' | 'curved';

export interface Body {
  id: string;
  name: string;
  frame: Frame;
  weight: number;
  m: Measures;
  src: Partial<Record<MeasureKey, Source>>;
  /** Torso depth divided by width at chest, waist and hip. */
  depth: { chest: number; waist: number; hip: number };
  /** Shape map from a 3D scan: measured radius / modelled radius, rows bottom to top, SCAN_COLS angles. */
  scan?: { torso?: number[][]; thigh?: number[][]; shin?: number[][] };
}

/** Rough proportions for a height, weight and frame. A starting point that every scan or tape value overrides. */
export function estimate(height: number, weight: number, frame: Frame): Measures {
  const H = height;
  const bmi = weight / (H / 1000) ** 2;
  const g = Math.sqrt(bmi / 23); // girths grow with the square root of mass
  const soft = (k: number) => 1 + (g - 1) * k;
  const f = {
    broad: { sh: 0.236, ch: 0.56, ub: 0.915, wa: 0.475, hi: 0.545, th: 0.318, ne: 0.213, bi: 0.179 },
    even: { sh: 0.226, ch: 0.548, ub: 0.9, wa: 0.455, hi: 0.56, th: 0.328, ne: 0.204, bi: 0.17 },
    curved: { sh: 0.217, ch: 0.553, ub: 0.845, wa: 0.44, hi: 0.588, th: 0.345, ne: 0.196, bi: 0.166 },
  }[frame];
  const chest = H * f.ch * soft(1.05);
  return round({
    height: H,
    shoulder: H * f.sh * soft(0.25),
    neck: H * f.ne * soft(0.6),
    chest,
    underbust: chest * f.ub,
    waist: H * f.wa * soft(1.45),
    hip: H * f.hi * soft(0.95),
    inseam: H * (frame === 'curved' ? 0.458 : 0.462),
    upperArm: H * 0.184,
    foreArm: H * 0.148,
    bicep: H * f.bi * soft(1.1),
    forearmG: H * 0.152 * soft(0.7),
    wrist: H * 0.096 * soft(0.45),
    kneeH: H * 0.281,
    thigh: H * f.th * soft(1.05),
    kneeG: H * 0.213 * soft(0.75),
    calf: H * 0.21 * soft(0.8),
    ankle: H * 0.131 * soft(0.5),
    head: 566 + (H - 1750) * 0.06,
    foot: H * 0.152 + 22,
  });
}

function round(m: Measures): Measures {
  for (const k of MEASURE_KEYS) m[k] = Math.round(m[k]);
  return m;
}

export function makeBody(p: { id: string; name: string; height: number; weight: number; frame: Frame; over?: Partial<Measures> }): Body {
  const m = { ...estimate(p.height, p.weight, p.frame), ...p.over };
  const src: Body['src'] = { height: 'tape' };
  for (const k in p.over) src[k as MeasureKey] = 'tape';
  return { id: p.id, name: p.name, frame: p.frame, weight: p.weight, m, src, depth: depthFor(p.frame, p.weight / (p.height / 1000) ** 2) };
}

export function depthFor(frame: Frame, bmi: number) {
  const k = (bmi - 23) * 0.012;
  return {
    chest: (frame === 'curved' ? 0.76 : 0.71) + k * 0.6,
    waist: (frame === 'curved' ? 0.7 : 0.74) + k,
    hip: (frame === 'curved' ? 0.68 : 0.66) + k * 0.7,
  };
}

/** Change height, weight or frame and re-estimate everything nobody has measured yet. */
export function reestimate(b: Body, patch: Partial<Pick<Body, 'weight' | 'frame'>> & { height?: number }): Body {
  const height = patch.height ?? b.m.height;
  const weight = patch.weight ?? b.weight;
  const frame = patch.frame ?? b.frame;
  const est = estimate(height, weight, frame);
  const m = { ...b.m };
  for (const k of MEASURE_KEYS) if (!b.src[k] || b.src[k] === 'estimate') m[k] = est[k];
  m.height = height;
  const hasDepth = b.src.chest === 'photo' || b.src.chest === 'scan';
  return { ...b, weight, frame, m, src: { ...b.src, height: 'tape' }, depth: hasDepth ? b.depth : depthFor(frame, weight / (height / 1000) ** 2) };
}

/** Flags values that are out of range or contradict each other. */
export function checkMeasures(m: Measures): Partial<Record<MeasureKey, string>> {
  const out: Partial<Record<MeasureKey, string>> = {};
  for (const k of MEASURE_KEYS) {
    const i = MEASURE_INFO[k];
    if (!(m[k] >= i.min && m[k] <= i.max)) out[k] = `Expected ${i.min / 10} to ${i.max / 10} cm. Check the value and the unit.`;
  }
  const say = (k: MeasureKey, bad: boolean, msg: string) => { if (bad && !out[k]) out[k] = msg; };
  say('inseam', m.inseam < m.height * 0.38 || m.inseam > m.height * 0.55, 'Unusual for this height. Measure from crotch to floor.');
  say('kneeH', m.kneeH > m.inseam * 0.75 || m.kneeH < m.inseam * 0.48, 'Does not match your inseam. Measure from mid-kneecap to floor.');
  say('underbust', m.underbust > m.chest * 1.03, 'Larger than your chest. Did the two get swapped?');
  say('kneeG', m.kneeG > m.thigh, 'Larger than your thigh.');
  say('ankle', m.ankle > m.calf, 'Larger than your calf.');
  say('wrist', m.wrist > m.forearmG, 'Larger than your forearm.');
  return out;
}
