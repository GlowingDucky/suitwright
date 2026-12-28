import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { create } from 'zustand';
import { rigFor } from '../engine/body';
import { ask } from '../engine/client';
import { FIGURE_PARTS } from '../engine/figure';
import type { Raw } from '../engine/import';
import { activeParts, PARTS, plainPlate } from '../engine/parts';
import type { PartId } from '../engine/recipe';
import { sitLump } from '../engine/wear';
import { keepRaw } from '../files';
import { bare, carve } from '../sculpt/carve';
import { useApp } from '../store';
import { Busy, Check, Icon } from './bits';
import { type Figure as Fig, figureOf, readFigure } from './figurefile';
import { go } from './route';

const phone = () => Math.min(screen.width, screen.height) < 700;
interface S { fig: Fig | null; part: Uint8Array | null; busy: string; error: string; off: number[]; out: string[]; sel: { code: number; layer: number } | null; hover: number; making: { at: number; of: number; what: string } | null; missed: string[] }
export const useFigure = create<S>(() => ({ fig: null, part: null, busy: '', error: '', off: [], out: [], sel: null, hover: -1, making: null, missed: [] }));
const put = useFigure.setState, get = useFigure.getState;
/** Opens a character and sorts it into pieces. */
export async function openFigure(src: File | Raw) {
  put({ fig: null, part: null, error: '', busy: 'Opening the file', off: [], out: [], sel: null, making: null, missed: [] }); go('create-figure'); await new Promise((r) => setTimeout(r, 60));
  try {
    const fig = src instanceof File ? await readFigure(src, phone() ? 0.6 : 1, (busy) => put({ busy })) : figureOf(src); put({ busy: 'Sorting it into pieces' });
    const r = (await ask({ t: 'split', pos: fig.pos, code: fig.code, layer: fig.layer, frame: fig.frame }).done)[0]; if (!r || !('split' in r)) throw new Error('This figure could not be split.');
    put({ fig, part: r.split, busy: '', off: fig.layers.flatMap((l, i) => (l.off ? [i] : [])), out: ['hand'] });
  } catch (e) { put({ busy: '', error: (e as Error).message }); }
}
const label = (c: number) => { const d = PARTS[FIGURE_PARTS[c >> 1]]; return d.lr ? `${d.label}, ${c & 1 ? 'right' : 'left'}` : d.label; };
const isOut = (s: Pick<S, 'out'>, c: number) => s.out.includes(FIGURE_PARTS[c >> 1]) || s.out.includes(`${c}`);

let stop = false;
/** Turns the chosen pieces into armour, one after the other, on a new suit. */
async function make() {
  const { fig, part } = get(); if (!fig || !part) return; stop = false; const s = get(), app = useApp.getState(), body = app.body();
  const lists = new Map<number, number[]>(); for (let i = 0; i < part.length; i++) if (!s.off.includes(fig.layer[i]) && !isOut(s, part[i])) { const l = lists.get(part[i]); if (l) l.push(i); else lists.set(part[i], [i]); }
  const todo = [...lists].filter(([, l]) => l.length > 60).sort((a, b) => a[0] - b[0]), missed: string[] = []; if (!todo.length) return;
  if (activeParts(app.recipe).length) app.keep(); app.open({ ...bare(), name: fig.name }); const draft = useApp.getState().draftId;
  for (const [n, [c, l]] of todo.entries()) {
    if (stop || useApp.getState().draftId !== draft) break; const id = FIGURE_PARTS[c >> 1], side = c & 1 ? 'R' as const : 'L' as const, pair = todo.some(([q]) => q === (c ^ 1)); put({ making: { at: n + 1, of: todo.length, what: label(c) } });
    const pos = new Float32Array(l.length * 9), rgb = new Uint8Array(l.length * 9); l.forEach((t, j) => { pos.set(fig.pos.subarray(t * 9, t * 9 + 9), j * 9); rgb.set(fig.rgb.subarray(t * 9, t * 9 + 9), j * 9); });
    try {
      const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''), r = useApp.getState().recipe, got = (await ask({ t: 'solid', body, recipe: r, frame: fig.frame, piece: { part: id, side }, pos, rgb, id: key, name: label(c), most: phone() ? 1.1e6 : 3e6 }).done)[0]; if (!got || !('raw' in got)) throw new Error('empty');
      keepRaw(got.raw); const rig = rigFor(body), plate = plainPlate(rig, r, id); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < plate.pos.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], plate.pos[i]); hi[k] = Math.max(hi[k], plate.pos[i]); }
      const seat = got.middle ? { rot: 0, size: 1, pos: got.middle.map((v, k) => Math.max(-300, Math.min(300, v - (lo[k] + hi[k]) / 2))) as [number, number, number], flip: false } : (({ rot, size, pos: p, flip }) => ({ rot, size, pos: p, flip }))(sitLump(got.raw, rig, r, id, 0, false));
      await carve(id, { id: key, name: `${label(c)}, ${fig.name}`.slice(0, 80), ...seat, room: 0, wall: 4, open: true }, { right: side === 'R' && pair });
    } catch { missed.push(label(c)); }
  }
  put({ making: null, missed }); if (useApp.getState().draftId === draft && !stop) { go('create-files'); if (missed.length) useApp.getState().say(`Left out, too little surface: ${missed.join('; ')}`); }
}

/** Rounds the shading where faces meet at a slight angle. */
function soften(g: THREE.BufferGeometry, p: Float32Array) {
  const n = new Float32Array(p.length), sum = new Map<number, number[]>(), key = (i: number) => ((Math.round(p[i] * 20) + 60000) * 120011 + Math.round(p[i + 1] * 20) + 60000) * 120011 + Math.round(p[i + 2] * 20) + 60000, face = new Float32Array(p.length / 3);
  for (let i = 0; i < p.length; i += 9) { const a = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]], b = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]], c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; face.set(c, i / 3); for (let k = 0; k < 9; k += 3) { const h = key(i + k), s = sum.get(h); if (s) { s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; } else sum.set(h, [...c]); } }
  for (let i = 0; i < p.length; i += 3) { const s = sum.get(key(i))!, f = Math.floor(i / 9) * 3, l = Math.hypot(...s) || 1, m = Math.hypot(face[f], face[f + 1], face[f + 2]), near = m < 1e-3 || (s[0] * face[f] + s[1] * face[f + 1] + s[2] * face[f + 2]) / l / m > 0.64; for (let k = 0; k < 3; k++) n[i + k] = near ? s[k] / l : face[f + k] / m; }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
}

/** The figure itself, to click on. */
function View() {
  const { fig, part, off, out, sel, hover } = useFigure(), host = useRef<HTMLDivElement>(null), three = useRef<{ paint: (o: number[], p: string[], s: S['sel'], h: number) => void } | null>(null), [fail, setFail] = useState(false);
  useEffect(() => {
    if (!fig || !part || !host.current) return; const el = host.current; let gl: THREE.WebGLRenderer; try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setFail(true); return; }
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 10, 20000), c = new OrbitControls(cam, gl.domElement), sets = new Map<number, number[]>(); gl.setPixelRatio(Math.min(2, devicePixelRatio)); el.prepend(gl.domElement); gl.domElement.setAttribute('role', 'img'); gl.domElement.setAttribute('aria-label', 'The whole figure');
    for (let i = 0; i < part.length; i++) { const k = part[i] * 256 + fig.layer[i], l = sets.get(k); if (l) l.push(i); else sets.set(k, [i]); }
    const box = new THREE.Box3(), list: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
    for (const [k, l] of sets) {
      const g = new THREE.BufferGeometry(), p = new Float32Array(l.length * 9), q = new Uint8Array(l.length * 9), to = new THREE.Color(), f = new Float32Array(l.length * 9); l.forEach((t, j) => { p.set(fig.pos.subarray(t * 9, t * 9 + 9), j * 9); q.set(fig.rgb.subarray(t * 9, t * 9 + 9), j * 9); }); for (let i = 0; i < q.length; i += 3) { to.setRGB(q[i] / 255, q[i + 1] / 255, q[i + 2] / 255, THREE.SRGBColorSpace); f[i] = to.r; f[i + 1] = to.g; f[i + 2] = to.b; }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(f, 3)); soften(g, p); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })); m.userData = { code: k >> 8, layer: k & 255 }; scene.add(m); list.push(m); box.expandByObject(m);
    }
    scene.add(new THREE.HemisphereLight(0xffffff, 0x35645c, 2.1)); const sun = new THREE.DirectionalLight(0xfff4de, 2.2); sun.position.set(900, 1600, 1500); scene.add(sun);
    const mid = box.getCenter(new THREE.Vector3()), tall = box.max.y - box.min.y, wide = box.max.x - box.min.x; let on = true, dirty = true; c.target.copy(mid); c.enableDamping = true; c.addEventListener('change', () => { dirty = true; });
    const size = () => { const w = gl.domElement.clientWidth, h = gl.domElement.clientHeight; if (!w || !h) return; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); dirty = true; }; size(); const d = (Math.max(tall, wide / cam.aspect) / 2 / Math.tan((14 * Math.PI) / 180)) * 1.12; cam.position.set(mid.x + d * 0.3, mid.y + d * 0.06, mid.z + d * 0.95); c.minDistance = d * 0.12; c.maxDistance = d * 2; c.update();
    const ro = new ResizeObserver(size); ro.observe(el); const loop = () => { if (!on) return; requestAnimationFrame(loop); c.update(); if (dirty) { dirty = false; gl.render(scene, cam); } }; loop();
    let down: [number, number] | null = null; const ray = new THREE.Raycaster(); gl.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; }); gl.domElement.addEventListener('pointerup', (e) => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return; const r = gl.domElement.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), cam); const h = ray.intersectObjects(list.filter((m) => m.userData.solid))[0] ?? ray.intersectObjects(list)[0]; put({ sel: h ? { code: h.object.userData.code, layer: h.object.userData.layer } : null }); });
    three.current = { paint: (o, p, s, h) => { for (const m of list) { const { code, layer } = m.userData, ghost = o.includes(layer) || isOut({ out: p }, code), hot = h >= 0 ? layer === h : !!s && s.code === code && s.layer === layer; m.userData.solid = !ghost; m.material.transparent = ghost; m.material.opacity = ghost ? 0.1 : 1; m.material.depthWrite = !ghost; m.material.emissive.set(hot ? 0xdcb83a : 0x000000); m.material.emissiveIntensity = ghost ? 0.9 : 0.42; if (hot && ghost) m.material.opacity = 0.35; m.renderOrder = ghost ? 1 : 0; m.material.needsUpdate = true; } dirty = true; } };
    three.current.paint(get().off, get().out, get().sel, get().hover);
    return () => { on = false; three.current = null; ro.disconnect(); c.dispose(); for (const m of list) { m.geometry.dispose(); m.material.dispose(); } gl.dispose(); gl.domElement.remove(); };
  }, [fig, part]);
  useEffect(() => { three.current?.paint(off, out, sel, hover); }, [off, out, sel, hover]);
  const flip = <T,>(l: T[], v: T) => (l.includes(v) ? l.filter((q) => q !== v) : [...l, v]);
  return <div className="stage figview" ref={host}>{fail && <p className="stage-fail">This browser cannot draw 3D.</p>}
    {sel && fig ? <div className="how-to pickbar"><b>{label(sel.code)}</b> {fig.layers[sel.layer].name}<div className="row"><button className="btn small on-mat" onClick={() => put({ out: isOut({ out }, sel.code) ? out.filter((q) => q !== `${sel.code}` && q !== FIGURE_PARTS[sel.code >> 1]) : [...out, `${sel.code}`] })}>{isOut({ out }, sel.code) ? 'Use this piece' : 'Leave this piece out'}</button>{fig.layers.length > 1 && <button className="btn small on-mat" onClick={() => put({ off: flip(off, sel.layer) })}>{off.includes(sel.layer) ? 'Use this material' : 'Leave this material out'}</button>}</div></div> : <div className="how-to"><b>Click what is not armour</b> Skin, cloth, weapons. What fades is left out.</div>}</div>;
}

export function Figure() {
  const s = useFigure(), { fig, part, busy, error, off, out, making } = s, body = useApp((q) => q.body()), file = useRef<HTMLInputElement>(null);
  const count = useMemo(() => { const n = new Map<number, number>(); if (fig && part) for (let i = 0; i < part.length; i++) if (!off.includes(fig.layer[i])) n.set(part[i], (n.get(part[i]) ?? 0) + 1); return n; }, [fig, part, off]);
  const kinds = FIGURE_PARTS.filter((_, i) => (count.get(i * 2) ?? 0) + (count.get(i * 2 + 1) ?? 0) > 60), chosen = [...count].filter(([c, n]) => n > 60 && !isOut(s, c)).length;
  const has = (p: PartId) => { const i = FIGURE_PARTS.indexOf(p) * 2; return [i, i + 1].some((c) => (count.get(c) ?? 0) > 60 && !isOut(s, c)); };
  const toggle = (p: PartId, v: boolean) => { const i = FIGURE_PARTS.indexOf(p) * 2, rest = out.filter((q) => q !== p && q !== `${i}` && q !== `${i + 1}`); put({ out: v ? rest : [...rest, p] }); };
  const pickFile = <label className="btn"><Icon n="upload" />{fig ? 'Another figure' : 'Choose a GLB file'}<input ref={file} type="file" hidden accept=".glb" onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFigure(f); e.target.value = ''; }} /></label>;
  if (!fig || !part) return <section className="wrap create"><a className="link" href="#create">All ways to create</a><h1>Take a whole figure apart</h1><p className="lead">A character with a skeleton, as games and animators use them, in one GLB file. It is split into helmet, chest, arms and legs, and every piece is made to fit you.</p>{busy ? <Busy>{busy}</Busy> : pickFile}{error && <p className="alert"><Icon n="warn" />{error}</p>}</section>;
  return <section className="split"><View />
    <div className="panel"><a className="link" href="#create">All ways to create</a><h1 className="panel-h1">{fig.name}</h1>
      {(fig.credit.author || fig.credit.license) && <p className="by">Model{fig.credit.author ? ` by ${fig.credit.author.replace(/\s*\(http.*$/, '')}` : ''}{fig.credit.license ? `, ${fig.credit.license.replace(/\s*\(http.*$/, '')}` : ''}{/^https:\/\//.test(fig.credit.source ?? '') && <>. <a href={fig.credit.source} target="_blank" rel="noreferrer">Source</a></>}</p>}
      <p className="note">The uploader's licence covers their work. A character from a game or film also belongs to its studio, so ask before you share or sell what you make.</p>
      {!fig.bones && <p className="alert soft"><Icon n="warn" />This file has no skeleton, so the joints are a guess. It works best for a figure that stands straight.</p>}
      <h2>Pieces</h2><p className="note">Fitted to {body.name === 'Me' ? 'you' : body.name}. Left and right may differ. Fingers rarely print well, so hands start switched off.</p>
      <div className="chipset" role="group" aria-label="Pieces to make">{kinds.map((p) => <button key={p} className="btn small" aria-pressed={has(p)} onClick={() => toggle(p, !has(p))}>{PARTS[p].label}</button>)}</div>
      {fig.layers.length > 1 && <><h2>Materials</h2><p className="note">Skin, cloth, fur and chain mail are better worn or sewn than printed. Point at a name to see where it is.</p><div className="mats-list">{fig.layers.map((l, i) => <div key={i} onPointerEnter={(e) => e.pointerType === 'mouse' && put({ hover: i })} onPointerLeave={() => put({ hover: -1 })}><Check on={!off.includes(i)} onChange={(v) => put({ off: v ? off.filter((q) => q !== i) : [...off, i] })}><i style={{ background: l.tone }} />{l.name}</Check></div>)}</div></>}
      {making ? <><Busy>{making.what}, {making.at} of {making.of}</Busy><progress max={making.of} value={making.at - 1} /><div className="row"><button className="btn small" onClick={() => { stop = true; }}>Stop after this piece</button></div></> : <div className="row"><button className="btn main" disabled={!chosen} onClick={() => void make()}>Make {chosen} {chosen === 1 ? 'piece' : 'pieces'} that fit</button>{pickFile}</div>}
      <p className="note">Takes a few seconds a piece. Fine scratches in a game figure are often painted on, so they show in the colours and not in the print.</p>
    </div></section>;
}
