import { unzipSync } from 'fflate';

/** What someone dropped: one model, and the loose pictures that belong to it. */
export interface Pack { model: File; pics: Map<string, Blob>; more: File[] }
const MODEL = ['glb', 'gltf', 'fbx', 'obj', 'dae', '3mf', 'stl', 'ply', 'blend'], PIC: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', tga: 'image/x-tga', bmp: 'image/bmp' };
export const extOf = (n: string) => n.split('.').pop()!.toLowerCase();
const base = (n: string) => n.split(/[\\/]/).pop()!, fine = (n: string) => !/(^|\/)(\.|__MACOSX)/.test(n);

/** Model sites hand out a zip with the model in one folder and its pictures in another. This opens both, and loose files too. */
export async function unpack(files: File[]): Promise<{ packs: Pack[]; rest: File[] }> {
  const rest: File[] = [], packs: Pack[] = [], loose = new Map<string, Blob>(); let title = '';
  const open = async (buf: Uint8Array, name: string): Promise<File[]> => {
    let z: Record<string, Uint8Array>; try { z = unzipSync(buf, { filter: (f) => fine(f.name) && f.originalSize < 6e8 && (MODEL.includes(extOf(f.name)) || extOf(f.name) in PIC || ['zip', 'mtl', 'bin'].includes(extOf(f.name))) }); } catch { throw new Error(`${name} is not a zip file that can be opened.`); }
    const out: File[] = []; for (const [k, v] of Object.entries(z)) { if (!v.length) continue; if (extOf(k) === 'zip') out.push(...(await open(v, base(k)))); else out.push(new File([v as BlobPart], base(k), { type: PIC[extOf(k)] ?? '' })); } return out;
  };
  for (const f of files) {
    if (extOf(f.name) !== 'zip') { rest.push(f); continue; }
    const inside = await open(new Uint8Array(await f.arrayBuffer()), f.name), models = inside.filter((q) => MODEL.includes(extOf(q.name))), pics = new Map(inside.filter((q) => !MODEL.includes(extOf(q.name))).map((q) => [q.name, q as Blob]));
    if (!models.length) throw new Error(`There is no 3D model in ${f.name}.`); title = f.name.replace(/\.zip$/i, '').replace(/^[0-9a-f]{8}-/, '');
    const rank = (q: File) => ['glb', 'gltf', 'fbx', 'dae', 'obj'].indexOf(extOf(q.name)), rich = models.filter((q) => rank(q) >= 0).sort((a, b) => rank(a) - rank(b));
    // The file inside is often just called "scene" or "model", so the name of the zip says more.
    if (rich.length) packs.push({ model: new File([rich[0]], `${title}.${extOf(rich[0].name)}`), pics, more: rich.slice(1) }); else { const blend = models.find((q) => extOf(q.name) === 'blend'); if (blend) throw new Error(BLEND); rest.push(...models); }
  }
  for (let i = rest.length - 1; i >= 0; i--) if (extOf(rest[i].name) in PIC || ['bin', 'mtl'].includes(extOf(rest[i].name))) loose.set(rest[i].name, rest.splice(i, 1)[0]);
  if (rest.some((f) => extOf(f.name) === 'blend')) throw new Error(BLEND);
  for (let i = rest.length - 1; i >= 0; i--) if (['gltf', 'fbx', 'dae'].includes(extOf(rest[i].name)) || (loose.size && extOf(rest[i].name) === 'obj')) packs.push({ model: rest.splice(i, 1)[0], pics: loose, more: [] });
  return { packs, rest };
}
const BLEND = 'This is a Blender file, which only Blender can open. In Blender choose File, Export, glTF 2.0, keep the format on glTF Binary, and drop the .glb here.';

export type Role = 'colour' | 'normal' | 'rough' | 'metal' | 'orm' | 'gloss' | 'ao' | 'glow' | 'alpha' | 'height' | 'spec';
const ROLE: [Role, RegExp][] = [
  ['rough', /@channels=g\b|rough(ness)?|\brgh\b/], ['metal', /@channels=b\b|metal(lic|ness|lness)?|\bmtl\b/], ['orm', /\b(orm|arm|rma|mrao)\b|occlusionrough|metallicrough/], ['normal', /normal(map|gl|dx|opengl|directx)?|\bnorm\b|\bnrm\b|\bnor\b|\bn\b|\bbump\b/], ['ao', /\bao\b|occlusion|ambient/], ['glow', /emi(s|ssive|ssion|t)?\b|glow|illum|\bself/], ['alpha', /opacity|alpha|transparen|\bmask map\b/], ['height', /height|displace|\bdisp\b/], ['gloss', /gloss|smooth/], ['spec', /spec(ular)?/], ['colour', /diff(use)?|albedo|base ?colou?r|\bcolou?r\b|\bcol\b|\bbc\b|\bd\b/],
];
const split = (n: string) => n.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2').replace(/(\d)(\p{L})/gu, '$1 $2').toLowerCase();
/** What a picture holds, read from its name, and the words left over that say where it belongs. */
export function roleOf(file: string): { role: Role | null; words: string[] } {
  let s = split(file.replace(/(\.(png|jpe?g|webp|tga|bmp|dds|tif+))+$/i, '')).replace(/[^\p{L}\d@=]+/gu, ' ').trim(), role: Role | null = null;
  for (const [r, w] of ROLE) if (w.test(s)) { role = r; s = s.replace(w, ' '); break; }
  return { role, words: s.split(/[ @=]+/).filter((w) => w && !['t', 'm', 'tex', 'texture', 'map', 'mat', 'material', 'channels', '2', '4', 'k', 'png', 'tga', 'jpg', 'embedded', 'gltf'].includes(w)) };
}
/**
 * Works out which pictures belong to which material when the file itself does not say. Words that both names share count,
 * rare words more, and a picture nobody has taken yet goes before one that is already in use.
 */
export function matchPictures(mats: string[], pics: string[]): Partial<Record<Role, string>>[] {
  const P = pics.filter((p) => !/internal_ground|ground_ao/.test(p)).map((n) => ({ n, ...roleOf(n) })), M = mats.map((n) => roleOf(n.replace(/\.\d+$/, '')).words.concat(roleOf(n).role === 'alpha' ? ['alpha'] : [])), stems = new Map<string, Partial<Record<Role, string>>>();
  for (const p of P) { const k = p.words.join(' '), s = stems.get(k) ?? {}; s[p.role ?? 'colour'] ??= p.n; stems.set(k, s); }
  const sets = [...stems].map(([k, s]) => ({ words: k.split(' ').filter(Boolean), s, used: 0 })), coloured = sets.filter((q) => q.s.colour), pool = coloured.length ? coloured : sets, often = (w: string) => pool.filter((q) => q.words.includes(w)).length || 1;
  const score = (m: string[], q: (typeof sets)[0]) => { let a = 0; for (const w of new Set(m)) if (q.words.includes(w)) a += (/^\d+$/.test(w) ? 1.2 : 1) / Math.sqrt(often(w)); else if (w.length > 3 && q.words.some((x) => x.length > 3 && (x.startsWith(w) || w.startsWith(x)))) a += 0.7 / Math.sqrt(often(w)); return a; };
  const out: Partial<Record<Role, string>>[] = mats.map(() => ({})), order = M.map((m, i) => ({ i, best: Math.max(0, ...pool.map((q) => score(m, q))) })).sort((a, b) => b.best - a.best);
  for (const { i } of order) {
    let top: (typeof sets)[0] | null = null, v = 0.05; for (const q of pool) { const s = score(M[i], q) - Math.min(0.24, q.used * 0.12); if (s > v) { v = s; top = q; } }
    top ??= pool.length === 1 ? pool[0] : null; if (!top) continue; top.used++; out[i] = { ...top.s };
    // Pictures of the same family under a slightly different name, such as one shared opacity map.
    for (const q of sets) if (q !== top) for (const [r, n] of Object.entries(q.s) as [Role, string][]) if (r !== 'colour' && !out[i][r] && (r !== 'alpha' || M[i].includes('alpha')) && (q.words.length === 0 || sets.length === 1 || !coloured.includes(q) && (pool.length === 1 || q.words.every((w) => top!.words.includes(w))))) out[i][r] = n;
  }
  return out;
}
/** Some programs paint the green of a relief picture upside down. The right way round, the slopes add up to a real surface. */
export function greenDown(d: Uint8ClampedArray, w: number, h: number): boolean {
  let gl = 0, dx = 0; const at = (x: number, y: number, k: number) => (d[(y * w + x) * 4 + k] - 128) / 127;
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    if (d[(y * w + x) * 4 + 3] < 128) continue; const py = -(at(x, y - 1, 0) - at(x, y + 1, 0)), qx = -(at(x + 1, y, 1) - at(x - 1, y, 1)), a = py - qx, b = py + qx; if (Math.abs(py) + Math.abs(qx) > 1.2) continue; gl += a * a; dx += b * b;
  }
  return dx < gl * 0.93;
}
