import * as THREE from 'three';
import type { SkinMat } from '../three/skinmat';
import { extOf, greenDown, matchPictures, type Pack, type Role } from './pack';
/** Reads a phone or desktop scan. Loaders are fetched only when someone uses one. */
export async function readMesh(f: File, colours = false): Promise<{ pos: Float32Array; idx: Uint32Array | null; rgb?: Uint8Array }> {
  const ext = f.name.split('.').pop()?.toLowerCase(), buf = await f.arrayBuffer();
  let root: THREE.Object3D | THREE.BufferGeometry, paint: Glb['paint'] = async () => null;
  if (ext === 'stl') root = new (await import('three/examples/jsm/loaders/STLLoader.js')).STLLoader().parse(buf);
  else if (ext === 'ply') root = new (await import('three/examples/jsm/loaders/PLYLoader.js')).PLYLoader().parse(buf);
  else if (ext === 'obj') root = new (await import('three/examples/jsm/loaders/OBJLoader.js')).OBJLoader().parse(new TextDecoder().decode(buf));
  else if (ext === 'glb' || ext === 'gltf') {
    const g = await openGlb(buf); root = g.scene; paint = g.paint;
  } else if (ext === '3mf') root = new (await import('three/examples/jsm/loaders/3MFLoader.js')).ThreeMFLoader().parse(buf);
  else throw new Error(`Cannot read .${ext} files. Use STL, OBJ, 3MF, PLY, GLB, FBX or a zip from a model site.`);
  const out: { p: Float32Array; c: Uint8Array | null }[] = [];
  const add = async (g: THREE.BufferGeometry, m?: THREE.Matrix4, mat?: THREE.MeshStandardMaterial) => {
    const src = g.getAttribute('position'), ix = g.index, n = ix ? ix.count : src.count, p = new Float32Array(n * 3), v = new THREE.Vector3(), look = colours && ext === 'glb' ? colourOf(g, await paint(mat)) : null, c = look && new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) { const k = ix ? ix.getX(i) : i; v.fromBufferAttribute(src, k); if (m) v.applyMatrix4(m); p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = v.z; if (c) look!(k, c, i * 3); }
    out.push({ p, c });
  };
  if (root instanceof THREE.BufferGeometry) { if (ext === 'ply' && !root.index) throw new Error('This PLY holds only points. Export it as a mesh.'); await add(root); } else { root.updateMatrixWorld(true); const l: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) l.push(o as THREE.Mesh); }); for (const m of l) await add(m.geometry, m.matrixWorld, matOf(m)); }
  const n = out.reduce((a, q) => a + q.p.length, 0), pos = new Float32Array(n), rgb = out.some((q) => q.c) ? new Uint8Array(n).fill(128) : undefined;
  let o = 0; for (const q of out) { pos.set(q.p, o); if (q.c) rgb!.set(q.c, o); o += q.p.length; }
  if (n < 900) throw new Error('There is no usable surface in this file.');
  return thin(pos, rgb);
}

const PLAIN: SkinMat = { id: '', name: '', tint: [0.6, 0.6, 0.6], rough: 0.7, metal: 0, shine: [0, 0, 0], double: true, cut: false, bump: 1 };
const matOf = (m: THREE.Mesh) => (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
interface Paint { d: Uint8ClampedArray; w: number; h: number; uv: string; at: [number, number, number, number]; tint: number[] }
export interface Glb { scene: THREE.Object3D; paint: (m?: THREE.Material) => Promise<Paint | null>; /** The whole look of a material, pictures brought down to `px` on their longest side. */ skin: (m: THREE.Material | undefined, id: string, px: number, all: boolean) => Promise<SkinMat>; /** Which corner coordinates its pictures use, and how they are shifted. */ map: (m?: THREE.Material) => { uv: string; at: Paint['at'] }; credit: { author?: string; license?: string; source?: string; title?: string } }
/**
 * Opens a GLB for its shape and its main colours. A game character can carry eighty large pictures for shine and bumps,
 * enough to run a phone out of memory, so they are taken out first and the colour pictures are read one at a time.
 */
export async function openGlb(buf: ArrayBuffer): Promise<Glb> {
  const l = new (await import('three/examples/jsm/loaders/GLTFLoader.js')).GLTFLoader(); l.setMeshoptDecoder((await import('three/examples/jsm/libs/meshopt_decoder.module.js')).MeshoptDecoder); // generators pack their files this way
  const bad = (e: unknown): never => { throw new Error(/draco|ktx|decoder/i.test(String(e)) ? 'This GLB is packed in a way that cannot be opened here. Download it again as STL or OBJ.' : 'This GLB cannot be read. Download it again, or use STL or OBJ.'); };
  const v = new DataView(buf); if (buf.byteLength < 28 || v.getUint32(0, true) !== 0x46546c67) return { scene: (await l.parseAsync(buf, '').catch(bad)).scene, paint: async () => null, skin: async (m, id) => ({ ...PLAIN, id, name: m?.name ?? '' }), map: () => ({ uv: 'uv', at: [0, 0, 1, 1] }), credit: {} };
  let j: any; const n = v.getUint32(12, true); try { j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))); } catch (e) { bad(e); }
  const bin = new Uint8Array(buf, Math.min(buf.byteLength, 28 + n)), mats: any[] = j.materials ?? [], tex: any[] = j.textures ?? [], imgs: any[] = j.images ?? [], views: any[] = j.bufferViews ?? [];
  const look = mats.map((m) => { const p = m.pbrMetallicRoughness ?? {}, q = p.baseColorTexture ?? m.extensions?.KHR_materials_pbrSpecularGlossiness?.diffuseTexture, t = q && tex[q.index], im = t && imgs[t.source ?? t.extensions?.EXT_texture_webp?.source], x = q?.extensions?.KHR_texture_transform ?? {}; return { im, uv: x.texCoord ?? q?.texCoord ?? 0, at: [x.offset?.[0] ?? 0, x.offset?.[1] ?? 0, x.scale?.[0] ?? 1, x.scale?.[1] ?? 1] as Paint['at'], tint: (p.baseColorFactor ?? [1, 1, 1]) as number[] }; });
  const plain = (e?: string[]) => e?.filter((q) => !/texture|material/i.test(q)); j.materials = mats.map((m, i) => ({ name: m.name, doubleSided: m.doubleSided, extras: { paint: i } })); delete j.textures; delete j.images; delete j.samplers; delete j.animations; j.extensionsUsed = plain(j.extensionsUsed); j.extensionsRequired = plain(j.extensionsRequired); for (const m of j.meshes ?? []) for (const p of m.primitives ?? []) if (p.extensions) delete p.extensions.KHR_materials_variants;
  let text = new TextEncoder().encode(JSON.stringify(j)); if (text.length % 4) { const t = new Uint8Array(text.length + 4 - (text.length % 4)).fill(32); t.set(text); text = t; }
  const out = new Uint8Array(28 + text.length + bin.length), w = new DataView(out.buffer); w.setUint32(0, 0x46546c67, true); w.setUint32(4, 2, true); w.setUint32(8, out.length, true); w.setUint32(12, text.length, true); w.setUint32(16, 0x4e4f534a, true); out.set(text, 20); w.setUint32(20 + text.length, bin.length, true); w.setUint32(24 + text.length, 0x004e4942, true); out.set(bin, 28 + text.length);
  const scene = (await l.parseAsync(bin.length ? out.buffer : out.buffer.slice(0, 20 + text.length), '').catch(bad)).scene; let last: { i: number; p: Paint | null } | null = null;
  const paint = async (m?: THREE.Material): Promise<Paint | null> => {
    const i = m?.userData.paint as number | undefined, q = i === undefined ? undefined : look[i]; if (i === undefined || !q) return null; if (last?.i === i) return last.p;
    let p: Paint | null = null; const b = q.im?.bufferView !== undefined ? views[q.im.bufferView] : null, srgb = q.tint.map((c) => Math.pow(Math.max(0, c), 1 / 2.2));
    if (b) try { const k0 = await createImageBitmap(new Blob([bin.slice(b.byteOffset ?? 0, (b.byteOffset ?? 0) + b.byteLength)], { type: q.im.mimeType ?? 'image/png' })), k = Math.min(1, 2048 / Math.max(k0.width, k0.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(k0.width * k)); c.height = Math.max(1, Math.round(k0.height * k)); const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(k0, 0, 0, c.width, c.height); k0.close(); p = { d: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, uv: q.uv ? `uv${q.uv}` : 'uv', at: q.at, tint: srgb }; c.width = c.height = 0; } catch { /* a picture this browser cannot show */ }
    p ??= q.tint.some((c) => c < 0.999) ? { d: new Uint8ClampedArray([255, 255, 255, 255]), w: 1, h: 1, uv: '', at: [0, 0, 1, 1], tint: srgb } : null; last = { i, p }; return p;
  };
  const orig = mats.map((m) => ({ ...m })), image = (q: any) => { const t = q && tex[q.index], im = t && imgs[t.source ?? t.extensions?.EXT_texture_webp?.source]; return im?.bufferView !== undefined ? im : null; };
  const open = (im: any) => { const b = views[im.bufferView]; return createImageBitmap(new Blob([bin.slice(b.byteOffset ?? 0, (b.byteOffset ?? 0) + b.byteLength)], { type: im.mimeType ?? 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); };
  const canvas = async (im: any, px: number) => { const k0 = await open(im), k = Math.min(1, px / Math.max(k0.width, k0.height)), c = document.createElement('canvas'); c.width = Math.max(4, Math.round(k0.width * k)); c.height = Math.max(4, Math.round(k0.height * k)); const x = c.getContext('2d', { willReadFrequently: false })!; x.imageSmoothingQuality = 'high'; x.drawImage(k0, 0, 0, c.width, c.height); k0.close(); return { c, x }; };
  const pack = (c: HTMLCanvasElement, q: number) => new Promise<Blob | undefined>((ok) => c.toBlob((b) => { c.width = c.height = 0; ok(b ?? undefined); }, 'image/webp', q)), quiet = async <T,>(f: () => Promise<T>) => { try { return await f(); } catch { return undefined; } }; // a picture this browser cannot show is left out
  const skin: Glb['skin'] = async (mt, id, px, full) => {
    const i = mt?.userData.paint as number | undefined, m = i === undefined ? undefined : orig[i]; if (!m) return { ...PLAIN, id, name: mt?.name ?? '' };
    const p = m.pbrMetallicRoughness ?? {}, base = image(p.baseColorTexture ?? m.extensions?.KHR_materials_pbrSpecularGlossiness?.diffuseTexture), mr = image(p.metallicRoughnessTexture), ao = image(m.occlusionTexture), nm = image(m.normalTexture), em = image(m.emissiveTexture), f = p.baseColorFactor ?? [1, 1, 1], out: SkinMat = { ...PLAIN, id, name: m.name ?? '', tint: [f[0], f[1], f[2]], rough: p.roughnessFactor ?? 1, metal: p.metallicFactor ?? (mr ? 1 : 0), double: !!m.doubleSided, cut: m.alphaMode === 'MASK' || m.alphaMode === 'BLEND', bump: m.normalTexture?.scale ?? 1, shine: em || m.emissiveFactor ? (m.emissiveFactor ?? [0, 0, 0]) : [0, 0, 0] };
    if (base) out.colour = await quiet(async () => pack((await canvas(base, px)).c, 0.9)); if (!full) return out;
    if (nm) out.normal = await quiet(async () => pack((await canvas(nm, px)).c, 0.94));
    if (mr) out.orm = await quiet(async () => { // creases, roughness and metal in one picture
      const { c, x } = await canvas(mr, px / 2), d = x.getImageData(0, 0, c.width, c.height), a = ao && ao !== mr ? await quiet(async () => { const q = await open(ao), z = document.createElement('canvas'); z.width = c.width; z.height = c.height; const y = z.getContext('2d')!; y.drawImage(q, 0, 0, c.width, c.height); q.close(); return y.getImageData(0, 0, c.width, c.height).data; }) : undefined, rf = p.roughnessFactor ?? 1, mf = p.metallicFactor ?? 1; for (let k = 0; k < d.data.length; k += 4) { d.data[k] = a ? a[k] : ao ? d.data[k] : 255; d.data[k + 1] *= rf; d.data[k + 2] *= mf; d.data[k + 3] = 255; } x.putImageData(d, 0, 0); return pack(c, 0.9);
    });
    if (em) out.glow = await quiet(async () => pack((await canvas(em, px / 2)).c, 0.88)); return out;
  };
  return { scene, paint, skin, map: (m) => { const q = m?.userData.paint === undefined ? undefined : look[m.userData.paint as number]; return { uv: q?.uv ? `uv${q.uv}` : 'uv', at: q?.at ?? [0, 0, 1, 1] }; }, credit: j.asset?.extras ?? {} };
}
/** Opens any kind of model that can carry a whole character. */
export async function openModel(p: Pack): Promise<Glb> {
  const ext = extOf(p.model.name), buf = await p.model.arrayBuffer();
  if (ext === 'glb') return openGlb(buf);
  if (ext === 'gltf') return openGlb(await gltfToGlb(new TextDecoder().decode(buf), p.pics));
  const seen = new Map<string, Blob>(), fake = new THREE.Loader(), man = new THREE.LoadingManager(); (fake as any).load = (url: string) => { const t = new THREE.Texture(); t.userData.url = url; return t; }; man.addHandler(/./, fake); // pictures are fetched by us, not by the loader
  let scene: THREE.Object3D; const mtl = new Map<string, Partial<Record<Role, string>> & { tint?: [number, number, number] }>();
  if (ext === 'fbx') {
    const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js'), keep = URL.createObjectURL; URL.createObjectURL = (b: Blob | MediaSource) => { const u = keep.call(URL, b); if (b instanceof Blob) seen.set(u, b); return u; };
    try { scene = new FBXLoader(man).parse(buf, ''); } catch { throw new Error('This FBX cannot be read. Only FBX 7.0 (2011) and later work. Open it in Blender and export it as .glb.'); } finally { URL.createObjectURL = keep; }
  } else if (ext === 'dae') { const c = new (await import('three/examples/jsm/loaders/ColladaLoader.js')).ColladaLoader(man).parse(new TextDecoder().decode(buf), ''); if (!c?.scene) throw new Error('This DAE cannot be read.'); scene = c.scene; } else {
    scene = new (await import('three/examples/jsm/loaders/OBJLoader.js')).OBJLoader().parse(new TextDecoder().decode(buf)); let cur: any = null;
    for (const [n, b] of p.pics) if (extOf(n) === 'mtl') for (const line of (await b.text()).split(/\r?\n/)) { const [k, ...v] = line.trim().split(/\s+/), file = v[v.length - 1]?.split(/[\\/]/).pop(); if (k === 'newmtl') mtl.set(v.join(' '), (cur = {})); else if (cur && file) { if (/^map_kd$/i.test(k)) cur.colour = file; else if (/^(map_bump|bump|norm)$/i.test(k)) cur.normal = file; else if (/^map_pr$/i.test(k)) cur.rough = file; else if (/^map_pm$/i.test(k)) cur.metal = file; else if (/^map_ke$/i.test(k)) cur.glow = file; else if (/^map_d$/i.test(k)) cur.alpha = file; else if (/^kd$/i.test(k)) cur.tint = v.slice(0, 3).map(Number); } }
  }
  const names = [...p.pics.keys()].filter((n) => !['mtl', 'bin'].includes(extOf(n))), mats: THREE.Material[] = []; scene.traverse((o) => { const m = (o as THREE.Mesh).material; if ((o as THREE.Mesh).isMesh) for (const q of Array.isArray(m) ? m : [m]) if (q && !mats.includes(q)) mats.push(q); });
  const guess = matchPictures(mats.map((m) => m.name), names), low = new Map(names.map((n) => [n.toLowerCase(), n])), stem = (n: string) => n.toLowerCase().replace(/(\.(png|jpe?g|webp|tga|bmp|dds|tif+))+$/i, ''), byStem = new Map(names.map((n) => [stem(n), n]));
  const find = (n?: string): Blob | undefined => { if (!n) return; if (seen.has(n)) return seen.get(n); const q = decodeURIComponent(n).split(/[\\/]/).pop()!; return p.pics.get(low.get(q.toLowerCase()) ?? byStem.get(stem(q)) ?? ''); };
  const got = mats.map((m, i) => { const x = m as THREE.MeshPhongMaterial, url = (t?: THREE.Texture | null) => find(t?.userData.url as string | undefined), own = mtl.get(m.name) ?? {}, g = guess[i], b: Partial<Record<Role, Blob>> = {}; for (const r of ['colour', 'normal', 'rough', 'metal', 'orm', 'gloss', 'ao', 'glow', 'alpha'] as Role[]) { const f = find(own[r]) ?? (r === 'colour' ? url(x.map) : r === 'normal' ? url(x.normalMap) ?? url(x.bumpMap) : r === 'glow' ? url(x.emissiveMap) : r === 'alpha' ? url(x.alphaMap) : undefined) ?? find(g[r]); if (f) b[r] = f; } return { b, tint: own.tint ?? (x.color ? [x.color.r, x.color.g, x.color.b] : [0.6, 0.6, 0.6]) as [number, number, number] }; });
  const decode = async (b: Blob): Promise<ImageBitmap> => { if (b.type !== 'image/x-tga') return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const t = new (await import('three/examples/jsm/loaders/TGALoader.js')).TGALoader().parse(await b.arrayBuffer()) as { data: Uint8Array; width: number; height: number }; return createImageBitmap(new ImageData(new Uint8ClampedArray(t.data), t.width, t.height)); };
  const draw = async (b: Blob, px: number, w = 0, h = 0) => { const k0 = await decode(b), k = Math.min(1, px / Math.max(k0.width, k0.height)), c = document.createElement('canvas'); c.width = w || Math.max(4, Math.round(k0.width * k)); c.height = h || Math.max(4, Math.round(k0.height * k)); const x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; x.drawImage(k0, 0, 0, c.width, c.height); k0.close(); return { c, x, d: x.getImageData(0, 0, c.width, c.height) }; };
  const pack = (c: HTMLCanvasElement, q: number) => new Promise<Blob | undefined>((ok) => c.toBlob((b) => { c.width = c.height = 0; ok(b ?? undefined); }, 'image/webp', q)), quiet = async <T,>(f: () => Promise<T>) => { try { return await f(); } catch { return undefined; } };
  const skin: Glb['skin'] = async (mt, id, px, full) => {
    const i = mats.indexOf(mt as THREE.Material), g = got[i]; if (!g) return { ...PLAIN, id, name: mt?.name ?? '' }; const b = g.b, any = !!(b.rough || b.gloss || b.metal || b.orm), out: SkinMat = { ...PLAIN, id, name: mt!.name, tint: b.colour ? [1, 1, 1] : g.tint, rough: 0.62, metal: 0, cut: false, bump: 1 };
    if (b.colour) out.colour = await quiet(async () => { const q = await draw(b.colour!, px); if (b.alpha) { const a = (await draw(b.alpha, px, q.c.width, q.c.height)).d.data; for (let k = 0; k < a.length; k += 4) q.d.data[k + 3] = a[k]; q.x.putImageData(q.d, 0, 0); } let holes = 0; for (let k = 3; k < q.d.data.length; k += 64) if (q.d.data[k] < 100) holes++; out.cut = !!b.alpha || holes > q.d.data.length / 64 / 300; return pack(q.c, 0.9); });
    if (!full) return out;
    if (b.normal) out.normal = await quiet(async () => { const q = await draw(b.normal!, px), n = q.d.data, down = greenDown(n, q.c.width, q.c.height); let flat = 0; for (let k = 0; k < n.length; k += 256) if (Math.abs(n[k] - n[k + 1]) + Math.abs(n[k] - n[k + 2]) < 6) flat++; if (flat > n.length / 256 * 0.9) return undefined; if (down) { for (let k = 0; k < n.length; k += 4) n[k + 1] = 255 - n[k + 1]; q.x.putImageData(q.d, 0, 0); } return pack(q.c, 0.94); });
    if (any) out.orm = await quiet(async () => { const lead = b.orm ?? b.rough ?? b.gloss ?? b.metal!, q = await draw(lead, px / 2), W = q.c.width, H = q.c.height, d = q.d.data, get = async (f?: Blob) => (f ? (await draw(f, px / 2, W, H)).d.data : null), r = b.orm ? null : await get(b.rough), gl = b.orm || r ? null : await get(b.gloss), me = b.orm ? null : await get(b.metal), ao = await get(b.ao); for (let k = 0; k < d.length; k += 4) { d[k] = ao ? ao[k] : b.orm ? d[k] : 255; if (!b.orm) { d[k + 1] = r ? r[k] : gl ? 255 - gl[k] : 150; d[k + 2] = me ? me[k] : 0; } d[k + 3] = 255; } q.x.putImageData(q.d, 0, 0); return pack(q.c, 0.9); });
    else if (b.colour) out.orm = await quiet(async () => { // Older games paint shine and shadow into the colour. Bright, grey spots read as bare metal, dark ones as dull dirt.
      const q = await draw(b.colour!, px / 2), d = q.d.data; for (let k = 0; k < d.length; k += 4) { const hi = Math.max(d[k], d[k + 1], d[k + 2]), lo = Math.min(d[k], d[k + 1], d[k + 2]), sat = hi ? (hi - lo) / hi : 0, m = hi / 255; d[k] = 255; d[k + 1] = 255 * Math.min(0.92, Math.max(0.36, 0.86 - m * 0.6 + sat * 0.16)); d[k + 2] = 255 * Math.min(0.75, Math.max(0, (m - 0.16) * 2.2) * Math.max(0, 1 - sat * 1.5)); d[k + 3] = 255; } q.x.putImageData(q.d, 0, 0); return pack(q.c, 0.88); });
    if (b.glow) { out.glow = await quiet(async () => pack((await draw(b.glow!, px / 2)).c, 0.88)); out.shine = [1, 1, 1]; } return out;
  };
  return { scene, paint: async () => null, skin, map: () => ({ uv: 'uv', at: [0, 1, 1, -1] }), credit: {} };
}
/** A .gltf keeps its shapes and pictures in files next to it. This puts everything into one. */
async function gltfToGlb(text: string, pics: Map<string, Blob>): Promise<ArrayBuffer> {
  const j = JSON.parse(text), parts: Uint8Array[] = []; let at = 0; const low = new Map([...pics].map(([k, v]) => [k.toLowerCase(), v])), take = async (uri: string): Promise<Uint8Array> => { if (uri.startsWith('data:')) { const s = atob(uri.slice(uri.indexOf(',') + 1)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); } const b = low.get(decodeURIComponent(uri).split('/').pop()!.toLowerCase()); if (!b) throw new Error(`This model needs the file ${uri} next to it. Drop the whole zip instead.`); return new Uint8Array(await b.arrayBuffer()); };
  const add = (b: Uint8Array) => { const o = at; parts.push(b); at += b.length; if (at % 4) { parts.push(new Uint8Array(4 - (at % 4))); at += 4 - (at % 4); } return o; };
  const from: number[] = []; for (const b of j.buffers ?? []) from.push(add(await take(b.uri))); for (const v of j.bufferViews ?? []) { v.byteOffset = (v.byteOffset ?? 0) + from[v.buffer]; v.buffer = 0; }
  for (const im of j.images ?? []) if (im.uri) { try { const b = await take(im.uri), o = add(b); (j.bufferViews ??= []).push({ buffer: 0, byteOffset: o, byteLength: b.length }); im.bufferView = j.bufferViews.length - 1; im.mimeType ??= /\.png$|image\/png/i.test(im.uri.slice(0, 200)) ? 'image/png' : 'image/jpeg'; } catch { /* shown without this picture */ } delete im.uri; }
  j.buffers = [{ byteLength: at }]; let head = new TextEncoder().encode(JSON.stringify(j)); if (head.length % 4) { const t = new Uint8Array(head.length + 4 - (head.length % 4)).fill(32); t.set(head); head = t; }
  const out = new Uint8Array(28 + head.length + at), w = new DataView(out.buffer); w.setUint32(0, 0x46546c67, true); w.setUint32(4, 2, true); w.setUint32(8, out.length, true); w.setUint32(12, head.length, true); w.setUint32(16, 0x4e4f534a, true); out.set(head, 20); w.setUint32(20 + head.length, at, true); w.setUint32(24 + head.length, 0x004e4942, true); let o = 28 + head.length; for (const q of parts) { out.set(q, o); o += q.length; } return out.buffer;
}
export type Look = (v: number, out: Uint8Array, at: number) => void;
export const pick = (p: Paint, u: number, v: number, o: Uint8Array, at: number) => { const wrap = (t: number, s: number) => { const q = Math.floor((t - Math.floor(t)) * s); return Math.min(s - 1, Math.max(0, q)); }, i = (wrap(v * p.at[3] + p.at[1], p.h) * p.w + wrap(u * p.at[2] + p.at[0], p.w)) * 4; for (let k = 0; k < 3; k++) o[at + k] = p.d[i + k] * (p.tint[k] ?? 1); };
/** Reads the painted colour at a point: from the picture on the model, from colours stored per point, or the plain material. */
function colourOf(g: THREE.BufferGeometry, p: Paint | null): Look | null {
  const uv = p && (g.getAttribute(p.uv) ?? g.getAttribute('uv')), col = g.getAttribute('color'), q = new THREE.Color();
  if (p && uv) return (v, o, at) => pick(p, uv.getX(v), uv.getY(v), o, at);
  if (col) return (v, o, at) => { q.setRGB(col.getX(v), col.getY(v), col.getZ(v)).convertLinearToSRGB(); o[at] = q.r * 255; o[at + 1] = q.g * 255; o[at + 2] = q.b * 255; };
  return p ? (_, o, at) => pick(p, 0, 0, o, at) : null;
}

const MOST = 2_000_000;
/** Files of many millions of triangles hold more than a nozzle can print. Points closer than a printed line apart are joined. */
function thin(pos: Float32Array, rgb?: Uint8Array): { pos: Float32Array; idx: null; rgb?: Uint8Array } {
  if (pos.length / 9 <= MOST) return { pos, idx: null, rgb };
  const lo = [1e12, 1e12, 1e12], hi = [-1e12, -1e12, -1e12]; for (let i = 0; i < pos.length; i++) { const k = i % 3; if (pos[i] < lo[k]) lo[k] = pos[i]; if (pos[i] > hi[k]) hi[k] = pos[i]; }
  const size = Math.max(...hi.map((v, k) => v - lo[k]));
  for (let h = size / 1300; ; h *= 1.25) {
    const D = Math.ceil(size / h) + 2, seen = new Map<number, number>(), to = (v: number) => { const k = Math.floor((pos[v] - lo[0]) / h) + D * (Math.floor((pos[v + 1] - lo[1]) / h) + D * Math.floor((pos[v + 2] - lo[2]) / h)); let q = seen.get(k); if (q === undefined) seen.set(k, (q = v)); return q; };
    const keep: number[] = []; for (let i = 0; i < pos.length; i += 9) { const a = to(i), b = to(i + 3), c = to(i + 6); if (a !== b && b !== c && a !== c) keep.push(a, b, c); }
    if (keep.length / 3 > MOST) continue;
    const p = new Float32Array(keep.length * 3), r = rgb && new Uint8Array(p.length); keep.forEach((v, i) => { for (let k = 0; k < 3; k++) { p[i * 3 + k] = pos[v + k]; if (r) r[i * 3 + k] = rgb![v + k]; } });
    return { pos: p, idx: null, rgb: r };
  }
}
