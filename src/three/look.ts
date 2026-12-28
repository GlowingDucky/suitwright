import * as THREE from 'three';
import type { Finish } from '../engine/recipe';

export const MAT = '#12564f';
const FIN: Record<Finish, { r: number; m: number; c: number; cr: number; grain: number }> = {
  matte: { r: 0.78, m: 0, c: 0, cr: 0.5, grain: 1 }, satin: { r: 0.44, m: 0.03, c: 0.3, cr: 0.38, grain: 0.55 }, gloss: { r: 0.3, m: 0.04, c: 1, cr: 0.06, grain: 0.22 }, metal: { r: 0.34, m: 0.88, c: 0.12, cr: 0.25, grain: 0.7 },
};
export const shared = () => ({ uWear: { value: 0.2 }, uPulse: { value: 1 }, uTime: { value: 0 } });
export type Shared = ReturnType<typeof shared>;

const NOISE = /* glsl */ `
  varying vec3 vObj; varying float vEdge; uniform float uWear; uniform float uTime;
  float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y), mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float fbm(vec3 p){ return vn(p)*.52 + vn(p*2.07+7.)*.27 + vn(p*4.3+3.)*.14 + vn(p*8.9)*.07; }`;
const VERT = (s: THREE.WebGLProgramParametersWithUniforms, attr: boolean) => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vObj; varying float vEdge; ${attr ? 'attribute float edge;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n vObj = position; vEdge = ${attr ? 'edge' : '0.'};`); };

/** Painted plate: chips on the edges, dirt in the corners, dust below, and a fine sanded grain. All worked out per pixel, no textures to load. */
export function paint(color: string, zone: number, finish: Finish, u: Shared): THREE.MeshPhysicalMaterial {
  const f = FIN[finish];
  if (zone === 3) {
    const c = new THREE.Color(color), m = new THREE.MeshPhysicalMaterial({ color, emissive: c, emissiveIntensity: 1, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05 });
    m.onBeforeCompile = (s) => { Object.assign(s.uniforms, u); VERT(s, true); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n uniform float uPulse;${NOISE}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n { float rim = pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.); totalEmissiveRadiance *= (.62 + .5*rim) * uPulse; }`); };
    m.customProgramCacheKey = () => 'glow';
    return m;
  }
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: f.r, metalness: f.m, clearcoat: f.c, clearcoatRoughness: f.cr }), metal = finish === 'metal' ? 1 : 0;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); VERT(s, true);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}\n float wChip, wDirt, wBig;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        wBig = fbm(vObj * .022); float fine = fbm(vObj * .16 + 11.);
        float e = max(vEdge, 0.), c = max(-vEdge, 0.), w = uWear;
        wChip = smoothstep(.0, .09, e * 1.5 * (.35 + w) + (fine - .5) * (.5 + .5 * w) + (wBig - .5) * .35 * w - .30 + .16 * w) * smoothstep(.02, .1, e + w * .05) * smoothstep(.0, .06, w);
        float scr = smoothstep(.965 - .03 * w, .985, vn(vec3(vObj.x * .5 + vObj.y * .055, vObj.y * .03, vObj.z * .5 - vObj.y * .04))) * smoothstep(.25, .9, w) * step(.52, wBig);
        wChip = clamp(max(wChip, scr * .8), 0., 1.);
        wDirt = clamp(c * (1.1 + 2.2 * w) + smoothstep(.5, .85, wBig + (fine - .5) * .4) * .55 * w * w, 0., 1.);
        vec3 bare = mix(mix(diffuseColor.rgb * 1.5 + .16, vec3(.56, .57, .56), smoothstep(.25, .7, w)), diffuseColor.rgb * 1.35 + .1, ${metal.toFixed(1)});
        diffuseColor.rgb *= 1. + (wBig - .5) * .10;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.34, .31, .28), wDirt * (.55 + .35 * w));
        diffuseColor.rgb = mix(diffuseColor.rgb, bare, wChip);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + (wBig - .5) * .16 + wDirt * .3 - wChip * ${(f.r > 0.4 ? 0.18 : 0).toFixed(2)} + uWear * .1, .05, 1.);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, .82, wChip * smoothstep(.2, .6, uWear)); metalnessFactor *= 1. - wDirt * .7;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 q = vObj * .55; float n0 = vn(q); vec3 g = vec3(vn(q + vec3(.35,0,0)), vn(q + vec3(0,.35,0)), vn(q + vec3(0,0,.35))) - n0;
          float near = clamp(1.6 - length(vViewPosition) * .42, 0., 1.); normal = normalize(normal - (viewMatrix * vec4(g, 0.)).xyz * ${(f.grain * 0.2).toFixed(3)} * near); }`)
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n')
      .replace('material.clearcoat = clearcoat;', 'material.clearcoat = clearcoat * (1. - wChip) * (1. - .6 * wDirt);');
  };
  m.customProgramCacheKey = () => `paint-${finish}`;
  return m;
}

/** Undersuit: ribbed stretch fabric. */
export function fabric(u: Shared) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x23282c, roughness: 0.88, sheen: 0.7, sheenRoughness: 0.45, sheenColor: new THREE.Color(0x8fa8a2) });
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, u); VERT(s, false); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>\n { float rib = .5 + .5 * sin(vObj.y * 1.35 + .6 * sin(vObj.x * .09)); float near = clamp(1.7 - length(vViewPosition) * .42, 0., 1.); diffuseColor.rgb *= mix(1., .72 + .4 * rib, near) * (.93 + .14 * vn(vObj * .05)); }`); };
  m.customProgramCacheKey = () => 'fabric';
  return m;
}

let env: THREE.Texture | null = null, owner: THREE.WebGLRenderer | null = null;
/** A photo studio: a warm key softbox, cool strips behind both shoulders and a green bounce from the mat. */
export function studio(r: THREE.WebGLRenderer) {
  if (env && owner === r) return env;
  const sc = new THREE.Scene(); sc.background = new THREE.Color(0x202a29);
  const box = (w: number, h: number, p: [number, number, number], c: number, k: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); sc.add(m); };
  box(4.5, 6, [-6, 4, 5], 0xfff0dc, 7); box(1.3, 8, [7, 2, -1.5], 0xcdeeff, 12); box(1.3, 8, [-6, 2, -5], 0xdffaf2, 9); box(5, 1.6, [0, 7, 1], 0xffffff, 5); box(9, 9, [0, -5, 0], 0x2f7a70, 0.9); box(0.8, 5, [3.6, 1.5, 7], 0xffffff, 2.2); box(2.4, 0.35, [-2, 5.6, 5], 0xffffff, 7);
  const g = new THREE.PMREMGenerator(r), t = g.fromScene(sc, 0.025).texture;
  g.dispose(); env = t; owner = r; return t;
}
export function dropStudio(r: THREE.WebGLRenderer) { if (owner === r) { env?.dispose(); env = null; owner = null; } }

export function matTexture() {
  const c = document.createElement('canvas'), n = 1024; c.width = c.height = n;
  const x = c.getContext('2d')!; x.fillStyle = MAT; x.fillRect(0, 0, n, n);
  // One tile is half a metre: lines every 1 cm, 5 cm and 10 cm.
  for (let i = 0; i <= 50; i++) { const p = (i / 50) * n, big = i % 10 === 0, mid = i % 5 === 0; x.strokeStyle = big ? 'rgba(196,236,222,.5)' : mid ? 'rgba(196,236,222,.24)' : 'rgba(196,236,222,.09)'; x.lineWidth = big ? 3 : 1.6; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, n); x.moveTo(0, p); x.lineTo(n, p); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 16); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function blobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!, g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,10,8,.85)'); g.addColorStop(0.45, 'rgba(0,10,8,.38)'); g.addColorStop(1, 'rgba(0,10,8,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Folding rule standing behind the suit. */
export function ruler() {
  const h = 2200, c = document.createElement('canvas'); c.width = 96; c.height = h;
  const x = c.getContext('2d')!; x.fillStyle = '#f4d35e'; x.fillRect(0, 0, 96, h); x.fillStyle = '#1d2a28'; x.textBaseline = 'middle';
  for (let mm = 0; mm <= h; mm += 10) {
    const y = h - mm, L = mm % 100 === 0 ? 52 : mm % 50 === 0 ? 38 : 22; x.fillRect(0, y - 1, L, mm % 100 === 0 ? 4 : 2);
    if (mm % 100 === 0 && mm > 0) { x.font = `${mm % 1000 === 0 ? 700 : 600} 34px "Archivo Variable", sans-serif`; x.save(); x.translate(72, y); x.rotate(-Math.PI / 2); x.textAlign = 'center'; x.fillText(String(mm / 10), 0, 0); x.restore(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.085, 2.2, 0.012), [0, 1, 2, 3, 4, 5].map((i) => new THREE.MeshStandardMaterial(i === 4 ? { map: t, roughness: 0.6 } : { color: 0xd9b945, roughness: 0.6 })));
  m.position.y = 1.1; m.castShadow = true; return m;
}

const v = new THREE.Vector3();
/** What the film-like tone curve does to a colour, so the backdrop can be corrected to land exactly on the page colour. */
export function untone(hex: string, exposure: number): THREE.Color {
  const goal = new THREE.Color(hex), c = goal.clone(), I = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]], O = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];
  const mul = (m: number[][], a: number[]) => m.map((r) => r[0] * a[0] + r[1] * a[1] + r[2] * a[2]);
  for (let i = 0; i < 60; i++) { const a = mul(I, [c.r, c.g, c.b].map((q) => (q * exposure) / 0.6)).map((q) => (q * (q + 0.0245786) - 0.000090537) / (q * (0.983729 * q + 0.432951) + 0.238081)), o = mul(O, a); v.set(o[0], o[1], o[2]); c.r *= Math.min(2, goal.r / Math.max(1e-4, v.x)) ** 0.7; c.g *= Math.min(2, goal.g / Math.max(1e-4, v.y)) ** 0.7; c.b *= Math.min(2, goal.b / Math.max(1e-4, v.z)) ** 0.7; }
  return c;
}
