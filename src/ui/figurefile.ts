import * as THREE from 'three';
import { boneRole, type Frame, guessFrame, type Joint, readRig, roleAt, ROLES, turned, turnFrame, upright, type V3 } from '../engine/figure';
import type { Raw } from '../engine/import';
import { openGlb, pick } from './meshfile';

/** A whole character, standing up straight in millimetres, as loose triangles. */
export interface Figure { name: string; pos: Float32Array; rgb: Uint8Array; code: Uint8Array; layer: Uint8Array; layers: { name: string; off: boolean; tone: string }[]; frame: Frame; bones: boolean; credit: { author?: string; license?: string; source?: string } }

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
/** Triangles that a figure may have on screen while it is being taken apart. */
const MOST = 1_400_000;

export async function readFigure(f: File, fine: number, say: (t: string) => void): Promise<Figure> {
  say('Opening the file'); const { scene, paint, credit } = await openGlb(await f.arrayBuffer()); scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [], bones: THREE.Object3D[] = [], index = new Map<THREE.Object3D, number>(); scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) for (const b of (m as THREE.SkinnedMesh).skeleton?.bones ?? []) if (!index.has(b)) { index.set(b, bones.length); bones.push(b); }
  const at = new THREE.Vector3(), up = (o: THREE.Object3D | null) => { let p = o?.parent ?? null; while (p && !index.has(p)) p = p.parent; return p ? index.get(p)! : -1; };
  const joints: Joint[] = bones.map((b) => { b.getWorldPosition(at); return { name: (b.userData.name as string) ?? b.name, up: up(b), pos: [at.x, at.y, at.z] as V3 }; }), rig = readRig(joints); if (!rig) throw new Error('The skeleton in this file is not one that Suitwright recognises.');
  const T = upright(rig.frame), frame = turnFrame(T, rig.frame), code = rig.role.map((r, i) => ROLES.indexOf(r) * 2 + (rig.side[i] === 'R' ? 1 : 0));
  // One layer per material, the colour pictures one after the other.
  const mat = (m: THREE.Mesh) => (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material, of = new Map<THREE.Material, number>(), layers: Figure['layers'] = []; meshes.sort((a, b) => ((mat(a)?.userData.paint as number) ?? -1) - ((mat(b)?.userData.paint as number) ?? -1));
  let cap = 1 << 18, n = 0, pos = new Float32Array(cap * 9), rgb = new Uint8Array(cap * 9), cs = new Uint8Array(cap), ls = new Uint8Array(cap);
  const room = () => { if (n < cap) return; cap *= 2; const p = new Float32Array(cap * 9), c = new Uint8Array(cap * 9), a = new Uint8Array(cap), b = new Uint8Array(cap); p.set(pos); c.set(rgb); a.set(cs); b.set(ls); pos = p; rgb = c; cs = a; ls = b; };
  const total = meshes.reduce((a, m) => a + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0), stood = new Map<THREE.Mesh, { vp: Float32Array; vc: Uint8Array }>(); let done = 0, area = 0;
  for (const m of meshes) { // first where everything is, in the pose of the file
    const g = m.geometry, P = g.getAttribute('position'), ix = g.index, sk = m as THREE.SkinnedMesh, J = g.getAttribute('skinIndex'), W = g.getAttribute('skinWeight'), nv = P.count, vp = new Float32Array(nv * 3), vc = new Uint8Array(nv), v = new THREE.Vector3(), skin = !!sk.skeleton && !!J && !!W, map = skin ? sk.skeleton.bones.map((b) => code[index.get(b)!]) : [], up0 = skin ? -1 : up(m), own = up0 >= 0 ? code[up0] : -1;
    say(`Reading ${Math.round((60 * done) / total)}%`); await new Promise((r) => setTimeout(r)); done += (ix?.count ?? nv) / 3;
    for (let i = 0; i < nv; i++) {
      v.fromBufferAttribute(P, i); if (skin) sk.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); const q = turned(T, [v.x, v.y, v.z]); vp.set(q, i * 3);
      if (skin) { const sum: Record<number, number> = {}; let b = 0, top = -1; for (let k = 0; k < 4; k++) { const w = W.getComponent(i, k); if (w > 0) { const c = map[J.getComponent(i, k)] ?? 4; sum[c] = (sum[c] ?? 0) + w; if (sum[c] > top) { top = sum[c]; b = c; } } } vc[i] = b; } else vc[i] = own >= 0 ? own : roleAt(frame, q);
    }
    const n3 = ix ? ix.count : nv; if (!SOFT.test(mat(m)?.name || m.name || '')) for (let i = 0; i < n3; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k) * 3), x = [0, 1, 2].map((k) => vp[b + k] - vp[a + k]), y = [0, 1, 2].map((k) => vp[c + k] - vp[a + k]); area += Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]) / 2; }
    stood.set(m, { vp, vc });
  }
  const L0 = Math.max(5.5, Math.sqrt(area / (0.22 * MOST * 0.75))) / fine; done = 0;
  for (const m of meshes) {
    const g = m.geometry, ix = g.index, { vp, vc } = stood.get(m)!, nv = vc.length; stood.delete(m); say(`Reading ${Math.round(60 + (40 * done) / total)}%`); await new Promise((r) => setTimeout(r)); done += (ix?.count ?? nv) / 3;
    const M = mat(m); let l = of.get(M); if (l === undefined) { l = Math.min(254, layers.length); of.set(M, l); const name = ((M?.name || m.name || '') as string).replace(/[^\p{L}\d]+/gu, ' ').trim(); if (l === layers.length) layers.push({ name, off: SOFT.test(name), tone: '#888' }); }
    const L = layers[l].off ? 60 : L0; // what is left out anyway needs no fine colours
    const look = await paint(M), uv = look && (g.getAttribute(look.uv) ?? g.getAttribute('uv')), col = g.getAttribute('color'), px = new Uint8Array(3), c3 = new THREE.Color(), mean = [0, 0, 0, 0], neg = m.matrixWorld.determinant() < 0;
    const paintAt = (o: number, u: number, w: number, a: number) => { if (look) { pick(look, u, w, px, 0); rgb.set(px, o); } else if (col) { c3.setRGB(col.getX(a), col.getY(a), col.getZ(a)).convertLinearToSRGB(); rgb[o] = c3.r * 255; rgb[o + 1] = c3.g * 255; rgb[o + 2] = c3.b * 255; } else rgb.fill(150, o, o + 3); };
    // Long edges are halved the same way on both sides, so the colours of the picture survive and no gaps open.
    type P5 = [number, number, number, number, number]; const stack: [P5, P5, P5, number, number, number][] = [], half = (a: P5, b: P5) => a.map((x, k) => (x + b[k]) / 2) as P5, long = (a: P5, b: P5) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > L, count = ix ? ix.count : nv;
    for (let i = 0; i < count; i += 3) {
      const id = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k)), pt = (a: number): P5 => [vp[a * 3], vp[a * 3 + 1], vp[a * 3 + 2], uv ? uv.getX(a) : 0, uv ? uv.getY(a) : 0], votes = id.map((a) => vc[a]), c = votes[1] === votes[2] ? votes[1] : votes[0]; if (neg) id.reverse(); stack.push([pt(id[0]), pt(id[1]), pt(id[2]), id[0], id[1], id[2]]);
      while (stack.length) {
        const [a, b, d, ia, ib, id2] = stack.pop()!, x = long(a, b), y = long(b, d), z = long(d, a);
        if (n < MOST && (x || y || z)) {
          const ab = x ? half(a, b) : a, bd = y ? half(b, d) : b, da = z ? half(d, a) : d;
          if (x && y && z) stack.push([a, ab, da, ia, ia, ia], [ab, b, bd, ib, ib, ib], [da, bd, d, id2, id2, id2], [ab, bd, da, ia, ib, id2]);
          else if (x && y) stack.push([ab, b, bd, ia, ib, ib], [a, ab, bd, ia, ia, ib], [a, bd, d, ia, ib, id2]); else if (y && z) stack.push([bd, d, da, ib, id2, id2], [b, bd, da, ib, ib, id2], [b, da, a, ib, id2, ia]); else if (z && x) stack.push([da, a, ab, id2, ia, ia], [d, da, ab, id2, id2, ia], [d, ab, b, id2, ia, ib]);
          else if (x) stack.push([a, ab, d, ia, ia, id2], [ab, b, d, ib, ib, id2]); else if (y) stack.push([b, bd, a, ib, ib, ia], [bd, d, a, id2, id2, ia]); else stack.push([d, da, b, id2, id2, ib], [da, a, b, ia, ia, ib]);
          continue;
        }
        room(); const o = n * 9; for (const [k, q, a0] of [[0, a, ia], [1, b, ib], [2, d, id2]] as const) { pos[o + k * 3] = q[0]; pos[o + k * 3 + 1] = q[1]; pos[o + k * 3 + 2] = q[2]; paintAt(o + k * 3, q[3], q[4], a0); } cs[n] = c; ls[n] = l; if (n % 7 === 0) { for (let k = 0; k < 3; k++) mean[k] += rgb[o + k]; mean[3]++; } n++;
      }
    }
    if (mean[3]) layers[l].tone = `rgb(${mean.slice(0, 3).map((q) => Math.round(q / mean[3])).join(' ')})`; g.dispose();
  }
  // Words that most materials share, such as folders, say nothing.
  const often = new Map<string, number>(); for (const l of layers) for (const w of new Set(l.name.split(' '))) often.set(w, (often.get(w) ?? 0) + 1); layers.forEach((l, i) => { l.name = [...new Set(l.name.split(' '))].filter((w) => layers.length < 4 || often.get(w)! < layers.length * 0.4).join(' ').slice(0, 30).trim() || `Material ${i + 1}`; });
  return { name: f.name.replace(/\.\w+$/, '').replace(/[_]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 48), pos: pos.slice(0, n * 9), rgb: rgb.slice(0, n * 9), code: cs.slice(0, n), layer: ls.slice(0, n), layers, frame, bones: true, credit };
}

/** A figure without a skeleton, such as a statue: joints are guessed from its outline. */
export function figureOf(raw: Raw): Figure {
  const n = raw.idx.length, pos = new Float32Array(n * 3), rgb = new Uint8Array(n * 3).fill(150); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < raw.pos.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], raw.pos[i]); hi[k] = Math.max(hi[k], raw.pos[i]); }
  const size = hi.map((v, k) => v - lo[k]), flat = size[2] > size[1] * 1.15, k = 1780 / (flat ? size[2] : size[1]); // some programs count height along z
  for (let i = 0; i < n; i++) { const a = raw.idx[i] * 3, x = raw.pos[a], y = raw.pos[a + 1], z = raw.pos[a + 2]; pos[i * 3] = x * k; pos[i * 3 + 1] = (flat ? z : y) * k; pos[i * 3 + 2] = (flat ? -y : z) * k; if (raw.rgb) rgb.set(raw.rgb.subarray(a, a + 3), i * 3); }
  const frame = guessFrame(pos), code = new Uint8Array(n / 3); for (let i = 0; i < code.length; i++) { const o = i * 9; code[i] = roleAt(frame, [(pos[o] + pos[o + 3] + pos[o + 6]) / 3, (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3]); }
  return { name: raw.name.replace(/\.\w+$/, ''), pos, rgb, code, layer: new Uint8Array(n / 3), layers: [{ name: 'Whole figure', off: false, tone: '#999' }], frame, bones: false, credit: {} };
}
