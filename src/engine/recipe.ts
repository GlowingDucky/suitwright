import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { ZONES, type Zone } from './patch';

export const STYLES = {
  vanguard: { label: 'Vanguard', blurb: 'Layered hard-surface panels with light channels' },
  paladin: { label: 'Paladin', blurb: 'Fluted plate with a raised keel and rolled edges' },
  lamellar: { label: 'Lamellar', blurb: 'Overlapping bands that catch the light' },
  exo: { label: 'Exo', blurb: 'Blocky work-rig plating with real vents' },
  chitin: { label: 'Chitin', blurb: 'Pointed, segmented shell' },
  plain: { label: 'Blank', blurb: 'Smooth plates, ready to draw on' },
} as const;
export type StyleId = keyof typeof STYLES;
export const CRESTS = { none: 'None', fin: 'Fin', horns: 'Horns', antennae: 'Antennae', halo: 'Halo' } as const;
export type CrestId = keyof typeof CRESTS;

export const PART_IDS = ['helm', 'visor', 'crest', 'gorget', 'chest', 'back', 'abdomen', 'belt', 'pauldron', 'upperarm', 'elbow', 'forearm', 'hand', 'tasset', 'thigh', 'knee', 'shin', 'boot'] as const;
export type PartId = (typeof PART_IDS)[number];

/** A model file someone brought along. The recipe only knows its fingerprint and how it sits, never the shape itself. */
export interface FileRef {
  id: string; name: string;
  /** Which of the 24 upright positions, file unit in mm, extra size, and a nudge in mm. */
  rot: number; unit: number; size: number; pos: [number, number, number]; flip: boolean;
  /** Body height the file was made for, and how strongly it bends to the wearer, 0 to 1. */
  madeFor: number; follow: number;
  /** Colour zone per smooth area. */
  areas?: Record<string, number>;
  /** Shows the colours that came with the file in place of yours. */
  own?: boolean;
  /** This piece was carved to the wearer out of a solid sculpt: which one, how it sat, and the extra room in mm. */
  from?: { id: string; name: string; rot: number; size: number; pos: [number, number, number]; flip: boolean; room: number; wall: number; /** Openings to see through, for a helmet: two holes or one slit, millimetres above eye height, how high and wide. */ eyes?: { two: boolean; y: number; h: number; w: number }; /** Leaves sides of the body free on purpose. */ open?: true; /** `id` names an original surface with its materials. That is what the screen shows. */ look?: true; /** Cut into a front and a back half, because it cannot go over your head, hand or foot in one piece. */ halves?: boolean; /** Percent of the piece that was cut away to let you move. */ lost?: number; /** How strongly the relief of the pictures is worked into the print, 0 to 2. */ relief?: number; /** Fingerprint of the body it was carved for. */ body: string };
  /** Where the maker offers it, so others can get their own copy. */
  url?: string;
}
/** A shape drawn on a plate. x and y are places on the plate from 0 to 1, sizes are shares of its width. */
export interface Mark {
  k: 'box' | 'oval' | 'poly' | 'stamp'; x: number; y: number; w: number; h: number; rot: number;
  /** Height above the plate in mm, below zero is sunken. */
  up: number; bevel: number; round: number; zone: number; hole?: boolean; twin?: boolean;
  /** Swells up like a pebble in place of a flat top with sloped sides. */
  dome?: boolean;
  pts?: [number, number][]; soft?: boolean; bits?: string;
}
export interface PartCfg {
  on: boolean;
  style?: StyleId;
  /** Extra stretch on top of the automatic refit: width, depth, length. */
  w?: number; d?: number; l?: number;
  /** Extra room in mm on top of the padding. */
  room?: number;
  tint?: Partial<Record<Zone, string>>;
  file?: FileRef; fileR?: FileRef;
  /** Worn on one side only, the way many characters have one shoulder plate. */
  one?: 'L' | 'R';
  marks?: Mark[];
  /** Outline changes in mm at 7 points along the top and bottom edge. */
  top?: number[]; low?: number[];
  /** Blank helmet only: leave out the standard eye slit once eyes are drawn. */
  slit?: false;
}
export type Finish = 'matte' | 'satin' | 'gloss' | 'metal';
export interface Recipe {
  v: 1;
  name: string;
  style: StyleId;
  colors: Record<Zone, string> & { suit: string };
  finish: Finish;
  crest: CrestId;
  /** 0 = follows the body, 1 = exaggerated comic-book volume. */
  bulk: number;
  /** Relief strength, 0.4 to 1.5. */
  relief: number;
  /** How pointed the edges are, 0 to 1. */
  point: number;
  wall: number;
  pad: number;
  /** Chipped paint and dirt, 0 = fresh from the booth, 1 = years in the field. */
  wear: number;
  parts: Partial<Record<PartId, PartCfg>>;
}

export const DEFAULT_RECIPE: Recipe = {
  v: 1, name: 'Untitled suit', style: 'vanguard',
  colors: { primary: '#e8b9a4', secondary: '#4a2f3f', trim: '#f2e6d0', glow: '#ffd98a', suit: '#2b2430' },
  finish: 'satin', crest: 'none', bulk: 0.3, relief: 1, point: 0.4, wall: 3, pad: 9, wear: 0.22, parts: {},
};
export const cfg = (r: Recipe, p: PartId): PartCfg => r.parts[p] ?? { on: p !== 'crest' || r.crest !== 'none' };
export const isOn = (r: Recipe, p: PartId) => (p === 'crest' ? r.crest !== 'none' && isOnRaw(r, 'helm') : isOnRaw(r, p));
const isOnRaw = (r: Recipe, p: PartId) => r.parts[p]?.on ?? true;
export const colorOf = (r: Recipe, p: PartId, z: Zone) => r.parts[p]?.tint?.[z] ?? r.colors[z];

const b64 = (u: Uint8Array) => btoa(Array.from(u, (c) => String.fromCharCode(c)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** A whole suit fits in a link: the recipe is a few hundred bytes, the meshes are rebuilt by whoever opens it. */
export const encodeRecipe = (r: Recipe) => b64(deflateSync(strToU8(JSON.stringify(r)), { level: 9 }));
export function decodeRecipe(code: string): Recipe | null {
  try {
    const c = /(?:^|#)r-([\w-]{8,60000})$/.exec(code.trim())?.[1];
    if (!c) return null;
    return cleanRecipe(JSON.parse(strFromU8(inflateSync(unb64(c), { out: new Uint8Array(400000) }))));
  } catch { return null; }
}

const N = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
function cleanFile(f: any): FileRef | null {
  if (!f || typeof f !== 'object' || !/^[0-9a-f]{16,64}$/.test(f.id)) return null;
  const o: FileRef = { id: f.id, name: String(f.name ?? 'file').slice(0, 80), rot: Math.round(N(f.rot, 0, 23, 0)), unit: N(f.unit, 0.01, 1000, 1), size: N(f.size, 0.4, 2.5, 1), pos: [0, 1, 2].map((i) => N(f.pos?.[i], -300, 300, 0)) as FileRef['pos'], flip: !!f.flip, madeFor: N(f.madeFor, 1200, 2200, 1780), follow: N(f.follow, 0, 1, 1) };
  if (f.areas && typeof f.areas === 'object') { o.areas = {}; for (const k of Object.keys(f.areas).slice(0, 255)) if (/^\d{1,3}$/.test(k)) o.areas[k] = Math.round(N(f.areas[k], 0, 3, 0)); }
  if (f.own === true) o.own = true;
  const s = f.from; if (s && typeof s === 'object' && /^[0-9a-f]{16,64}$/.test(s.id)) o.from = { id: s.id, name: String(s.name ?? 'file').slice(0, 80), rot: Math.round(N(s.rot, 0, 23, 0)), size: N(s.size, 1e-6, 1e6, 1), pos: [0, 1, 2].map((i) => N(s.pos?.[i], -300, 300, 0)) as FileRef['pos'], flip: !!s.flip, room: N(s.room, -10, 60, 0), wall: N(s.wall, 2, 40, 5), body: /^[0-9a-z]{1,16}$/.test(s.body) ? s.body : '', ...(s.open === true ? { open: true as const } : {}), ...(s.look === true ? { look: true as const } : {}), ...(typeof s.halves === 'boolean' ? { halves: s.halves } : {}), ...(s.lost !== undefined ? { lost: N(s.lost, 0, 100, 0) } : {}), ...(s.relief !== undefined ? { relief: N(s.relief, 0, 2, 1) } : {}), ...(s.eyes && typeof s.eyes === 'object' ? { eyes: { two: s.eyes.two !== false, y: N(s.eyes.y, -60, 60, 0), h: N(s.eyes.h, 8, 60, 22), w: N(s.eyes.w, 20, 160, 46) } } : {}) };
  if (typeof f.url === 'string' && /^https:\/\/[^\s"'<>]{4,300}$/.test(f.url)) o.url = f.url;
  return o;
}
function cleanMark(m: any): Mark | null {
  if (!m || !['box', 'oval', 'poly', 'stamp'].includes(m.k)) return null;
  const o: Mark = { k: m.k, x: N(m.x, -0.2, 1.2, 0.5), y: N(m.y, -0.2, 1.2, 0.5), w: N(m.w, 0.005, 2, 0.2), h: N(m.h, 0.005, 3, 0.2), rot: N(m.rot, -360, 360, 0), up: N(m.up, -4, 40, 2), bevel: N(m.bevel, 0.4, 60, 1.5), round: N(m.round, 0, 1, 0), zone: Math.round(N(m.zone, -1, 3, -1)) };
  if (m.hole) o.hole = true; if (m.twin) o.twin = true; if (m.soft) o.soft = true; if (m.dome) o.dome = true;
  if (m.k === 'poly') { if (!Array.isArray(m.pts) || m.pts.length < 3) return null; o.pts = m.pts.slice(0, 60).map((p: any) => [N(p?.[0], -2, 2, 0), N(p?.[1], -2, 2, 0)]); }
  if (m.k === 'stamp') { if (typeof m.bits !== 'string' || !/^[A-Za-z0-9_-]{600,700}$/.test(m.bits)) return null; o.bits = m.bits; }
  return o;
}

/** Recipes come from strangers. Keep known fields, clamp numbers, drop the rest. */
export function cleanRecipe(x: unknown): Recipe | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, any>, D = DEFAULT_RECIPE;
  const num = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
  const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
  const has = <T extends object>(m: T, k: unknown): k is keyof T => typeof k === 'string' && Object.hasOwn(m, k);
  if (!has(STYLES, o.style)) return null;
  const parts: Recipe['parts'] = {};
  for (const p of PART_IDS) {
    const c = o.parts?.[p];
    if (!c || typeof c !== 'object') continue;
    const q: PartCfg = { on: c.on !== false };
    if (has(STYLES, c.style)) q.style = c.style;
    for (const k of ['w', 'd', 'l'] as const) if (c[k] !== undefined) q[k] = num(c[k], 0.8, 1.25, 1);
    if (c.room !== undefined) q.room = num(c.room, -6, 25, 0);
    if (c.tint && typeof c.tint === 'object') {
      q.tint = {};
      for (const z of ZONES) if (typeof c.tint[z] === 'string') q.tint[z] = hex(c.tint[z], D.colors[z]);
    }
    const f = cleanFile(c.file), g = cleanFile(c.fileR); if (f) q.file = f; if (f && g) q.fileR = g; if ((c.one === 'L' || c.one === 'R') && !q.fileR) q.one = c.one;
    if (Array.isArray(c.marks)) { const l = c.marks.slice(0, 64).map(cleanMark).filter((m: Mark | null): m is Mark => !!m); if (l.length) q.marks = l; }
    for (const k of ['top', 'low'] as const) if (Array.isArray(c[k]) && c[k].length === 7) q[k] = c[k].map((v: unknown) => num(v, -80, 80, 0));
    if (p === 'helm' && c.slit === false) q.slit = false;
    parts[p] = q;
  }
  return {
    v: 1, name: String(o.name ?? D.name).slice(0, 60), style: o.style,
    colors: { primary: hex(o.colors?.primary, D.colors.primary), secondary: hex(o.colors?.secondary, D.colors.secondary), trim: hex(o.colors?.trim, D.colors.trim), glow: hex(o.colors?.glow, D.colors.glow), suit: hex(o.colors?.suit, D.colors.suit) },
    finish: (['matte', 'satin', 'gloss', 'metal'] as const).find((f) => f === o.finish) ?? 'satin',
    crest: has(CRESTS, o.crest) ? o.crest : 'none',
    bulk: num(o.bulk, 0, 1, D.bulk), relief: num(o.relief, 0.4, 1.5, 1), point: num(o.point, 0, 1, 0.4),
    wall: num(o.wall, 2, 6, 3), pad: num(o.pad, 4, 20, 9), wear: num(o.wear, 0, 1, D.wear), parts,
  };
}
