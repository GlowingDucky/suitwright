import * as THREE from 'three';

/** One material of a brought-along character. Pictures stay compressed until something is drawn with them. */
export interface SkinMat { id: string; name: string; colour?: Blob; normal?: Blob; /** Red: shade in the creases, green: roughness, blue: metal. */ orm?: Blob; glow?: Blob; tint: [number, number, number]; rough: number; metal: number; shine: [number, number, number]; double: boolean; /** Holes in the colour picture, as in mesh or torn edges. */ cut: boolean; bump: number }
const all = new Map<string, SkinMat>(), live = new Map<string, THREE.MeshStandardMaterial>(), pics = new WeakMap<Blob, Promise<THREE.Texture | null>>(), hear = new Set<() => void>();
export const getSkinMat = (id: string) => all.get(id);
export function addSkinMat(m: SkinMat) { all.set(m.id, m); for (const k of [m.id, `${m.id}-`]) { const l = live.get(k); if (l) fill(l, m); } }
/** Called whenever a picture has arrived and the view should be drawn again. */
export function onSkin(f: () => void) { hear.add(f); return () => { hear.delete(f); }; }

const queue: (() => void)[] = []; let busy = 0;
/** Three pictures at a time: decoding all of them together can exhaust a phone. */
const turn = async <T>(f: () => Promise<T>): Promise<T> => { if (busy >= 3) await new Promise<void>((ok) => queue.push(ok)); busy++; try { return await f(); } finally { busy--; queue.shift()?.(); } };
const picture = (b: Blob, colour: boolean) => { let p = pics.get(b); if (!p) pics.set(b, (p = turn(async () => { try { const t = new THREE.Texture(await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (colour) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; } catch { return null; } }))); return p; };
function fill(l: THREE.MeshStandardMaterial, m: SkinMat) {
  if (m.colour && !l.map) l.color.set(0x59625f); else l.color.setRGB(...m.tint); // Until its pictures are in, a piece is plain and dull. Without the glow picture all of it would light up.
  l.roughness = m.orm ? (l.roughnessMap ? 1 : 0.8) : m.rough; l.metalness = m.orm ? (l.metalnessMap ? 1 : 0) : m.metal; if (m.glow && !l.emissiveMap) l.emissive.set(0); else l.emissive.setRGB(...m.shine); l.side = THREE.DoubleSide; l.alphaTest = m.cut ? 0.4 : 0; l.normalScale.set(m.bump, -m.bump); // these pictures count downwards, the shader counts up
 
  const set = (b: Blob | undefined, colour: boolean, f: (t: THREE.Texture) => void) => { if (b) void picture(b, colour).then((t) => { if (t) { f(t); l.needsUpdate = true; for (const h of hear) h(); } }); };
  set(m.colour, true, (t) => { l.map = t; l.color.setRGB(...m.tint); }); set(m.normal, false, (t) => { l.normalMap = t; }); set(m.orm, false, (t) => { l.roughnessMap = l.metalnessMap = l.aoMap = t; l.roughness = l.metalness = 1; }); set(m.glow, true, (t) => { l.emissiveMap = t; l.emissive.setRGB(...m.shine); });
}
/** A material of one's own, for a view that marks or fades single pieces. */
export function freshSkin(id: string): THREE.MeshStandardMaterial { const l = new THREE.MeshStandardMaterial({ color: 0x8a8f8c, roughness: 0.7 }), m = all.get(id); if (m) fill(l, m); return l; }
/** The shared material, or its dark twin for pieces that are not the subject right now. */
export function skinMaterial(id: string, dim = false): THREE.MeshStandardMaterial {
  const k = dim ? `${id}-` : id; let l = live.get(k); if (!l) { live.set(k, (l = freshSkin(id))); if (dim) l.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = mix(vec3(dot(outgoingLight, vec3(.3, .59, .11))), outgoingLight, .35) * .38 + vec3(.004, .03, .027);\n#include <opaque_fragment>'); }; if (dim) l.customProgramCacheKey = () => 'dim'; } return l;
}
