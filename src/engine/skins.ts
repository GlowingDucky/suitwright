import type { Rig } from './body';
import { type Fit, fitSurface, type Frame, type Piece, type V3 } from './figure';
import { addRaw, bodyKey, prepare, type Raw, TURNS } from './import';
import type { FileRef, Recipe } from './recipe';

/**
 * A piece of a character exactly as its maker drew it: the original triangles and the names of its materials. This is what
 * the screen shows. The closed, hollow shape for the printer is worked out from it later, and never replaces it on screen.
 */
export interface Skin extends Piece { id: string; name: string; frame: Frame; pos: Float32Array; nrm: Float32Array; uv: Float32Array; groups: { start: number; count: number; mat: string }[] }
const all = new Map<string, Skin>();
export const getSkin = (id: string) => all.get(id);
export function addSkin(s: Skin) { all.set(s.id, s); addRaw(prepare(s.id, s.name, s.pos.slice(), null)); }
export interface Worn extends Fit { raw: Raw; mid: V3 }
const done = new WeakMap<Skin, Map<string, Worn>>();
/** The piece on one particular body. Kept, because sliders and moves ask for it again and again. */
export function worn(rig: Rig, r: Recipe, s: Skin): Worn {
  let m = done.get(s); if (!m) done.set(s, (m = new Map())); const key = bodyKey(rig) + r.pad, was = m.get(key); if (was) return was;
  const f = fitSurface(rig, r, s.frame, s, s.pos, s.nrm), lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (let i = 0; i < f.pos.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], f.pos[i]); hi[k] = Math.max(hi[k], f.pos[i]); }
  const idx = f.flipped ? Uint32Array.from({ length: f.pos.length / 3 }, (_, i) => i + (i % 3 === 1 ? 1 : i % 3 === 2 ? -1 : 0)) : null, w: Worn = { ...f, raw: prepare(s.id, s.name, f.pos.slice(), idx), mid: lo.map((v, k) => (v + hi[k]) / 2) as V3 };
  if (m.size > 3) m.delete(m.keys().next().value!); m.set(key, w); return w;
}
export type Seated = Pick<NonNullable<FileRef['from']>, 'rot' | 'size' | 'pos'>;
/** What the size, place and turn sliders do to a point. `by` is the wider, longer, deeper of the Fit page. */
export function moved(w: Worn, f: Seated, by: { w?: number; l?: number; d?: number } = {}): { p: (v: V3) => V3; n: (v: V3) => V3 } {
  const R = TURNS[f.rot] ?? TURNS[0], n = (v: V3): V3 => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
  const k = [by.w ?? 1, by.l ?? 1, by.d ?? 1];
  return { n: (v) => { const q = n(v).map((x, i) => x / k[i]) as V3, h = Math.hypot(...q) || 1; return [q[0] / h, q[1] / h, q[2] / h]; }, p: (v) => { const q = n([v[0] - w.mid[0], v[1] - w.mid[1], v[2] - w.mid[2]]); return [q[0] * f.size * k[0] + w.mid[0] + f.pos[0], q[1] * f.size * k[1] + w.mid[1] + f.pos[1], q[2] * f.size * k[2] + w.mid[2] + f.pos[2]]; } };
}
export const skinOf = (f?: FileRef) => (f?.from?.look ? getSkin(f.from.id) : undefined);
/** On screen only: the print shape has not been made yet. */
export const unmade = (f?: FileRef) => !!f?.from?.look && f.id === f.from.id;
