import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { ZONES, type Zone } from './patch';

export const STYLES = {
  vanguard: { label: 'Vanguard', blurb: 'Layered hard-surface panels with light channels' },
  paladin: { label: 'Paladin', blurb: 'Fluted plate with a raised keel and rolled edges' },
  lamellar: { label: 'Lamellar', blurb: 'Overlapping bands that catch the light' },
  exo: { label: 'Exo', blurb: 'Blocky work-rig plating with real vents' },
  chitin: { label: 'Chitin', blurb: 'Pointed, segmented shell' },
} as const;
export type StyleId = keyof typeof STYLES;
export const CRESTS = { none: 'None', fin: 'Fin', horns: 'Horns', antennae: 'Antennae', halo: 'Halo' } as const;
export type CrestId = keyof typeof CRESTS;

export const PART_IDS = ['helm', 'visor', 'crest', 'gorget', 'chest', 'back', 'abdomen', 'belt', 'pauldron', 'upperarm', 'elbow', 'forearm', 'hand', 'tasset', 'thigh', 'knee', 'shin', 'boot'] as const;
export type PartId = (typeof PART_IDS)[number];

export interface PartCfg {
  on: boolean;
  style?: StyleId;
  /** Extra stretch on top of the automatic refit: width, depth, length. */
  w?: number; d?: number; l?: number;
  /** Extra room in mm on top of the padding. */
  room?: number;
  tint?: Partial<Record<Zone, string>>;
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
    const c = /(?:^|#)r-([\w-]{8,8000})$/.exec(code.trim())?.[1];
    if (!c) return null;
    return cleanRecipe(JSON.parse(strFromU8(inflateSync(unb64(c), { out: new Uint8Array(65536) }))));
  } catch { return null; }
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
