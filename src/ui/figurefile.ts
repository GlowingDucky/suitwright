import * as THREE from 'three';
import { boneRole, type Frame, guessFrame, type Joint, readRig, roleAt, ROLES, turned, turnFrame, upright, type V3 } from '../engine/figure';
import type { Raw } from '../engine/import';
import { addSkinMat, type SkinMat } from '../three/skinmat';
import { openGlb } from './meshfile';

/** A whole character, standing up straight in millimetres, as loose triangles with the materials they came with. */
export interface Figure { name: string; pos: Float32Array; nrm: Float32Array; uv: Float32Array; code: Uint8Array; layer: Uint8Array; layers: { name: string; off: boolean; tone: string; mat: string }[]; frame: Frame; bones: boolean; credit: { author?: string; license?: string; source?: string } }

/** Looks at the bone names only, so even a file of 100 MB is judged in a moment. */
export async function isFigure(f: File): Promise<boolean> {
  if (!/\.glb$/i.test(f.name) || f.size < 200) return false;
  try {
    const v = new DataView(await f.slice(0, 20).arrayBuffer()); if (v.getUint32(0, true) !== 0x46546c67) return false;
    const j = JSON.parse(await f.slice(20, 20 + v.getUint32(12, true)).text()); if (!j.skins?.length) return false;
    const n = new Set<string>(); for (const s of j.skins) for (const i of s.joints) { const r = boneRole(j.nodes[i]?.name ?? ''); if (r.role) n.add(r.role + (r.side ?? '')); }
    return ['L', 'R'].every((s) => n.has('foot' + s) && n.has('hand' + s) && (n.has('shin' + s) || n.has('thigh' + s))) && n.has('head');
  } catch { return false; }
}
/** Things a character wears or has that nobody prints. */
const SOFT = /skin|body|flesh|hair|beard|fur|cloth|cape|cloak|fabric|shirt|pants|chain ?mail|mail|eye|teeth|tongue|lash|muscle|weapon|gun|sword|shield|ammo/i;
export const hex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
/** Average colour of a picture, for the list of materials. */
async function toneOf(m: SkinMat): Promise<string> { const c = document.createElement('canvas'), n = 12; c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true })!, t = m.tint.map((v) => Math.pow(v, 1 / 2.2)); if (m.colour) try { const b = await createImageBitmap(m.colour, { resizeWidth: n, resizeHeight: n }); x.drawImage(b, 0, 0); b.close(); } catch { x.fillStyle = '#fff'; x.fillRect(0, 0, n, n); } else { x.fillStyle = '#fff'; x.fillRect(0, 0, n, n); } const d = x.getImageData(0, 0, n, n).data, s = [0, 0, 0, 1e-6]; for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; for (let k = 0; k < 3; k++) s[k] += d[i + k] * a; s[3] += a; } return `rgb(${s.slice(0, 3).map((v, k) => Math.round((v / s[3]) * t[k])).join(' ')})`; }

/** `room` is how many megabytes of video memory the pictures may take. */
export async function readFigure(f: File, room: number, most: number, say: (t: string) => void): Promise<Figure> {
  say('Opening the file'); const { scene, skin: skinOfMat, map: mapOf, credit } = await openGlb(await f.arrayBuffer()); scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [], bones: THREE.Object3D[] = [], index = new Map<THREE.Object3D, number>(); scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) for (const b of (m as THREE.SkinnedMesh).skeleton?.bones ?? []) if (!index.has(b)) { index.set(b, bones.length); bones.push(b); }
  const at = new THREE.Vector3(), up = (o: THREE.Object3D | null) => { let p = o?.parent ?? null; while (p && !index.has(p)) p = p.parent; return p ? index.get(p)! : -1; };
  const joints: Joint[] = bones.map((b) => { b.getWorldPosition(at); return { name: (b.userData.name as string) ?? b.name, up: up(b), pos: [at.x, at.y, at.z] as V3 }; }), rig = readRig(joints); if (!rig) throw new Error('The skeleton in this file is not one that Suitwright recognises.');
  const T = upright(rig.frame), frame = turnFrame(T, rig.frame), code = rig.role.map((r, i) => ROLES.indexOf(r) * 2 + (rig.side[i] === 'R' ? 1 : 0)), way = (v: THREE.Vector3): V3 => T.m.map((r) => r[0] * v.x + r[1] * v.y + r[2] * v.z) as V3;
  const mat = (m: THREE.Mesh) => (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material | undefined, of = new Map<THREE.Material | undefined, number>(), layers: Figure['layers'] = [], own: (THREE.Material | undefined)[] = [];
  const n = meshes.reduce((a, m) => a + Math.floor((m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3), 0), pos = new Float32Array(n * 9), nrm = new Float32Array(n * 9), uv = new Float32Array(n * 6), cs = new Uint8Array(n), ls = new Uint8Array(n); let t = 0;
  for (const m of meshes) {
    say(`Standing it up ${Math.round((100 * t) / Math.max(1, n))}%`); await new Promise((r) => setTimeout(r));
    const g = m.geometry, P = g.getAttribute('position'), Q = g.getAttribute('normal'), ix = g.index, sk = m as THREE.SkinnedMesh, J = g.getAttribute('skinIndex'), W = g.getAttribute('skinWeight'), nv = P.count, vp = new Float32Array(nv * 3), vn = new Float32Array(nv * 3), vc = new Uint8Array(nv), v = new THREE.Vector3(), w = new THREE.Vector3(), skin = !!sk.skeleton && !!J && !!W, cmap = skin ? sk.skeleton.bones.map((b) => code[index.get(b)!]) : [], up0 = skin ? -1 : up(m), fixed = up0 >= 0 ? code[up0] : -1, eps = 0.4 / T.k;
    for (let i = 0; i < nv; i++) {
      v.fromBufferAttribute(P, i); if (Q) { w.fromBufferAttribute(Q, i).multiplyScalar(eps).add(v); if (skin) sk.applyBoneTransform(i, w); w.applyMatrix4(m.matrixWorld); } if (skin) sk.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); const q = turned(T, [v.x, v.y, v.z]); vp.set(q, i * 3); if (Q) vn.set(way(w.sub(v).normalize()), i * 3);
      if (skin) { const sum: Record<number, number> = {}; let b = 0, top = -1; for (let k = 0; k < 4; k++) { const x = W.getComponent(i, k); if (x > 0) { const c = cmap[J.getComponent(i, k)] ?? 4; sum[c] = (sum[c] ?? 0) + x; if (sum[c] > top) { top = sum[c]; b = c; } } } vc[i] = b; } else vc[i] = fixed >= 0 ? fixed : roleAt(frame, q);
    }
    const M = mat(m); let l = of.get(M); if (l === undefined) { l = Math.min(254, layers.length); of.set(M, l); const name = ((M?.name || m.name || '') as string).replace(/[^\p{L}\d]+/gu, ' ').trim(); if (l === layers.length) { layers.push({ name, off: SOFT.test(name), tone: '#888', mat: hex() }); own.push(M); } }
    const { uv: set, at: sh } = mapOf(M), U = g.getAttribute(set) ?? g.getAttribute('uv'), neg = m.matrixWorld.determinant() < 0, count = Math.floor((ix ? ix.count : nv) / 3);
    for (let i = 0; i < count; i++, t++) {
      const id = [0, 1, 2].map((k) => (ix ? ix.getX(i * 3 + k) : i * 3 + k)); if (neg) id.reverse(); cs[t] = vc[id[1]] === vc[id[2]] ? vc[id[1]] : vc[id[0]]; ls[t] = l;
      for (let k = 0; k < 3; k++) { const a = id[k] * 3; for (let x = 0; x < 3; x++) { pos[t * 9 + k * 3 + x] = vp[a + x]; nrm[t * 9 + k * 3 + x] = vn[a + x]; } if (U) { uv[t * 6 + k * 2] = U.getX(id[k]) * sh[2] + sh[0]; uv[t * 6 + k * 2 + 1] = U.getY(id[k]) * sh[3] + sh[1]; } }
      if (!Q) { const o = t * 9, a = [pos[o + 3] - pos[o], pos[o + 4] - pos[o + 1], pos[o + 5] - pos[o + 2]], b = [pos[o + 6] - pos[o], pos[o + 7] - pos[o + 1], pos[o + 8] - pos[o + 2]], c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], d = Math.hypot(...c) || 1; for (let k = 0; k < 9; k++) nrm[o + k] = c[k % 3] / d; }
    }
    g.dispose();
  }
  // As sharp as the memory of this device allows, shared fairly between the hard materials.
  const hard = Math.max(1, layers.filter((l) => !l.off).length), px = Math.round(Math.min(most, Math.max(512, Math.sqrt((room * 1e6) / (hard * 2.25 * 5.33)))) / 4) * 4;
  for (const [i, l] of layers.entries()) { say(`Reading its surface, ${i + 1} of ${layers.length}`); const s = await skinOfMat(own[i], l.mat, l.off ? Math.min(px, 512) : px, !l.off); addSkinMat(s); l.tone = await toneOf(s); }
  // Words that most materials share, such as folders, say nothing.
  const often = new Map<string, number>(); for (const l of layers) for (const w of new Set(l.name.split(' '))) often.set(w, (often.get(w) ?? 0) + 1); layers.forEach((l, i) => { l.name = [...new Set(l.name.split(' '))].filter((w) => layers.length < 4 || often.get(w)! < layers.length * 0.4).join(' ').slice(0, 30).trim() || `Material ${i + 1}`; });
  return { name: f.name.replace(/\.\w+$/, '').replace(/[_]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 48), pos, nrm, uv, code: cs, layer: ls, layers, frame, bones: true, credit };
}

/** A figure without a skeleton, such as a statue: joints are guessed from its outline. */
export function figureOf(raw: Raw): Figure {
  const n = raw.idx.length, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < raw.pos.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], raw.pos[i]); hi[k] = Math.max(hi[k], raw.pos[i]); }
  const size = hi.map((v, k) => v - lo[k]), flat = size[2] > size[1] * 1.15, k = 1780 / (flat ? size[2] : size[1]), sum = new Float32Array(raw.pos.length); // some programs count height along z
  for (let i = 0; i < n; i++) { const a = raw.idx[i] * 3, x = raw.pos[a], y = raw.pos[a + 1], z = raw.pos[a + 2]; pos[i * 3] = x * k; pos[i * 3 + 1] = (flat ? z : y) * k; pos[i * 3 + 2] = (flat ? -y : z) * k; }
  const face = (o: number) => { const a = [pos[o + 3] - pos[o], pos[o + 4] - pos[o + 1], pos[o + 5] - pos[o + 2]], b = [pos[o + 6] - pos[o], pos[o + 7] - pos[o + 1], pos[o + 8] - pos[o + 2]]; return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; };
  for (let i = 0; i < n; i += 3) { const c = face(i * 3); for (let q = 0; q < 3; q++) for (let x = 0; x < 3; x++) sum[raw.idx[i + q] * 3 + x] += c[x]; }
  for (let i = 0; i < n; i++) { const c = face(Math.floor(i / 3) * 9), a = raw.idx[i] * 3, s = [sum[a], sum[a + 1], sum[a + 2]], l = Math.hypot(...s) || 1, m = Math.hypot(...c) || 1, u = (s[0] * c[0] + s[1] * c[1] + s[2] * c[2]) / l / m > 0.6 ? s.map((v) => v / l) : c.map((v) => v / m); nrm.set(u, i * 3); }
  const frame = guessFrame(pos), code = new Uint8Array(n / 3); for (let i = 0; i < code.length; i++) { const o = i * 9; code[i] = roleAt(frame, [(pos[o] + pos[o + 3] + pos[o + 6]) / 3, (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3]); }
  const mat = hex(); addSkinMat({ id: mat, name: 'Whole figure', tint: [0.42, 0.43, 0.42], rough: 0.62, metal: 0.1, shine: [0, 0, 0], double: true, cut: false, bump: 1 });
  return { name: raw.name.replace(/\.\w+$/, ''), pos, nrm, uv: new Float32Array(n * 2), code, layer: new Uint8Array(n / 3), layers: [{ name: 'Whole figure', off: false, tone: '#999', mat }], frame, bones: false, credit: {} };
}
