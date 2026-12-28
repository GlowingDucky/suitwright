import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { create } from 'zustand';
import { rigFor } from '../engine/body';
import { ask } from '../engine/client';
import { FIGURE_PARTS, ROLES } from '../engine/figure';
import { bodyKey, type Raw } from '../engine/import';
import { activeParts, PARTS } from '../engine/parts';
import type { FileRef, PartId } from '../engine/recipe';
import type { Skin } from '../engine/skins';
import { keepSkins } from '../files';
import { bare } from '../sculpt/carve';
import { dropStudio, studio } from '../three/look';
import { freshSkin, getSkinMat, onSkin } from '../three/skinmat';
import { useApp } from '../store';
import { Busy, Check, Icon } from './bits';
import { type Figure as Fig, figureOf, hex, readFigure } from './figurefile';
import { go } from './route';

const phone = () => Math.min(screen.width, screen.height) < 700;
interface S { fig: Fig | null; part: Uint8Array | null; busy: string; error: string; off: number[]; out: string[]; sel: { code: number; layer: number } | null; hover: number }
export const useFigure = create<S>(() => ({ fig: null, part: null, busy: '', error: '', off: [], out: [], sel: null, hover: -1 }));
const put = useFigure.setState, get = useFigure.getState;
/** Opens a character and sorts it into pieces. */
export async function openFigure(src: File | Raw) {
  put({ fig: null, part: null, error: '', busy: 'Opening the file', off: [], out: [], sel: null }); go('create-figure'); await new Promise((r) => setTimeout(r, 60));
  try {
    const fig = src instanceof File ? await readFigure(src, phone() ? 190 : 620, phone() ? 1024 : 2048, (busy) => put({ busy })) : figureOf(src); put({ busy: 'Sorting it into pieces' });
    const r = (await ask({ t: 'split', pos: fig.pos, code: fig.code, layer: fig.layer, frame: fig.frame }).done)[0]; if (!r || !('split' in r)) throw new Error('This figure could not be split.');
    put({ fig, part: r.split, busy: '', off: fig.layers.flatMap((l, i) => (l.off ? [i] : [])), out: ['hand'] });
  } catch (e) { put({ busy: '', error: (e as Error).message }); }
}
const label = (c: number) => { const d = PARTS[FIGURE_PARTS[c >> 1]]; return d.lr ? `${d.label}, ${c & 1 ? 'right' : 'left'}` : d.label; };
const isOut = (s: Pick<S, 'out'>, c: number) => s.out.includes(FIGURE_PARTS[c >> 1]) || s.out.includes(`${c}`);

/** Puts the chosen pieces on the wearer as they are: the same triangles and materials, sized and placed for this body. */
function wearIt() {
  const s = get(), { fig, part } = s; if (!fig || !part) return; const app = useApp.getState(), body = app.body(), arm = ROLES.indexOf('upper'), lists = new Map<number, number[]>();
  for (let i = 0; i < part.length; i++) if (!s.off.includes(fig.layer[i]) && !isOut(s, part[i])) { const l = lists.get(part[i]); if (l) l.push(i); else lists.set(part[i], [i]); }
  const todo = [...lists].filter(([, l]) => l.length > 40).sort((a, b) => a[0] - b[0]); if (!todo.length) return; const skins: Skin[] = [], mats = new Set<number>(), parts = { ...bare().parts }, key = bodyKey(rigFor(body));
  for (const [c, l] of todo) {
    const id = FIGURE_PARTS[c >> 1], side = c & 1 ? 'R' as const : 'L' as const, pair = c & 1 ? lists.has(c ^ 1) && lists.get(c ^ 1)!.length > 40 : false, n = l.length; l.sort((a, b) => fig.layer[a] - fig.layer[b]);
    const pos = new Float32Array(n * 9), nrm = new Float32Array(n * 9), uv = new Float32Array(n * 6), groups: Skin['groups'] = []; let hang = 0;
    l.forEach((t, j) => { pos.set(fig.pos.subarray(t * 9, t * 9 + 9), j * 9); nrm.set(fig.nrm.subarray(t * 9, t * 9 + 9), j * 9); uv.set(fig.uv.subarray(t * 6, t * 6 + 6), j * 6); if (fig.code[t] >> 1 === arm) hang++; const m = fig.layers[fig.layer[t]].mat, g = groups[groups.length - 1]; mats.add(fig.layer[t]); if (g?.mat === m) g.count += 3; else groups.push({ start: j * 3, count: 3, mat: m }); });
    const skin: Skin = { id: hex(), name: `${label(c)}, ${fig.name}`.slice(0, 80), part: id, side, turn: hang / n, frame: fig.frame, pos, nrm, uv, groups }; skins.push(skin);
    const f: FileRef = { id: skin.id, name: skin.name, rot: 0, unit: 1, size: 1, pos: [0, 0, 0], flip: false, madeFor: Math.round(body.m.height), follow: 1, from: { id: skin.id, name: skin.name, rot: 0, size: 1, pos: [0, 0, 0], flip: false, room: 0, wall: 4, open: true, look: true, body: key } };
    parts[id] = { ...parts[id]!, on: true, [pair ? 'fileR' : 'file']: f };
  }
  if (activeParts(app.recipe).length) app.keep(); app.open({ ...bare(), name: fig.name, parts, colors: { ...bare().colors, primary: '#9a9f9c', secondary: '#6d7371', trim: '#c9cdca' } });
  keepSkins(skins, [...mats].map((i) => getSkinMat(fig.layers[i].mat)).filter((m) => !!m)); go('create-files');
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
      const g = new THREE.BufferGeometry(), p = new Float32Array(l.length * 9), q = new Float32Array(l.length * 9), u = new Float32Array(l.length * 6); l.forEach((t, j) => { p.set(fig.pos.subarray(t * 9, t * 9 + 9), j * 9); q.set(fig.nrm.subarray(t * 9, t * 9 + 9), j * 9); u.set(fig.uv.subarray(t * 6, t * 6 + 6), j * 6); });
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(q, 3)); g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); const mt = freshSkin(fig.layers[k & 255].mat), m = new THREE.Mesh(g, mt); m.userData = { code: k >> 8, layer: k & 255, shine: mt.emissive.clone(), cut: mt.alphaTest }; scene.add(m); list.push(m); box.expandByObject(m);
    }
    gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.15; scene.environment = studio(gl); scene.environmentIntensity = 0.9;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x35645c, 0.9)); const sun = new THREE.DirectionalLight(0xfff4de, 2.6); sun.position.set(900, 1600, 1500); scene.add(sun);
    const mid = box.getCenter(new THREE.Vector3()), tall = box.max.y - box.min.y, wide = box.max.x - box.min.x; let on = true, dirty = true; c.target.copy(mid); c.enableDamping = true; c.addEventListener('change', () => { dirty = true; });
    const size = () => { const w = gl.domElement.clientWidth, h = gl.domElement.clientHeight; if (!w || !h) return; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); dirty = true; }; size(); const d = (Math.max(tall, wide / cam.aspect) / 2 / Math.tan((14 * Math.PI) / 180)) * 1.12; cam.position.set(mid.x + d * 0.3, mid.y + d * 0.06, mid.z + d * 0.95); c.minDistance = d * 0.12; c.maxDistance = d * 2; c.update();
    const ro = new ResizeObserver(size); ro.observe(el); const un = onSkin(() => { dirty = true; }); const loop = () => { if (!on) return; requestAnimationFrame(loop); c.update(); if (dirty) { dirty = false; gl.render(scene, cam); } }; loop();
    let down: [number, number] | null = null; const ray = new THREE.Raycaster(); gl.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; }); gl.domElement.addEventListener('pointerup', (e) => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return; const r = gl.domElement.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), cam); const h = ray.intersectObjects(list.filter((m) => m.userData.solid))[0] ?? ray.intersectObjects(list)[0]; put({ sel: h ? { code: h.object.userData.code, layer: h.object.userData.layer } : null }); });
    three.current = { paint: (o, p, s, h) => { for (const m of list) { const { code, layer } = m.userData, ghost = o.includes(layer) || isOut({ out: p }, code), hot = h >= 0 ? layer === h : !!s && s.code === code && s.layer === layer; m.userData.solid = !ghost; m.material.transparent = ghost; m.material.opacity = ghost ? 0.1 : 1; m.material.depthWrite = !ghost; if (hot) { m.material.emissive.set(0xdcb83a); m.material.emissiveIntensity = ghost ? 0.9 : 0.42; } else { m.material.emissive.copy(m.userData.shine); m.material.emissiveIntensity = 1; } m.material.alphaTest = ghost ? 0 : m.userData.cut; if (hot && ghost) m.material.opacity = 0.35; m.renderOrder = ghost ? 1 : 0; m.material.needsUpdate = true; } dirty = true; } };
    three.current.paint(get().off, get().out, get().sel, get().hover);
    return () => { on = false; three.current = null; ro.disconnect(); un(); c.dispose(); for (const m of list) { m.geometry.dispose(); m.material.dispose(); } dropStudio(gl); gl.dispose(); gl.domElement.remove(); };
  }, [fig, part]);
  useEffect(() => { three.current?.paint(off, out, sel, hover); }, [off, out, sel, hover]);
  const flip = <T,>(l: T[], v: T) => (l.includes(v) ? l.filter((q) => q !== v) : [...l, v]);
  return <div className="stage figview" ref={host}>{fail && <p className="stage-fail">This browser cannot draw 3D.</p>}
    {sel && fig ? <div className="how-to pickbar"><b>{label(sel.code)}</b> {fig.layers[sel.layer].name}<div className="row"><button className="btn small on-mat" onClick={() => put({ out: isOut({ out }, sel.code) ? out.filter((q) => q !== `${sel.code}` && q !== FIGURE_PARTS[sel.code >> 1]) : [...out, `${sel.code}`] })}>{isOut({ out }, sel.code) ? 'Use this piece' : 'Leave this piece out'}</button>{fig.layers.length > 1 && <button className="btn small on-mat" onClick={() => put({ off: flip(off, sel.layer) })}>{off.includes(sel.layer) ? 'Use this material' : 'Leave this material out'}</button>}</div></div> : <div className="how-to"><b>Click what is not armour</b> Skin, cloth, weapons. What fades is left out.</div>}</div>;
}

export function Figure() {
  const s = useFigure(), { fig, part, busy, error, off, out } = s, body = useApp((q) => q.body()), file = useRef<HTMLInputElement>(null);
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
      <div className="row"><button className="btn main" disabled={!chosen} onClick={wearIt}>Put {chosen} {chosen === 1 ? 'piece' : 'pieces'} on my body</button>{pickFile}</div>
      <p className="note">You see the model as it was made, with its own materials. Print shapes are made later, when you cut it.</p>
    </div></section>;
}
